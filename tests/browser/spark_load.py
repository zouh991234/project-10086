"""在蓝伞夜径末波反复拖动。先 npm run build 和 npm run campaign，再用 python -B tests/browser/spark_load.py。"""

import argparse
import json
import statistics
import subprocess
import time
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from campaign import Campaign, FRAMES, load_plans, stage
from medals import ORIGIN, initial_state, serve
from performance import MEASURE, quantile
from play import ROOT

OUT = ROOT / "test-results" / "spark-load"
START = 5200
# 输入时间从可信移动事件抵达页面算起。这里只统计换塔后的下一帧回调，不含硬件与显示器。
AIM_TIME = """
() => {
  const tip = document.querySelector('#spark-drag')
  const nextFrame = window.observerFrame
  const times = window.aimTimes = []
  let previous = ''
  document.addEventListener('pointermove', e => {
    if (!e.isTrusted || tip.hidden) return
    const start = performance.now()
    nextFrame(() => {
      const site = tip.dataset.site
      if (tip.hidden || tip.dataset.state !== 'aim' || site === previous) return
      previous = site
      times.push({site, delay: performance.now() - start, pointer: e.pointerType})
    })
  }, true)
  measurement.interval = []
  measurement.cost = []
  measurement.last = 0
}
"""

# 只输入本脚本的离线游客记录。按游戏实际运行的步号复演，核对有多少小兽同时在场。
RECOUNT = """
import { readFileSync } from 'node:fs'
import { Battle } from './src/core/battle.ts'
import { LEVELS } from './src/core/content.ts'
const runs = JSON.parse(readFileSync(0, 'utf8'))
const result = runs.map(({seed, tick, record, start, end}) => {
  const game = new Battle(LEVELS.find(l => l.id === 'nocturne'), seed)
  let peak = 0, index = 0
  for (let n = 0; n <= tick; n++) {
    if (game.tick !== n) throw Error('复演步号与真实记录不符')
    while (record[index]?.tick === n) {
      if (!game.command(record[index++].command).ok) throw Error('复演指令失败')
    }
    if (n >= start && n <= end) peak = Math.max(peak, game.enemies.length)
    game.drain()
    if (n < tick) game.step()
  }
  if (index !== record.length || game.sparks !== 0) throw Error('复演消耗不符')
  return peak
})
console.log(JSON.stringify(result))
"""


def checkpoint(browser):
    # 只在准备阶段用受控帧。前九关一星用于解锁，所有战斗指令经界面执行。
    plan = next(p for p in load_plans(ROOT / "test-results/campaign.json") if p.id == "nocturne")
    with browser.new_context(storage_state=initial_state(), service_workers="block") as ctx:
        ctx.route("**/*", serve)
        page = ctx.new_page()
        page.add_init_script(FRAMES)
        page.goto(ORIGIN + "/", wait_until="networkidle")
        game = Campaign(page, False)
        game.click(".home [data-act=levels]")
        game.click(stage(5))
        expect(game.find("#location")).to_have_text(plan.name)
        page.evaluate("renderStart()")
        for entry in plan.record:
            if entry["tick"] >= START:
                break
            page.evaluate("n => playUntil([n,0,0,0])", entry["tick"])
            game.command(entry["command"])
        page.evaluate("n => playUntil([n,0,0,0])", START)
        expect(game.find("#wave")).to_have_text("第 8 / 8 波")
        expect(game.find("#charge")).to_have_text("1")
        game.leave()
        state = ctx.storage_state()
        run = page.evaluate("JSON.parse(localStorage.getItem('project10086.run'))")
        assert run["tick"] == START and run["speed"] == 1
        return state, run["record"]


