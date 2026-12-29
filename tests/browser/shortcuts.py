"""先 npm run build，再执行 python -B tests/browser/shortcuts.py。两种输入各从空档开始。"""

import json
import sys

from play import FRAMES, ROOT, Meadow, serve_build
from playwright.sync_api import Browser, expect, sync_playwright

START = ".home [data-act=start]"
THIRD = '[data-site="2"]'


def keyboard_opening(game: Meadow) -> None:
    press = game.page.keyboard.press
    find = game.find
    press("Space")
    expect(find("#panel-title")).to_have_text("第 1 关 · 晴风草甸")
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
    expect(find("#build-picker")).to_be_visible()
    expect(find("#launch")).to_be_visible()
    find("[data-kind=nut]").focus()
    expect(find("#tip")).to_contain_text("135 金")
    expect(find("#cash")).to_have_text("180")
    press("1")
    expect(find("#build-picker")).to_be_hidden()
    expect(find(THIRD)).to_have_attribute("aria-label", "3 号豆荚连射 1 级")
    expect(find("#cash")).to_have_text("90")

    # 从买得起的 1 改选买不起的 2 后，点空台只弹菜单，不能沿用旧选择。
    press("1")
    press("2")
    press("ArrowLeft")
    press("Enter")
    expect(find("#cash")).to_have_text("90")
    expect(find("#build-picker")).to_be_visible()
    press("Escape")
    press("ArrowRight")
    expect(find(THIRD)).to_be_focused()

    # 建造后塔位按钮会重建。方向键应从上次位置继续，向上是 9 号蜜晶。
    press("ArrowUp")
    expect(find('[data-site="8"]')).to_be_focused()
    press("ArrowDown")
    expect(find(THIRD)).to_be_focused()
    press("Enter")
    expect(find(".tower-name")).to_contain_text("1 级")
    press("u")
    expect(find(".tower-name")).to_contain_text("2 级")
    expect(find("[data-act=upgrade]")).to_be_disabled()
    press("u")
    assert not find("#announcements").is_visible()
    expect(find(".tower-name")).to_contain_text("2 级")
    expect(find("#cash")).to_have_text("10")
    press("Escape")
    expect(find(".manage")).to_have_count(0)
    expect(find("#panel")).to_be_hidden()
    expect(find("#build-picker")).to_be_hidden()
    press("Escape")
    expect(find("#panel-title")).to_have_text("第 1 关 · 晴风草甸")
    press("Escape")
    expect(find("#panel")).to_be_hidden()
    press("x")
    expect(find("#speed")).to_have_text("2×")
    expect(find(THIRD)).to_be_focused()
    press("Enter")
    expect(find(".tower-name")).to_contain_text("2 级")
    expect(find("#launch")).to_be_visible()
    press("Shift+Enter")
    expect(find("#launch")).to_be_hidden()

    # 战斗中也能用键盘选台。余额不足时数字键不能绕过灰色卡片购买。
    press("ArrowLeft")
    expect(find('[data-site="1"]')).to_be_focused()
    press("Enter")
    expect(find("#build-picker .build-card[aria-disabled=true]")).to_have_count(3)
    expect(find("[data-kind=nut] .price")).to_have_text("135")
    press("2")
    expect(find("#cash")).to_have_text("10")
    assert "差" not in find("#announcements").text_content()
    expect(find('[data-site="1"]')).to_have_attribute("aria-label", "2 号空塔位")
    press("Escape")
    expect(find("#build-picker")).to_be_hidden()
    expect(find("#panel")).to_be_hidden()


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
        game.site(0)
        game.click("[data-kind=nut]")
    else:
        game.page.keyboard.press("2")
        expect(find("#tip")).to_contain_text("爆栗炮")
        expect(find("#cash")).to_have_text("182")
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
    expect(stale.find("#panel-title")).to_have_text("第 1 关 · 晴风草甸")
    with stale.page.context.new_page() as page:
        page.goto(url, wait_until="networkidle")
        active = Meadow(page, False)
        active.perfect()
        active.click(START)
        expect(active.find("#location")).to_have_text("风车麦丘")
        active.site(2)
        active.click("[data-kind=quill]")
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


def checkpoint_owner(game: Meadow, outcome: str) -> None:
    # 沿用双页实玩留下的第二关断点。只拒绝本页写入续局，仍可读、删和保存星级。
    page = game.page
    read = "localStorage.getItem('project10086.run')"
    original = page.evaluate(read)
    assert original and json.loads(original)["levelId"] == "mill"
    expect(game.find(START)).to_contain_text("风车麦丘")
    game.click(".home [data-act=levels]")
    same = outcome == "同关重开"
    game.click(f'[data-act=stage][data-index="{1 if same else 0}"]')
    expect(game.find("#panel-title")).to_have_text("还有一局在进行")
    game.click("[data-act=fresh]")
    expect(game.find("#location")).to_have_text("风车麦丘" if same else "晴风草甸")
    if outcome == "胜利":
        game.purchase(2, 90, 80, build="pod")
    page.evaluate("""() => {
        const save = Storage.prototype.setItem;
        window.refusedRuns = 0;
        Storage.prototype.setItem = function(key, value) {
            if (this === localStorage && key === 'project10086.run') {
                window.refusedRuns++;
                throw new DOMException('测试容量不足', 'QuotaExceededError');
            }
            return save.call(this, key, value);
        };
        window.restoreWrites = () => { Storage.prototype.setItem = save; };
    }""")
    game.click("#launch")
    assert page.evaluate("window.refusedRuns") > 0, f"{outcome}未触发续局写入故障"
    assert page.evaluate(read) == original, f"{outcome}开波写入失败时旧局丢失"
    if outcome == "恢复写入":
        # 同一新局首次保存失败，恢复写入后用切换倍速触发重试，再重载续玩至结算。
        page.evaluate("restoreWrites()")
        game.click("[data-act=speed]")
        game.advance(4)
        game.leave()
        saved = json.loads(page.evaluate(read))
        assert saved["levelId"] == "meadow" and saved["speed"] == 2 and saved["tick"] > 0
        page.reload(wait_until="networkidle")
        expect(game.find(START)).to_contain_text("晴风草甸")
        game.click(START)
        expect(game.find("#speed")).to_have_text("2×")
        game.advance(180, until=".outcome.lost")
        assert page.evaluate(read) is None, "已成功接替旧局的战斗结束后应清除自己的断点"
        return

    game.click("[data-act=speed]")
    if outcome in ("暂停重开", "同关重开"):
        game.advance(4)
        game.click("[data-act=pause]")
        game.click(".menu-row [data-act=retry]")
        expect(game.find("#launch")).to_have_text("开始战斗")
        game.leave()
    else:
        if outcome == "胜利":
            game.purchase(2, 125)
            game.purchase(3, 135, 110, 165, build="nut")
            game.purchase(1, 135, 110, 165, build="nut")
            game.purchase(4, 90, 80, 125, build="pod")
            game.win(2)
        else:
            game.advance(180, until=".outcome.lost")
        game.click(".outcome [data-act=home]")
    assert page.evaluate(read) == original, f"{outcome}后误删或改写了第二关旧断点"
    page.reload(wait_until="networkidle")
    expect(game.find(START)).to_contain_text("风车麦丘")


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
                game.leave()
                for outcome in ("胜利", "失败", "暂停重开", "同关重开", "恢复写入"):
                    checkpoint_owner(game, outcome)
                print("换关写入失败时胜负、暂停重开与同关重开保留旧局，恢复后新局可续玩及清理")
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
