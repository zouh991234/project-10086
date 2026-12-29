"""先 npm run build，再执行 python -B tests/browser/shortcuts.py。两种输入各从空档开始。"""

import sys

from play import FRAMES, ROOT, Meadow, serve_build
from playwright.sync_api import Browser, expect, sync_playwright

START = ".home [data-act=start]"
THIRD = '[data-site="2"]'


def keyboard_opening(game: Meadow) -> None:
    press = game.page.keyboard.press
    find = game.find
    press("Space")
    expect(find("#panel-title")).to_have_text("休息一下")
    press("Escape")
    expect(find("#panel")).to_be_hidden()

    # 首次导航落在推荐的 3 号木台。左右移动后用回车选中，不能同时开波。
    press("ArrowRight")
    expect(find(THIRD)).to_be_focused()
    press("ArrowLeft")
    expect(find('[data-site="1"]')).to_be_focused()
    press("ArrowRight")
    expect(find(THIRD)).to_be_focused()
    press("Enter")
    expect(find("#tip")).to_contain_text("选一种塔")
    expect(find("#launch")).to_be_visible()
    press("1")
    expect(find(THIRD)).to_have_attribute("aria-label", "3 号豆荚连射 1 级")
    expect(find("#cash")).to_have_text("90")

    # 建造后塔位按钮会重建。方向键应从上次位置继续，向上是 9 号蜜晶。
    press("ArrowUp")
    expect(find('[data-site="8"]')).to_be_focused()
    press("ArrowDown")
    expect(find(THIRD)).to_be_focused()
    press("Enter")
    expect(find(".tower-name")).to_contain_text("1 级")
    press("u")
    expect(find(".tower-name")).to_contain_text("2 级")
    press("u")
    expect(find("#announcements")).to_have_text("还差 115 金")
    expect(find("#cash")).to_have_text("10")
    press("Escape")
    expect(find(".manage")).to_have_count(0)
    expect(find("#panel")).to_be_hidden()
    expect(find("[data-kind=nut] .price")).to_have_text("差125")
    expect(find("[data-kind=nut]")).to_have_attribute("aria-pressed", "false")
    press("Escape")
    expect(find("#panel-title")).to_have_text("休息一下")
    press("Escape")
    expect(find("#panel")).to_be_hidden()
    press("x")
    expect(find("#speed")).to_have_text("2×")
    press("Enter")
    expect(find("#launch")).to_be_hidden()


def reuse_opening(game: Meadow) -> None:
    find = game.find
    expect(find(START)).to_have_text("开始守护")
    game.click(START)
    game.ready()
    if game.touch:
        game.site(2)
        game.click("[data-kind=pod]")
        game.site(2)
        game.click("[data-act=upgrade]")
        game.click("[data-act=deselect]")
        game.click("[data-act=speed]")
        game.click("#launch")
    else:
        keyboard_opening(game)
    expect(find("#cash")).to_have_text("10")
    expect(find(THIRD)).to_have_attribute("aria-label", "3 号豆荚连射 2 级")
    game.site(8)
    expect(find("#target-card")).to_contain_text("128/128")
    if not game.touch:
        press = game.page.keyboard.press
        press("v")
        expect(find("#panel-title")).to_have_text("来袭预告")
        expect(find(".forecasts article")).to_have_count(10)
        press("x")
        press("c")
        game.advance(20)
        expect(find("#target-card")).to_contain_text("128/128")
        expect(find("#speed")).to_have_text("2×")
        press("Escape")
        expect(find("#panel")).to_be_hidden()

    # 先清障赚取 45 金和一枚萤火，再把开局二级塔换成另一处的爆栗炮。
    game.advance(until="#charge", minimum=1)
    expect(find("#cash")).to_have_text("55")
    game.site(2)
    game.click("[data-act=sell]")
    expect(find(".sell-prompt")).to_contain_text("收回 127 金")
    game.click("[data-act=sell-now]")
    expect(find("#cash")).to_have_text("182")
    if game.touch:
        game.click("[data-kind=nut]")
    else:
        game.page.keyboard.press("2")
    expect(find("[data-kind=nut]")).to_have_attribute("aria-pressed", "true")
    game.site(0)
    expect(find("#cash")).to_have_text("47")
    expect(find('[data-site="0"]')).to_have_attribute("aria-label", "1 号爆栗炮 1 级")
    game.advance(180, until=".outcome")
    expect(find(".outcome.lost")).to_contain_text("坚持到第 3 波")
    expect(find(".results")).to_contain_text("1/4")
    game.click("[data-act=reuse]")
    expect(find("#launch")).to_have_text("开始战斗")
    expect(find("#cash")).to_have_text("10")
    expect(find("#life")).to_have_text("10")
    expect(find("#charge")).to_have_text("0")
    expect(find("#speed")).to_have_text("1×")
    expect(find("#target-card")).to_be_hidden()
    expect(find('[data-site][aria-label*="蜜晶"]')).to_have_count(4)
    expect(find('[data-site][aria-label*="空塔位"]')).to_have_count(6)
    expect(find(THIRD)).to_have_attribute("aria-label", "3 号豆荚连射 2 级")
    expect(find('[data-site="0"]')).to_have_attribute("aria-label", "1 号空塔位")
    game.site(2)
    game.click("[data-act=sell]")
    expect(find(".sell-prompt")).to_contain_text("收回 170 金")
    game.click("[data-act=sell-now]")
    game.ready()


