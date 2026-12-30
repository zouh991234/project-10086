"""从空档追踪普通挑战、精通和炫彩，验证暂停、断点、实际胜局与跨关选择。"""

import json
import subprocess

from playwright.sync_api import expect, sync_playwright

from campaign import FRAMES
from first_run import SIZES, check_controls
from journey import seed
from medals import Collector, GALLERY, ORIGIN, PLAY, serve
from play import ROOT

OUT = ROOT / "test-results" / "tracking"
START = ".home [data-act=start]"
CHOICE = "#watch-choice"
WATCH = "#medal-watch"


def check_track_centers(browser):
    # 先在选关页提供挑战入口，只预置解锁状态。点击与集火走真实触控链路。
    sizes = [(568, 320), (552, 320), (600, 320), (640, 320), (640, 360),
             (844, 390), (390, 844), (320, 568), (320, 320), (360, 360),
             (375, 375), (480, 520), (550, 600), (551, 601), (640, 480), (1366, 768)]
    with browser.new_context(has_touch=True, is_mobile=True, service_workers="block",
                             viewport={"width": 568, "height": 320}) as context:
        context.route("**/*", serve)
        page = context.new_page()
        page.goto(ORIGIN + "/", wait_until="networkidle")
        seed(page, 10, 1)
        game = Collector(page, True)

        def trials():
            game.click(".home [data-act=levels]")
            game.click(".trials-link")

        trials()
        goals = game.find(".trial button[data-track]").evaluate_all("els => els.map(el=>el.dataset.track)")
        assert len(goals) == 11 and "prism-marsh" in goals
        for index, goal in enumerate(goals):
            if index:
                trials()
            game.click(f'.trial button[data-track="{goal}"]')
            expect(game.find(WATCH)).to_be_visible()
            expect(game.find('[data-site="0"]')).to_be_attached()
            for width, height in sizes:
                page.set_viewport_size({"width": width, "height": height})
                page.wait_for_function("""() => {
                    const c = document.querySelector('#world')
                    return c.width === innerWidth && c.height === innerHeight
                }""", polling=25)
                game.check_sites()
                if goal == "prism-marsh" and (width, height) == (568, 320):
                    game.site(1)
                    game.click("[data-kind=pod]")
                    game.site(8)
                    expect(game.find("#target-card")).to_be_visible()
                    expect(game.find("#target-card")).to_contain_text("蜜晶")
                    page.screenshot(path=OUT / "marsh-touch.png", animations="disabled")
                    game.click("#target-card")
            game.leave()
        print(f"{len(goals)} 项关卡挑战 × {len(sizes)} 个视口，追踪时塔位中心和月莲蜜晶触控通过")


def open_goal(game):
    game.click(GALLERY)
    game.click('.medal-filters [data-filter="prism"]')
    game.click('[data-act="medal-detail"][data-medal="prism-meadow"]')
    expect(game.find(PLAY)).to_have_attribute("data-track", "prism-meadow")
    game.click(PLAY)


