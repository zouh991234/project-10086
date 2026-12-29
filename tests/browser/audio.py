"""用 Chromium 检查 Web Audio 波形和通道释放。无需启动服务器或覆盖 dist。"""

import json
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
BUILD = """
import { build } from 'esbuild'
const result = await build({
  entryPoints: ['src/audio/sound.ts'], bundle: true, write: false, target: 'es2022',
  format: 'iife', globalName: 'audioModule',
})
process.stdout.write(result.outputFiles[0].text)
"""

# 只替换宿主时钟和定时器，振荡器、包络、混音和 PCM 渲染都交给 Chromium。
WAVEFORM = """
async () => {
  const rate = 48000;
  function stats(samples) {
    let peak = 0, power = 0;
    for (const x of samples) {
      peak = Math.max(peak, Math.abs(x));
      power += x * x;
    }
    return {peak, rms:Math.sqrt(power / samples.length)};
  }
  async function render(scene, night, seconds, action) {
    let now = 0, tick;
    const ctx = new OfflineAudioContext(1, rate * seconds, rate);
    const create = ctx.createOscillator.bind(ctx);
    let ends = [], scheduled = 0, maxScheduled = 0;
    ctx.createOscillator = () => {
      const osc = create(), stop = osc.stop.bind(osc);
      osc.stop = end => {
        scheduled++;
        ends.push(end);
        maxScheduled = Math.max(ends.length, maxScheduled);
        stop(end);
      };
      return osc;
    };
    Object.defineProperties(ctx, {
      state: {value:'running'}, currentTime: {get:() => now},
    });
    window.AudioContext = function() { return ctx; };
    window.setInterval = callback => { tick = callback; return -1; };
    const sound = new Sound();
    sound.configure({sfx:true, music:true, sfxVolume:1, musicVolume:1});
    sound.setNight(night);
    sound.music(scene);
    sound.unlock();
    for (let i = 0; i * .045 < seconds; i++) {
      now = i * .045;
      ends = ends.filter(end => end > now);
      tick?.();
      action?.(sound, i);
    }
    const samples = (await ctx.startRendering()).getChannelData(0);
    return {samples, summary:{...stats(samples), scheduled, maxScheduled}};
  }
  const report = {};
  for (const [scene, night, seconds] of [
    ['menu', false, 54], ['battle', false, 42], ['boss', false, 37],
    ['battle', true, 48], ['boss', true, 39],
  ]) {
    const {summary} = await render(scene, night, seconds);
    report[(night ? 'night_' : 'day_') + scene] = summary;
  }
  const hits = await render('silent', false, 1, (sound, i) => {
    if (i === 4 || i === 12) sound.event({
      type:'impact', tower:i === 4 ? 'pod' : 'nut', x:0, y:0, radius:92,
    });
  });
  report.pod = stats(hits.samples.subarray(0, rate / 2));
  report.nut = stats(hits.samples.subarray(rate / 2));
  const volley = await render('boss', true, 9, (sound, i) => {
    // 三种攻击塔同帧开火和命中。重复分发检验合并，另叠加技能及关键提示。
    for (let n = 0; n < 10; n++) {
      for (const tower of ['prism','wax','nut']) {
        sound.event({type:'fire', tower, site:n, x:0, y:0});
        sound.event({type:'impact', tower, radius:126, x:0, y:0});
      }
      sound.event({type:'burn', tower:'wax', x:0, y:0});
    }
    if (i % 4 === 0) sound.event({type:'kill', amount:1, x:0, y:0});
    if (i % 8 === 0) sound.event({type:'shield', x:0, y:0});
    if (i % 24 === 0) {
      sound.event({type:'leak', x:0, y:0});
      sound.event({type:'clear', amount:1, x:0, y:0});
    }
    if (i === 0 || i === 100) sound.event({type:i ? 'rage' : 'boss', x:0, y:0});
  });
  report.volley = volley.summary;
  return report;
}
"""

# 独立页面使用实时上下文。按实际连接与 ended 事件计数，不读取 Sound 私有字段。
LIVE = """
() => {
  const meter = window.meter = {opens:0, outputs:0, voices:0, started:0};
  window.AudioContext = class extends AudioContext {
    constructor() {
      super();
      meter.opens++;
      window.ctx = this;
    }
    createGain() {
      const node = super.createGain(), connect = node.connect.bind(node), disconnect = node.disconnect.bind(node);
      let output = false;
      node.connect = target => {
        if (target === this.destination) { output = true; meter.outputs++; }
        return connect(target);
      };
      node.disconnect = () => {
        if (output) { output = false; meter.outputs--; }
        disconnect();
      };
      return node;
    }
    createOscillator() {
      const node = super.createOscillator();
      meter.voices++;
      meter.started++;
      node.addEventListener('ended', () => meter.voices--);
      return node;
    }
  };
  window.sound = new Sound();
  sound.music('menu');
  const button = document.createElement('button');
  button.textContent = '解锁';
  button.onclick = () => sound.unlock();
  document.body.append(button);
}
"""


def check_live(page):
    page.evaluate(LIVE)
    assert page.evaluate("meter.opens") == 0
    page.locator("button").click()
    page.wait_for_function("ctx.state === 'running' && meter.voices > 0")
    page.evaluate("""() => {
      for (let i = 0; i < 10; i++) {
        sound.setNight(i % 2 === 1);
        sound.music('battle');
        sound.music('boss');
        sound.event({type:'won', x:0, y:0});
        sound.music('silent');
      }
      sound.music('menu');
    }""")
    page.wait_for_function("meter.outputs === 2 && meter.voices < 12")
    page.evaluate("sound.cue('pause'); sound.music('silent'); sound.suspend()")
    page.wait_for_function("ctx.state === 'suspended' && meter.outputs === 0")
    page.locator("button").click()
    page.wait_for_function("ctx.state === 'running' && meter.outputs === 1 && meter.voices === 0")
    page.evaluate("sound.dispose()")
    page.wait_for_function("ctx.state === 'closed' && meter.outputs === 0")
    meter = page.evaluate("meter")
    assert meter["opens"] == 1 and meter["started"] > 100, meter
    return meter


def main():
    bundle = subprocess.check_output(
        ["node", "--input-type=module", "-e", BUILD], cwd=ROOT, encoding="utf-8"
    )
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        try:
            result = {"chromium": browser.version}
            for name in ("waveform", "live"):
                page = browser.new_page()
                page.set_default_timeout(6000)
                page.evaluate("() => {" + bundle + "\nwindow.Sound = audioModule.Sound; }")
                result[name] = page.evaluate(WAVEFORM) if name == "waveform" else check_live(page)
                page.close()
            print(json.dumps(result, indent=2))
            waves = result["waveform"]
            for name, signal in waves.items():
                assert 0.001 < signal["rms"] <= signal["peak"] < 0.9, (name, signal)
            assert waves["nut"]["rms"] > 2 * waves["pod"]["rms"]
            assert waves["volley"]["maxScheduled"] <= 64, waves["volley"]
        finally:
            browser.close()


if __name__ == "__main__":
    main()
