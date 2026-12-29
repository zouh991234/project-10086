"""通过真实按钮检查首礼音效。python -B tests/browser/festival_audio.py [--dist 普通Web目录]"""

import argparse
import sys
from pathlib import Path

from nobility import Camp, CONFIRM
from play import DIST
from playwright.sync_api import Browser, Route, expect, sync_playwright
from startup import MIME, bundle

HOME = "http://127.0.0.1/"
POSTER = ".home [data-act=festival]"
GIFT = "#panel [data-act=first-gift]"

# 沿用 audio.py 的实时上下文观察方法。振荡器、增益、节拍仍由发布包控制。
# 在两个输出旁路取样，不录制系统声音，也不改浏览器或设备的音量。
METER = """
(() => {
  const outputs = new Map()
  const hz = midi => 440 * 2 ** ((midi - 69) / 12)
  const meter = window.festivalMeter = {
    opens: 0, poster: 0, crown: 0, finished: 0, tailStart: 0,
    levels: () => Array.from(outputs.keys(), bus => +bus.gain.value.toFixed(2)).sort(),
    signal(volume) {
      for (const [bus, analyser] of outputs) {
        if (Math.abs(bus.gain.value - volume) > 0.005) continue
        const samples = new Float32Array(analyser.fftSize)
        analyser.getFloatTimeDomainData(samples)
        if (samples.some(v => Math.abs(v) > 0.001)) return true
      }
      return false
    },
  }
  window.AudioContext = class extends AudioContext {
    constructor(...args) {
      super(...args)
      meter.opens++
      meter.context = this
    }
    createGain() {
      const node = super.createGain()
      const connect = node.connect.bind(node), disconnect = node.disconnect.bind(node)
      node.connect = (target, ...args) => {
        if (target === this.destination) {
          const analyser = this.createAnalyser()
          connect(analyser)
          outputs.set(node, analyser)
        }
        return connect(target, ...args)
      }
      node.disconnect = (...args) => {
        outputs.delete(node)
        return disconnect(...args)
      }
      return node
    }
    createOscillator() {
      const osc = super.createOscillator(), stop = osc.stop.bind(osc)
      const set = osc.frequency.setValueAtTime.bind(osc.frequency)
      let frequency, at
      osc.frequency.setValueAtTime = (pitch, time) => {
        frequency = pitch
        at = time
        return set(pitch, time)
      }
      osc.stop = end => {
        stop(end)
        if (osc.type !== 'sine') return
        // 海报的 D6 尾音和加冕的 G3 长音。营地曲和普通按键不具有这两组音高与时长。
        const matches = (midi, length) =>
          Math.abs(frequency - hz(midi)) < 0.001 && Math.abs(end - at - length) < 0.0001
        if (matches(86, 0.52)) meter.poster++
        else if (matches(55, 0.95)) meter.crown++
        else return
        meter.tailStart = at
        osc.addEventListener('ended', () => meter.finished++)
      }
      return osc
    }
  }
})()
"""


def play(browser: Browser, files: dict[str, bytes], muted: str | None, touch: bool):
    errors = []

    def serve(route: Route):
        request = route.request
        name = request.url.removeprefix(HOME).split("?", 1)[0] or "index.html"
        if request.url.startswith(HOME) and request.method == "GET" and name in files:
            return route.fulfill(body=files[name], content_type=MIME[Path(name).suffix])
        errors.append("非预期请求")
        route.abort()

    with browser.new_context(
        viewport={"width": 390, "height": 844} if touch else {"width": 1366, "height": 768},
        has_touch=touch, is_mobile=touch, service_workers="block",
    ) as context:
        context.route("**/*", serve)
        context.add_init_script(METER)
        page = context.new_page()
        page.set_default_timeout(6000)
        page.on("pageerror", lambda _: errors.append("脚本异常"))
        page.goto(HOME, wait_until="networkidle")
        game = Camp(page, touch)
        expect(game.find(POSTER)).to_be_visible()
        assert page.evaluate("festivalMeter.opens") == 0

        def toggle(channel: str, enabled: bool):
            game.click(".home [data-act=settings]")
            target = f"#panel [data-act=toggle-{channel}]"
            game.click(target)
            expect(game.find(target)).to_have_attribute("aria-pressed", str(enabled).lower())
            game.click("#panel .middle")

        def check(posters: int, crowns: int):
            counts = page.evaluate("[festivalMeter.poster, festivalMeter.crown]")
            assert counts == [posters, crowns], (muted, counts, posters, crowns)

        def complete(posters: int, crowns: int):
            check(posters, crowns)
            if posters + crowns:
                # D6 与 G3 分别在点击后 520 ms 和 1100 ms 起奏，此时已听不到 75 ms 的按键音。
                page.wait_for_function("""() => festivalMeter.context.currentTime >= festivalMeter.tailStart + 0.04
                    && festivalMeter.signal(0.75)""")
            # 等实际尾音结束后再操作，不能让防连点间隔掩盖重复加冕。
            page.wait_for_function("n => festivalMeter.finished === n", arg=posters + crowns)
            check(posters, crowns)

        if muted:
            toggle(muted, False)
        audible = int(muted != "sfx")
        levels = [0.55, 0.75] if not muted else [0.75] if muted == "music" else [0.55]
        game.click(POSTER)
        expect(game.find(GIFT)).to_be_visible()
        page.wait_for_function("festivalMeter.context.state === 'running'")
        page.wait_for_function("levels => String(festivalMeter.levels()) === String(levels)", arg=levels)
        if muted != "music":
            page.wait_for_function("festivalMeter.signal(0.55)")
        complete(audible, 0)

        game.click(GIFT)
        expect(game.find(CONFIRM)).to_be_visible()
        check(audible, 0)
        game.click("#panel [data-act=charge-cancel]")
        expect(game.find(GIFT)).to_be_visible()
        assert not game.saved()
        check(audible, 0)

        game.click(GIFT)
        game.click(CONFIRM)
        expect(game.find("#panel .coronated")).to_be_visible()
        game.saved(firstGift=True, points=6)
        complete(audible, audible)
        assert page.evaluate("festivalMeter.levels()") == levels
        game.home(1)
        if muted == "sfx":
            page.wait_for_function("festivalMeter.signal(0.55)")
            toggle("sfx", True)
        game.click(POSTER)
        expect(game.find(GIFT)).to_have_count(0)
        expect(game.find("#panel [data-act=king-equip]")).to_be_visible()
        complete(audible + 1, audible)
        game.home(1)
        game.prepare_charge(first=False)
        game.click(CONFIRM)
        game.saved(firstGift=True, points=12)
        check(audible + 1, audible)
        assert page.evaluate("festivalMeter.opens") == 1 and not errors
        label = {None: "音乐与音效开启", "music": "关闭音乐", "sfx": "关闭音效，重看前恢复音效"}[muted]
        print(f"{'触控' if touch else '桌面'}{label}，海报 {audible + 1} 次，加冕 {audible} 次，取消与再次模拟无加冕")


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    args = parser.parse_args()
    if not __debug__:
        raise SystemExit("请开启 Python 断言")
    assets, info = bundle(args.dist.resolve())
    with sync_playwright() as driver, driver.chromium.launch(
        headless=True, args=["--disable-background-networking"],
    ) as chromium:
        print(f"Chromium {chromium.version}，Web {info['sha256'][:16]}")
        play(chromium, assets, muted=None, touch=False)
        play(chromium, assets, muted="music", touch=False)
        play(chromium, assets, muted="sfx", touch=True)