def checkpoint(browser, touch):
    size = (360, 780) if touch else (1366, 768)
    with browser.new_context(viewport=dict(zip(("width", "height"), size)), has_touch=touch,
                             is_mobile=touch, service_workers="block") as context:
        context.route("**/*", serve)
        page = context.new_page()
        page.set_default_timeout(6500)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script(FRAMES)
        page.goto(ORIGIN + "/", wait_until="networkidle")
        game = Collector(page, touch)
        find = game.find
        # 先开始普通局。打开挑战后保留旧局的选择不得意外开启追踪。
        game.click(START)
        expect(find("#launch")).to_be_visible()
        expect(find(WATCH)).to_be_hidden()
        game.site(2)
        game.click('[data-kind="pod"]')
        game.click("#launch")
        game.leave()
        open_goal(game)
        expect(find("#panel-title")).to_have_text("还有一局在进行")
        game.click(".menu-row [data-act=start]")
        expect(find("#wave")).to_be_visible()
        expect(find(WATCH)).to_be_hidden()
        game.leave()
        open_goal(game)
        game.click("[data-act=fresh]")
        expect(find(WATCH)).to_contain_text("投入 0/720 金 · 点灯 0/1")
        game.site(2)
        game.click('[data-kind="pod"]')
        game.site(2)
        game.click("[data-act=upgrade]")
        expect(find(WATCH)).to_contain_text("投入 170/720 金")
        game.click("[data-act=sell]")
        game.click("[data-act=sell-now]")
        expect(find(WATCH)).to_contain_text("投入 0/720 金")
        game.site(2)
        game.click('[data-kind="pod"]')
        game.site(8)
        game.click("#launch")
        page.evaluate("renderStart()")
        assert page.evaluate("playUntil([170,0,0,0])") == [170, ""]
        expect(find("#charge")).to_have_text("1")
        expect(find(WATCH)).to_contain_text("投入 90/720 金 · 点灯 0/1")
        game.spark.drop(2, count=1)
        expect(find(WATCH)).to_contain_text("投入 90/720 金 · 点灯 1/1")
        game.click("[data-act=pause]")
        lights = page.evaluate("""() => JSON.parse(localStorage.getItem('project10086.run')).record
            .filter(row => row.command.op === 'light').map(row => [row.tick, row.command.site])""")
        assert lights == [[170, 2]], lights
        expect(find(CHOICE)).to_have_value("prism-meadow")
        expect(find(".medal-control")).to_contain_text("开战后不卖塔")
        expect(find(".medal-control")).to_contain_text("投入 90/720 金")
        if touch:
            for w, h in SIZES:
                page.set_viewport_size(dict(width=w, height=h))
                check_controls(page, "#panel button, #watch-choice")
                if w in (568, 852, 360):
                    page.screenshot(path=OUT / f"pause-{w}.png", animations="disabled")
        game.click("[data-act=toggle-sfx]")
        expect(find(CHOICE)).to_have_value("prism-meadow")
        game.click(".menu-row [data-act=home]")
        page.reload(wait_until="networkidle")
        game.click(START)
        expect(find(WATCH)).to_contain_text("投入 90/720 金 · 点灯 1/1")
        game.click("[data-act=pause]")
        find(CHOICE).select_option(value="")
        expect(find(CHOICE)).to_have_value("")
        game.click(".middle")
        expect(find(WATCH)).to_be_hidden()
        game.click("[data-act=pause]")
        find(CHOICE).select_option("prism-meadow")
        game.click(".middle")
        expect(find(WATCH)).to_contain_text("投入 90/720 金")
        game.site(2)
        game.click("[data-act=sell]")
        game.click("[data-act=sell-now]")
        expect(find(WATCH)).to_have_attribute("data-state", "missed")
        expect(find(WATCH)).to_contain_text("开战后卖过塔")
        game.click("[data-act=pause]")
        game.click("[data-act=retry]")
        expect(find(WATCH)).to_have_attribute("data-state", "tracking")
        expect(find(WATCH)).to_contain_text("投入 0/720 金 · 点灯 0/1")
        game.click("[data-act=pause]")
        find(CHOICE).select_option(value="")
        game.click(".menu-row [data-act=home]")
        page.reload(wait_until="networkidle")
        game.click(START)
        expect(find("#launch")).to_be_visible()
        expect(find(WATCH)).to_be_hidden()
        assert not errors, errors
        print(size, "空档游客、旧局选择、投入与回售、点灯、追踪开关、续玩和失效后再试通过")


def single_tower_run():
    source = """
        import {simulate, meadowPlans} from './tools/strategies.ts';
        import {LEVELS} from './src/core/content.ts';
        const plan = meadowPlans.find(({name}) => name === '只建爆栗炮');
        const {ticks, stars, record} = simulate(LEVELS[0], {...plan, clear:'break'});
        console.log(JSON.stringify({ticks, stars, record}))
    """
    run = json.loads(subprocess.check_output(
        ["node", "--import", "tsx", "--input-type=module", "-e", source], cwd=ROOT))
    assert run["stars"] == 3 and len(run["record"]) > 10
    return run


