"""游客从收藏室追踪一项炫彩，检查暂停、预算、断点与主动切换。"""

from playwright.sync_api import expect, sync_playwright

from campaign import FRAMES
from first_run import SIZES, check_controls
from medals import Collector, GALLERY, ORIGIN, PLAY, serve
from play import ROOT

OUT = ROOT / "test-results" / "tracking"
START = ".home [data-act=start]"
TOGGLE = '[data-act="track"]'
WATCH = "#prism-watch"


def open_goal(game):
    game.click(GALLERY)
    game.click('.medal-filters [data-filter="prism"]')
    game.click('[data-act="medal-detail"][data-medal="prism-meadow"]')
    expect(game.find(PLAY)).to_have_attribute("data-track", "prism")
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
        page.evaluate("playUntil([170,0,0,0])")
        expect(find("#charge")).to_have_text("1")
        expect(find(WATCH)).to_contain_text("投入 90/720 金 · 点灯 0/1")
        game.site(2)
        game.click("[data-act=light]")
        expect(find(WATCH)).to_contain_text("投入 90/720 金 · 点灯 1/1")
        game.click("[data-act=pause]")
        expect(find(TOGGLE)).to_have_attribute("aria-pressed", "true")
        expect(find(".prism-control")).to_contain_text("开战后不卖塔")
        expect(find(".prism-control")).to_contain_text("投入 90/720 金")
        if touch:
            for w, h in SIZES:
                page.set_viewport_size(dict(width=w, height=h))
                check_controls(page, "#panel button")
                if w in (568, 852, 360):
                    page.screenshot(path=OUT / f"pause-{w}.png", animations="disabled")
        game.click("[data-act=toggle-sfx]")
        expect(find(TOGGLE)).to_have_attribute("aria-pressed", "true")
        game.click(".menu-row [data-act=home]")
        page.reload(wait_until="networkidle")
        game.click(START)
        expect(find(WATCH)).to_contain_text("投入 90/720 金 · 点灯 1/1")
        game.click("[data-act=pause]")
        game.click(TOGGLE)
        expect(find(TOGGLE)).to_have_attribute("aria-pressed", "false")
        game.click(".middle")
        expect(find(WATCH)).to_be_hidden()
        game.click("[data-act=pause]")
        game.click(TOGGLE)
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
        game.click(TOGGLE)
        game.click(".menu-row [data-act=home]")
        page.reload(wait_until="networkidle")
        game.click(START)
        expect(find("#launch")).to_be_visible()
        expect(find(WATCH)).to_be_hidden()
        assert not errors, errors
        print(size, "空档游客、旧局选择、投入与回售、点灯、追踪开关、续玩和失效后再试通过")


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as driver, driver.chromium.launch(headless=True) as chromium:
        for simulated in (False, True):
            checkpoint(chromium, simulated)
