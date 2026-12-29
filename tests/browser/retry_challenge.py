"""从奖章追踪条重试挑战。python -B tests/browser/retry_challenge.py [--dist dist]"""

import argparse
import sys
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import Browser, expect, sync_playwright

import medals
from first_run import check_controls
from journey import seed
from medals import Collector, GALLERY, ORIGIN, PLAY
from play import DIST, FRAMES, ROOT
from tracking import START, WATCH, open_goal

OUT = ROOT / "test-results" / "retry-challenge"
RETRY_GOAL = f"{WATCH} button[data-act=retry-goal]"
REUSE = "#panel [data-act=reuse]"
RETRY = "#panel [data-act=retry]"
CONTINUE = "#panel [data-act=keep-playing]"
POD = {"op": "build", "site": 0, "kind": "pod"}


def shot(game: Collector, name: str) -> None:
    size = game.page.viewport_size
    game.page.screenshot(path=OUT / f"{size['width']}x{size['height']}-{name}.png", animations="disabled")


def check_tracking(game: Collector, state: str = "tracking") -> None:
    expect(game.find(WATCH)).to_have_attribute("data-state", state)
    expect(game.find(RETRY_GOAL)).to_be_hidden()


def check_opening(game: Collector, reuse: bool) -> None:
    find = game.find
    expect(find("#panel")).to_be_hidden()
    expect(find("#launch")).to_have_text("开始战斗")
    expect(find("#launch")).to_be_visible()
    expect(find("#location")).to_have_text("晴风草甸")
    expect(find("#life")).to_have_text("10")
    expect(find("#cash")).to_have_text("90" if reuse else "180")
    expect(find("#charge")).to_have_text("0")
    expect(find("#speed")).to_have_text("1×")
    expect(find("#crystal-count")).to_have_text("0/4")
    expect(find('[data-site="0"]')).to_have_attribute("aria-label", "1 号豆荚连射 1 级" if reuse else "1 号空塔位")
    expect(find('[data-site][aria-label*="空塔位"]')).to_have_count(6 if reuse else 7)
    check_tracking(game)
    expect(find(WATCH)).to_contain_text(f"一萤守草甸 · 投入 {90 if reuse else 0}/720 金 · 点灯 0/1")
    assert game.page.evaluate("""() => ['project10086.run', 'project10086.watch'].every(
        key => localStorage.getItem(key) === null)"""), "重开后仍保留上局断点或奖章标记"


def miss(game: Collector, *, late_build: bool = False) -> None:
    game.command({"op": "launch"})
    if late_build:
        # 开波后同一步买的塔，也不属于开局。
        game.command(POD)
    check_tracking(game)
    game.advance(until=f"{WATCH}[data-state=missed]")
    expect(game.find("#wave")).to_have_text("第 1 / 10 波")
    expect(game.find("#life")).to_have_text("9")
    expect(game.find("#cash")).to_have_text("104")  # 剩 90 金，拦下两只紫绒球各得 7 金。
    expect(game.find(WATCH)).to_contain_text("星灯已受损")
    expect(game.find(RETRY_GOAL)).to_be_visible()
    expect(game.find(RETRY_GOAL)).to_be_enabled()


def dialog(game: Collector, *, reuse: bool = True) -> None:
    game.click(RETRY_GOAL)
    expect(game.find("#panel")).to_be_visible()
    expect(game.find("#panel-title")).to_have_text("重试挑战")
    expect(game.find("#panel [data-act=close]")).to_be_visible()
    expect(game.find(CONTINUE)).to_contain_text("继续")
    expect(game.find(RETRY)).to_have_text("重新布阵")
    if reuse:
        expect(game.find(REUSE)).to_have_text("沿用开局")
    else:
        expect(game.find(REUSE)).to_have_count(0)
    check_controls(game.page, "#panel button")


def check_layout(game: Collector) -> None:
    page = game.page
    sizes = [(320, 568), (568, 320), (780, 360), (360, 780)] if game.touch else [(1366, 768)]
    for width, height in sizes:
        page.set_viewport_size(dict(width=width, height=height))
        page.wait_for_function("""() => document.querySelector('#world').width === innerWidth * devicePixelRatio""",
                               polling=25)
        check_controls(page, ".hud button")
        game.check_sites()
        assert page.evaluate("document.elementFromPoint(innerWidth/2, innerHeight/2)?.id === 'world'"), (width, height)
        box = game.find(RETRY_GOAL).bounding_box()
        assert box and min(box["width"], box["height"]) >= 44, (width, height, box)
        shot(game, "missed")
        dialog(game)
        expect(game.find("#panel")).to_contain_text("一萤守草甸")
        expect(game.find("#panel")).to_contain_text("星灯已受损")
        shot(game, "dialog")
        game.click("#panel [data-act=close]")
        expect(game.find("#panel")).to_be_hidden()