def drag(browser, state, record, width, height, touch, sample):
    # 重新开窗口续玩。这里没有 FRAMES、暂停采样、截屏或后台加速。
    with browser.new_context(storage_state=state, service_workers="block", has_touch=touch, is_mobile=touch,
                             viewport={"width": width, "height": height}, device_scale_factor=2 if touch else 1) as ctx:
        ctx.route("**/*", serve)
        page = ctx.new_page()
        page.set_default_timeout(12000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script("window.observerFrame = window.requestAnimationFrame.bind(window);\n" + MEASURE)
        page.goto(ORIGIN + "/", wait_until="networkidle")
        game = Campaign(page, touch)
        game.click(".home [data-act=start]")
        expect(game.find("#wave")).to_have_text("第 8 / 8 波")
        expect(game.find("#speed")).to_have_text("1×")
        page.wait_for_timeout(500)
        targets = [game.spark.center(f'#targets [data-site="{site}"]') for site in (2, 3)]
        game.spark.down()
        page.evaluate(AIM_TIME)
        # 从萤火键到战场的路径可能经过其他塔，单独记录这段路。确认停在 3 号下标后，
        # 再按相同的两端、距离和频率测 24 次往返，不丢弃任何正式采样。
        game.spark.move(*targets[1], steps=3)
        expect(game.find("#spark-drag")).to_have_attribute("data-site", "3")
        expect(game.find("#charge")).to_have_text("1")
        approach = page.evaluate("""() => new Promise(resolve => observerFrame(() => observerFrame(() => {
            measurement.interval = []
            measurement.cost = []
            measurement.last = 0
            resolve(aimTimes.splice(0))
        })))""")
        assert approach and approach[-1]["site"] == "3", approach
        assert {e["pointer"] for e in approach} == {"touch" if touch else "mouse"}
        start = time.monotonic()
        for i in range(24):
            game.spark.move(*targets[i % 2], steps=3)
            expect(game.find("#spark-drag")).to_have_attribute("data-site", str(2 + i % 2))
            page.wait_for_timeout(max(1, int(((i + 1) * 0.25 - (time.monotonic() - start)) * 1000)))
        data = page.evaluate("stopMeasurement()")
        marks = page.evaluate("aimTimes")
        assert [e["site"] for e in marks] == ["2", "3"] * 12, marks
        assert {e["pointer"] for e in marks} == {"touch" if touch else "mouse"}
        expect(game.find("#lesson")).not_to_have_attribute("data-slow", "true")
        game.spark.cancel()
        expect(game.find("#charge")).to_have_text("1")
        game.spark.drop(2)
        game.click("[data-act=pause]")
        run = page.evaluate("JSON.parse(localStorage.getItem('project10086.run'))")
        added = run["record"][len(record):]
        assert run["record"][:len(record)] == record
        lights = [e for e in added if e["command"]["op"] == "light"]
        assert len(lights) == 1 and lights[0]["command"]["site"] == 2
        assert not errors, errors
        frames = data["interval"]
        assert len(frames) > 30
        delays = [e["delay"] for e in marks]
        report = dict(screen=[width, height], sample=sample, touch=touch, fps=round(1000 / statistics.mean(frames), 2),
                      intervals=len(frames), seconds=round(sum(frames) / 1000, 3),
                      frameP95=quantile(frames, .95), over33=sum(ms > 1000 / 30 for ms in frames),
                      callbackP95=quantile(data["cost"], .95), inputs=len(delays),
                      nextFrameP50=quantile(delays, .5), nextFrameP95=quantile(delays, .95),
                      approachSites=[e["site"] for e in approach], releaseTick=lights[0]["tick"])
        # 复演统计从断点到真正点灯之间的场上数量，含约半秒准备和取消后短暂的再次瞄准。
        return report, dict(seed=run["seed"], tick=run["tick"], record=run["record"],
                            start=START, end=lights[0]["tick"])


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--runs", type=int, default=3)
    ap.add_argument("--output", type=Path, default=OUT / "report.json", help="末波拖动报告 JSON")
    args = ap.parse_args()
    if args.runs < 1:
        ap.error("至少采样一轮")
    results, proof = [], []
    with sync_playwright() as pw, pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
        version = browser.version
        info = browser.new_browser_cdp_session().send("SystemInfo.getInfo")["gpu"]
        renderer = info["auxAttributes"].get("glRenderer")
        state, record = checkpoint(browser)
        screens = [(1366, 768, False), (390, 844, True)]
        for i in range(args.runs):
            for w, h, touch in screens:
                row, run = drag(browser, state, record, w, h, touch, i + 1)
                results.append(row)
                proof.append(run)
            screens.reverse()
    peaks = json.loads(subprocess.check_output(
        ["node", "--import", "tsx", "--input-type=module", "-e", RECOUNT],
        input=json.dumps(proof).encode(), cwd=ROOT, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    ))
    for row, peak in zip(results, peaks, strict=True):
        row["peakBeforeRelease"] = peak
        print(row)
    args.output.parent.mkdir(exist_ok=True, parents=True)
    args.output.write_text(json.dumps(dict(browser=version, renderer=renderer, runs=results), indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
