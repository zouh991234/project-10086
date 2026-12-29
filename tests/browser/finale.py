"""以不点灯的完整路线实测章末集火、暂停、续玩和漏王失败。"""

import json
import subprocess
import sys

from campaign import FRAMES
from medals import Collector, ORIGIN, initial_state, serve
from play import ROOT
from playwright.sync_api import expect, sync_playwright


def route() -> dict:
    script = """
    import { LEVELS } from './src/core/content.ts'
    import { campaign } from './tools/campaign-plans.ts'
    import { simulate } from './tools/strategies.ts'
    const lost = simulate(LEVELS[9], {...campaign.sanctum[0], lights: []})
    if (lost.phase !== 'lost' || lost.stats.lastLeak !== 'moth') throw Error('预期末波漏王')
    console.log(JSON.stringify({record:lost.record, tick:lost.ticks}))
    """
    return json.loads(subprocess.check_output(
        ["node", "--import", "tsx", "--input-type=module", "-e", script], cwd=ROOT,
    ))


def inspect(game: Collector, phase: str) -> None:
    bar = game.find("#threat.finale")
    expect(bar).to_have_attribute("data-phase", phase)
    expect(bar).to_contain_text("已召援" if phase == "summoned" else "半血召援")
    for selector in ("#threat", ".wave-plaque", "[data-act=speed]", "[data-act=pause]", "#cycle", "#wings"):
        game.reachable(selector)
    issues = bar.evaluate("""el => {
      const rect = el.getBoundingClientRect();
      const hits = [];
      for (const control of document.querySelectorAll('.wave-plaque, .controls button, #target-card:not([hidden])')) {
        const r = control.getBoundingClientRect();
        const dx = Math.min(rect.right, r.right) - Math.max(rect.left, r.left);
        const dy = Math.min(rect.bottom, r.bottom) - Math.max(rect.top, r.top);
        if(dx>1 && dy>1) hits.push(control.dataset.act);
      }
      return hits;
    }""")
    assert not issues, f"首领牌与控件重叠 {issues}"


def run(browser, plan: dict, touch: bool):
    start = (390, 844) if touch else (1366, 768)
    with browser.new_context(
        viewport=dict(zip(("width", "height"), start)), has_touch=touch, is_mobile=touch,
        storage_state=initial_state(), service_workers="block",
    ) as context:
        context.route("**/*", serve)
        page = context.new_page()
        page.set_default_timeout(5000)
        page.add_init_script(FRAMES)
        game = Collector(page, touch)
        page.goto(ORIGIN + "/", wait_until="networkidle")
        game.click(".home [data-act=start]")
        expect(game.find("#location")).to_have_text("星灯古树")
        expect(game.find("#tip")).to_contain_text("蛾王抵达古树即落败")
        page.evaluate("renderStart()")

        def advance(n: int, phase: str = ""):
            assert page.evaluate("n => playUntil([n, 0, 0, 0])", n) == [n, phase]

        for action in plan["record"]:
            advance(action["tick"])
            game.command(action["command"])
        advance(6180)
        inspect(game, "approach")
        game.click("#threat")
        expect(game.find("#target-card")).to_contain_text("月冠蛾王")
        expect(game.find("#threat")).to_have_attribute("aria-pressed", "true")
        expect(game.find("#tip")).to_be_hidden()
        page.evaluate("renderStart()")
        sizes = (start, (844, 390), (568, 320), (320, 568), start) if touch else (start,)
        for w, h in sizes:
            page.set_viewport_size({"width": w, "height": h})
            page.wait_for_function("w => document.querySelector('#world').width === w", arg=w, polling=50)
            game.shot(f"finale-{w}x{h}")
            inspect(game, "approach")
            game.reachable("#target-card")
            game.check_sites()
        game.click("#threat")
        expect(game.find("#target-card")).to_be_hidden()
        advance(6420)
        inspect(game, "summoned")
        before = game.find(".finale-percent").text_content()
        game.click("[data-act=pause]")
        game.click(".menu-row [data-act=home]")
        expect(game.find(".home [data-act=start]")).to_contain_text("继续第 10 波")
        game.click(".home [data-act=start]")
        expect(game.find(".finale-percent")).to_have_text(before)
        expect(game.find(".finale-call,.finale-arrival")).to_have_count(0)
        inspect(game, "summoned")
        page.evaluate("renderStart()")
        advance(plan["tick"] - 1)
        expect(game.find("#life")).to_have_text("10")
        advance(plan["tick"], "result")
        expect(game.find("#panel-title")).to_have_text("星灯熄灭了")
        expect(game.find(".outcome")).to_contain_text("蛾王冲到了古树")
        expect(game.find(".outcome [data-act=ending]")).to_have_count(0)
        game.shot("moth-defeat")
        game.click(".outcome [data-act=reuse]")
        expect(game.find("#launch")).to_have_text("开始战斗")
        expect(game.find("#threat")).to_be_hidden()
        assert game.find('[data-site][aria-label*="级"]').count() > 0
        print(f"{start} 月冠蛾王集火、半血、续玩、满灯漏王落败、沿用开局通过")


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    plan = route()
    with sync_playwright() as pw, pw.chromium.launch(headless=True) as browser:
        for touch in (False, True):
            run(browser, plan, touch)