def ordinary(browser, touch, run):
    width, height = (390, 844) if touch else (1366, 768)
    with browser.new_context(viewport=dict(width=width, height=height), has_touch=touch,
                             is_mobile=touch, service_workers="block") as context:
        context.route("**/*", serve)
        page = context.new_page()
        page.set_default_timeout(7500)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script(FRAMES)
        page.goto(ORIGIN + "/", wait_until="networkidle")
        game = Collector(page, touch)
        find = game.find
        game.click(GALLERY)
        game.category("mastery", 9)
        game.click('.medal-slot[data-medal="distant-glow"]')
        expect(find(".medal-gate")).to_contain_text("月莲环池")
        expect(find(PLAY)).to_have_count(0)
        game.click(".medal-back")
        game.category("challenge", 5)
        game.click('.medal-slot[data-medal="one-variety"]')
        expect(find(PLAY)).to_have_attribute("data-track", "one-variety")
        expect(find(".medal-stage-name")).to_contain_text("晴风草甸")
        game.reachable(PLAY)
        page.screenshot(path=OUT / f"one-detail-{width}.png", animations="disabled")
        game.click(PLAY)
        expect(find(WATCH)).to_contain_text("一枝成林")
        expect(find(WATCH)).not_to_contain_text("720")
        if touch:
            for w, h in SIZES:
                page.set_viewport_size(dict(width=w, height=h))
                page.wait_for_function("document.querySelector('#world').width === innerWidth", polling=30)
                check_controls(page, ".hud button")
                game.check_sites()
                overflow = find(WATCH).evaluate("el => el.scrollWidth - el.clientWidth")
                assert overflow <= 2, (w, h, overflow)
        page.evaluate("renderStart()")
        watch = find(WATCH)
        for entry in run["record"]:
            reached, state = page.evaluate("n => playUntil([n, 0, 0, 0])", entry["tick"])
            assert reached == entry["tick"] and not state
            game.command(entry["command"])
            expect(watch).to_have_attribute("data-state", "tracking")
            expect(watch).to_contain_text("一枝成林")
            expect(watch).not_to_contain_text("720")
        expect(watch).to_contain_text("蜜晶 4/4")
        page.screenshot(path=OUT / f"one-last-{width}.png", animations="disabled")
        reached, state = page.evaluate("n => playUntil([n, 0, 0, 0])", run["ticks"])
        assert reached == run["ticks"] and state == "result"
        expect(find(".criterion.pass")).to_have_count(3)
        expect(find(".medal-recap")).to_have_text("一枝成林 · 本局达标")
        expect(find(".prize-strip")).to_have_attribute("data-medal", "one-variety")
        game.reachable(".prize-strip")
        page.screenshot(path=OUT / f"one-result-{width}.png", animations="disabled")
        game.click(".prize-strip")
        game.click("[data-act=medal-equip]")
        expect(find("[data-act=medal-equip]")).to_have_attribute("aria-pressed", "true")
        game.click("#panel .close")
        game.click(".outcome [data-act=next]")
        expect(find("#location")).to_have_text("风车麦丘")
        expect(find(WATCH)).to_be_hidden()
        game.leave()
        game.click(GALLERY)
        game.category("challenge", 5)
        game.click('.medal-slot[data-medal="one-variety"]')
        expect(find("#medal-stage option")).to_have_count(2)
        expect(find(PLAY)).to_contain_text("再战第 1 关")
        find("#medal-stage").select_option("mill")
        expect(find(PLAY)).to_have_attribute("data-level", "mill")
        expect(find(PLAY)).to_contain_text("再战第 2 关")
        for _ in range(2):
            game.click("[data-act=medal-equip]")
            expect(find("#medal-stage")).to_have_value("mill")
            expect(find(PLAY)).to_contain_text("再战第 2 关")
            expect(find(".medal-portrait img")).to_have_attribute("src", "./art/thumbs/mill.webp")
        game.reachable(PLAY)
        page.screenshot(path=OUT / f"one-choose-{width}.png", animations="disabled")
        game.click(PLAY)
        expect(find("#location")).to_have_text("风车麦丘")
        expect(watch).to_contain_text("一枝成林")
        game.command({"op": "build", "site": 4, "kind": "pod"})
        game.command({"op": "build", "site": 2, "kind": "quill"})
        expect(watch).to_have_attribute("data-state", "adjust")
        game.click("#launch")
        expect(watch).to_have_attribute("data-state", "missed")
        expect(watch).to_contain_text("只能使用一种塔")
        game.click("[data-act=pause]")
        expect(find("#panel-title")).to_have_text("第 2 关 · 风车麦丘")
        expect(find(CHOICE)).to_have_value("one-variety")
        expect(find(".medal-control")).to_contain_text("只用一种塔")
        other = context.new_page()
        other.add_init_script(FRAMES)
        other.goto(ORIGIN + "/", wait_until="networkidle")
        second = Collector(other, touch)
        expect(second.find(START)).to_contain_text("继续")
        page.bring_to_front()
        find(CHOICE).select_option("quill-row")
        expect(find(".medal-control")).to_contain_text("满级棘羽矢")
        game.click(".menu-row [data-act=home]")
        other.bring_to_front()
        second.click(START)
        expect(second.find(WATCH)).to_contain_text("长坡箭雨")
        second.leave()
        other.close()
        page.bring_to_front()
        page.reload(wait_until="networkidle")
        game.click(START)
        expect(watch).to_contain_text("长坡箭雨")
        expect(watch).to_have_attribute("data-state", "tracking")
        assert not errors, errors
        print((width, height), "从空档实打单塔种三星、达成佩戴、切关、布阵可调整、违规变更和精通续玩通过")


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as driver, driver.chromium.launch(headless=True) as chromium:
        check_track_centers(chromium)
        single = single_tower_run()
        for simulated in (False, True):
            ordinary(chromium, simulated, single)
            checkpoint(chromium, simulated)