def challenge(game: Collector) -> None:
    page, find = game.page, game.find
    open_goal(game)
    check_opening(game, False)
    game.command(POD)
    miss(game)
    check_layout(game)
    # 局中花掉 80 金升级。取消后继续原局，沿用开局才回到一级塔。
    game.command({"op": "upgrade", "site": 0})
    dialog(game)
    game.advance(24)
    expect(find("#life")).to_have_text("9")
    expect(find("#cash")).to_have_text("24")
    game.click(CONTINUE)
    expect(find("#panel")).to_be_hidden()
    expect(find('[data-site="0"]')).to_have_attribute("aria-label", "1 号豆荚连射 2 级")
    game.advance(26)
    assert int(find("#life").inner_text()) < 9, "取消重试后战斗未恢复"
    dialog(game)
    game.click(REUSE)
    check_opening(game, True)
    shot(game, "reused")
    miss(game)
    dialog(game)
    if not game.touch:
        expect(find(CONTINUE)).to_be_focused()
        page.keyboard.press("Escape")
        expect(find("#panel")).to_be_hidden()
        expect(find(RETRY_GOAL)).to_be_focused()
        dialog(game)

    # 尚未选定重开方式时刷新，必须仍能回到这次失误，不能提前清档。
    page.reload(wait_until="networkidle")
    expect(find(START)).to_contain_text("继续第 1 波")
    game.click(START)
    expect(find("#life")).to_have_text("9")
    expect(find("#cash")).to_have_text("104")
    expect(find(WATCH)).to_contain_text("一萤守草甸")
    expect(find(WATCH)).to_have_attribute("data-state", "missed")
    dialog(game)
    game.click(REUSE)
    check_opening(game, True)
    page.reload(wait_until="networkidle")
    expect(find(START)).to_have_text("开始守护")

    open_goal(game)
    miss(game, late_build=True)
    dialog(game, reuse=False)
    shot(game, "empty-opening")
    game.click(RETRY)
    check_opening(game, False)

    # 当前已卖光，开局仍有塔。即使可以沿用，主动选择重新布阵也应恢复空阵。
    game.command(POD)
    game.command({"op": "launch"})
    game.command({"op": "sell", "site": 0})
    expect(find(WATCH)).to_contain_text("开战后卖过塔")
    dialog(game)
    game.click(RETRY)
    check_opening(game, False)
    page.reload(wait_until="networkidle")
    expect(find(START)).to_have_text("开始守护")


def adjustable(game: Collector) -> None:
    # 只预置首关一星解锁第二关。两种一级塔总价超过首关开局资金。
    seed(game.page, 1, 1)
    game.click(GALLERY)
    game.click('.medal-filters [data-filter="challenge"]')
    game.click('.medal-slot[data-medal="one-variety"]')
    game.find("#medal-stage").select_option("mill")
    game.click(PLAY)
    game.command({"op": "build", "site": 4, "kind": "pod"})
    game.command({"op": "build", "site": 2, "kind": "quill"})
    check_tracking(game, "adjust")
    expect(game.find(WATCH)).to_contain_text("开波前可调整")
    game.command({"op": "launch"})
    expect(game.find(WATCH)).to_have_attribute("data-state", "missed")
    dialog(game)
    game.click(REUSE)
    check_tracking(game, "adjust")
    game.command({"op": "sell", "site": 2})
    check_tracking(game)
    game.command({"op": "launch"})
    check_tracking(game)
    expect(game.find(WATCH)).to_contain_text("一枝成林")


def run(browser: Browser, touch: bool) -> None:
    width, height = (360, 780) if touch else (1366, 768)
    with browser.new_context(viewport=dict(width=width, height=height), has_touch=touch, is_mobile=touch,
                             device_scale_factor=2 if touch else 1, service_workers="block") as context:
        context.route("**/*", medals.serve)
        context.add_init_script(FRAMES)
        page = context.new_page()
        page.set_default_timeout(6500)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(ORIGIN + "/", wait_until="networkidle")
        game = Collector(page, touch)
        challenge(game)
        adjustable(game)
        assert not errors, errors
        print(f"{width}×{height} 三次漏怪、取消继续、沿用开局、空阵重排、清理旧局和可调整挑战通过")


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST, help="普通 Web 构建目录")
    dist = parser.parse_args().dist.resolve()
    if not (dist / "index.html").is_file():
        raise FileNotFoundError(dist / "index.html")
    OUT.mkdir(parents=True, exist_ok=True)
    with patch.object(medals, "DIST", dist), sync_playwright() as pw, pw.chromium.launch(headless=True) as browser:
        print(f"Chromium {browser.version}，{dist.name}，受控帧，独立游客档")
        for simulated in (False, True):
            run(browser, simulated)