def cross_level(stale: Meadow, url: str) -> None:
    # 旧页还停在首关布阵。另一页从空档打完首关并保存第二关，旧页须在回营时重新判断解锁。
    stale.click("[data-act=pause]")
    expect(stale.find("#panel-title")).to_have_text("休息一下")
    with stale.page.context.new_page() as page:
        page.goto(url, wait_until="networkidle")
        active = Meadow(page, False)
        active.perfect()
        active.click(START)
        expect(active.find("#location")).to_have_text("风车麦丘")
        active.click("[data-kind=quill]")
        active.site(2)
        active.click("[data-act=speed]")
        active.click("#launch")
        active.advance(4)
        active.leave()
        expect(active.find(START)).to_contain_text("风车麦丘")
    stale.page.bring_to_front()
    stale.click(".menu-row [data-act=home]")
    expect(stale.find(".camp-stars")).to_contain_text("3/30")
    expect(stale.find(START)).to_contain_text("风车麦丘")
    expect(stale.find(START)).to_contain_text("继续第 1 波")
    stale.click(START)
    expect(stale.find("#location")).to_have_text("风车麦丘")
    expect(stale.find(THIRD)).to_have_attribute("aria-label", "3 号棘羽矢 1 级")
    expect(stale.find("#speed")).to_have_text("2×")
    expect(stale.find("#cash")).to_have_text("90")
    expect(stale.find("#launch")).to_be_hidden()


def run(browser: Browser, url: str, touch: bool) -> None:
    width, height = (390, 844) if touch else (1366, 768)
    with browser.new_context(
        viewport={"width": width, "height": height},
        has_touch=touch, is_mobile=touch, device_scale_factor=2 if touch else 1,
    ) as context:
        errors: list[str] = []
        context.on("weberror", lambda event: errors.append(str(event.error)))
        context.add_init_script(FRAMES)
        page = context.new_page()
        page.set_default_timeout(5000)
        game = Meadow(page, touch)
        try:
            page.goto(url, wait_until="networkidle")
            reuse_opening(game)
            if not touch:
                cross_level(game, url)
            assert not errors, errors
            mode = "触屏" if touch else "键盘、预告与双页跨关续玩"
            print(f"{width}×{height} {mode}，第三波失败、沿用开局及无损换阵通过")
        except Exception:
            page.screenshot(path=ROOT / "test-results" / "browser" / f"shortcuts-{width}.png", timeout=20000)
            raise


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    with serve_build() as base, sync_playwright() as driver, driver.chromium.launch(headless=True) as browser:
        print(f"Chromium {browser.version} 空档实操，受控帧，不注入存档")
        run(browser, base, touch=False)
        run(browser, base, touch=True)
