"""以不点灯的完整路线实测章末集火、暂停、续玩和漏王失败。"""

import json
import subprocess
import sys

from campaign import FRAMES
from medals import Collector, ORIGIN, OUTPUT, initial_state, serve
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


def check_aim(game: Collector, label: str):
    game.page.evaluate("renderStart()")
    issues = game.find('#spark-drag .spark-tag').evaluate("""tag => {
        const a = tag.getBoundingClientRect()
        const issues = []
        if (a.top < 0 || a.left < 0 || a.bottom > innerHeight || a.right > innerWidth)
            issues.push('屏外')
        for (const el of document.querySelectorAll(
            '.wave-plaque, #threat, #target-card, #spark-cancel, #forecast, #cycle, #launch'
        )) {
            if (getComputedStyle(el).visibility === 'hidden') continue
            const b = el.getBoundingClientRect()
            if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
                Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1)
                issues.push(el.id || el.dataset.act)
        }
        return issues
    }""")
    game.shot(label)
    assert not issues, (label, issues)


def try_aim(game: Collector, width: int, height: int, *, waiting: bool):
    site = int(game.find('#targets [data-can-light]').first.get_attribute("data-site"))
    charge = game.find('#charge').inner_text()
    game.spark.down()
    game.spark.aim(site)
    if waiting:
        expect(game.find('#spark-drag')).to_contain_text('余光 +1')
        expect(game.find('#spark-drag')).to_contain_text('记得开波')
        check_aim(game, f"aim-break-{width}x{height}")
    else:
        expect(game.find('#target-card')).to_be_visible()
        expect(game.find('#threat.finale')).to_be_visible()
        check_aim(game, f"aim-finale-{width}x{height}")
    game.spark.cancel()
    if waiting:
        game.page.keyboard.press('l')
        expect(game.find('#spark-drag')).to_contain_text('回车点灯')
        check_aim(game, f"aim-key-{width}x{height}")
        game.page.keyboard.press('Escape')
        game.reachable("#launch")
        if width <= 470:
            expect(game.find('#mini-wave')).to_be_visible()
        expect(game.find('#wave')).to_contain_text('下波 10 / 10')
    else:
        expect(game.find('#threat')).to_have_attribute("aria-pressed", "true")
        game.reachable("#cycle")
    expect(game.find('#charge')).to_have_text(charge)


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

        def resize(w, h):
            page.set_viewport_size({"width": w, "height": h})
            page.wait_for_function("""([w, h]) => {
                const canvas = document.querySelector('#world')
                return canvas.width === w && canvas.height === h
            }""", arg=[w, h], polling=50)

        for action in plan["record"]:
            advance(action["tick"])
            game.command(action["command"])

        # 波间有预告数量、开波提示和逐光盏余光，标签比进攻时更宽。
        advance(5770)
        breaks = ((320, 568), (320, 640), (375, 812), (430, 865), (560, 616), start) if touch else (start,)
        for w, h in breaks:
            resize(w, h)
            try_aim(game, w, h, waiting=True)
        advance(6180)
        inspect(game, "approach")
        game.click("#threat")
        expect(game.find("#target-card")).to_contain_text("月冠蛾王")
        expect(game.find("#threat")).to_have_attribute("aria-pressed", "true")
        expect(game.find("#tip")).to_be_hidden()
        page.evaluate("renderStart()")
        sizes = (start, (844, 390), (711, 400), (710, 390), (667, 375), (568, 320),
                 (551, 320), (551, 565), (570, 627), (610, 671), (711, 472), (960, 560),
                 (961, 560), (320, 640), (320, 568), (320, 320), start) if touch else (start,)
        for w, h in sizes:
            resize(w, h)
            game.shot(f"finale-{w}x{h}")
            inspect(game, "approach")
            game.reachable("#target-card")
            game.check_sites()
            try_aim(game, w, h, waiting=False)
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
        print(f"{start} 月冠蛾王集火、拖动和取消、半血、续玩、满灯漏王落败、沿用开局通过")


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    plan = route()
    with sync_playwright() as pw, pw.chromium.launch(headless=True) as browser:
        for touch in (False, True):
            run(browser, plan, touch)
