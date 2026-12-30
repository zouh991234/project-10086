"""空游客实打草甸，检查奖章补存、下一关暂停回营和双页佩戴。

python -B tests/browser/payout_recovery.py --dist dist [--case medals]
"""

import argparse
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from playwright.sync_api import Browser, Route, expect, sync_playwright

import play
from hero_payout import PAYOUT, REFUSE, RETRY
from hero_skills import START, HeroGame

HOME = "#panel .menu-row [data-act=home]"
GALLERY = ".home [data-act=medals]"
EQUIP = "#panel [data-act=medal-equip]"
CASES = ("medals", "profile-medals", "pause", "pause-retry", "equip", "unequip")


def meadow_win(game: HeroGame, blocked: tuple[str, ...]) -> dict:
    # 从空档实打两星。两座满级豆荚带来的「双荚齐发」不能靠最高星补发。
    expect(game.find(START)).to_have_text("开始守护")
    assert not game.page.evaluate("localStorage.length")
    game.click(START)
    game.ready()
    game.purchase(2, 90, 80, build="pod")
    game.click("#launch")
    game.click("[data-act=speed]")
    game.purchase(2, 125)
    game.purchase(3, 135, 110, 165, build="nut")
    game.purchase(1, 135, 110, 165, build="nut")
    game.purchase(4, 90, 80, 125, build="pod")
    game.advance(until="#threat:not([hidden])")
    # 首领登场后仍可能触发自动保存。取进入战报前最后一帧的实际断点作为比较基准。
    game.page.evaluate("""() => {
        const frame = window.renderCurrentFrame
        window.renderCurrentFrame = () => {
            window.beforeResult = localStorage.getItem('project10086.run')
            frame()
            if (document.querySelector('.outcome')) window.renderCurrentFrame = frame
        }
    }""")
    if blocked:
        game.page.evaluate(REFUSE, blocked)
    game.win(2)
    checkpoint = game.page.evaluate("JSON.parse(beforeResult)")
    assert checkpoint and checkpoint["levelId"] == "meadow" and checkpoint["version"] == 5 and checkpoint["tick"] > 0
    expect(game.find(PAYOUT)).to_contain_text("首次亲守 +1")
    expect(game.find(".prize-strip")).to_be_visible()
    if blocked:
        assert set(game.page.evaluate("payoutTest.failed")) == set(blocked)
        retry = game.find(RETRY).is_visible()
        kept = game.stored("run") == checkpoint
        assert kept and retry, f"拦截 {blocked} 后，首领断点保留 {kept}，可重试 {retry}"
    return checkpoint


def medals(game: HeroGame, with_profile: bool) -> None:
    blocked = ("profile", "medals") if with_profile else ("medals",)
    checkpoint = meadow_win(game, blocked)
    paid = game.stored("camp")
    assert paid and paid["dew"] == 2 and paid["wins"]["guo"] == ["meadow"]
    assert game.stored("medals") is None
    if with_profile:
        assert not (game.stored("profile") or {}).get("stars")
        game.page.evaluate("payoutTest.allowProfile()")
        game.click(RETRY)
        assert (game.stored("profile") or {}).get("stars") == {"meadow": 2}
        attempts = game.page.evaluate("payoutTest.failed.filter(k => k === 'medals').length")
        assert attempts >= 2, "重试只补存了星级，没有重试奖章"
        assert game.stored("medals") is None and game.stored("run") == checkpoint
        expect(game.find(RETRY)).to_be_enabled()
    assert (game.stored("profile") or {}).get("stars") == {"meadow": 2}
    if not with_profile:
        # 战报顶部保留故障提示时，紧凑横屏和竖屏也能直接触及重试按钮与新奖章。
        for width, height in [(568, 320), (844, 390), (320, 568), (390, 844), (1366, 768)]:
            game.page.set_viewport_size({"width": width, "height": height})
            expect(game.find(RETRY)).to_be_in_viewport(ratio=1)
            expect(game.find(".prize-strip")).to_be_in_viewport(ratio=1)
            assert game.find(".result-body").evaluate("e => e.scrollWidth <= e.clientWidth + 1")
    game.page.evaluate("payoutTest.restore()")
    game.click(RETRY)
    expect(game.find("#panel .save-warning")).to_have_count(0)
    expect(game.find(PAYOUT)).to_have_count(1)
    assert game.stored("run") is None and game.stored("camp") == paid
    game.click(HOME)
    expect(game.find(START)).to_be_visible()
    game.page.reload(wait_until="networkidle")
    saved = game.stored("medals")
    assert saved and saved["medals"]["pod-pair"]["value"] == 2, "刷新后没有双荚齐发"
    assert game.stored("camp") == paid and game.stored("run") is None
    game.click(GALLERY)
    expect(game.find('.medal-slot[data-medal="pod-pair"]')).to_have_attribute("data-earned", "true")
    print("补存并重载，双荚齐发保留，2 星、2 星露，已清理胜局断点")


def pause(game: HeroGame, retry: bool) -> None:
    checkpoint = meadow_win(game, ("profile", "medals") if retry else ("profile",))
    # 受控帧下末次塔操作紧邻战报，等过战场松手后的 420 毫秒连点保护。
    game.page.wait_for_timeout(450)
    game.click(".outcome [data-act=next]")
    expect(game.find("#location")).to_have_text("风车麦丘")
    game.purchase(4, 90, build="pod")
    game.click("#launch")
    expect(game.find("#launch")).to_be_hidden()
    game.click("#speed")
    game.advance(9)
    game.click("#hero-skill")
    game.click("[data-act=pause]")
    expect(game.find(HOME)).to_have_text("回营地")
    assert game.stored("run") == checkpoint, "首关星级未补存就替换了胜局断点"
    if retry:
        # 刚进入第二关时存储仍拒写。先在暂停页重试一次，确保旧断点没有被强行替换。
        assert game.find(RETRY).is_visible(), "暂停页没有为上一关提供重试保存入口"
        game.click(RETRY)
        expect(game.find(RETRY)).to_be_enabled()
        assert game.stored("run") == checkpoint and game.stored("medals") is None
    game.page.evaluate("payoutTest.restore()")
    game.click(RETRY if retry else "[data-act=toggle-sfx]")
    expect(game.find("#panel .save-warning")).to_have_count(0)
    profile = game.stored("profile")
    assert profile and profile["stars"] == {"meadow": 2}
    if not retry:
        assert not profile["settings"]["sfx"], "音效开关没有保存"
    expect(game.find(HOME)).to_have_text("保存回营")
    game.click(HOME)
    expect(game.find(START)).to_be_visible()
    run = game.stored("run")
    level = run and run["levelId"]
    assert run and level == "mill", f"点击保存回营后实际断点为 {level}，风车麦丘进度丢失"
    assert run["tick"] == 120 and run["speed"] == 2 and run["version"] == 5 and run["guardian"] == "guo"
    game.page.reload(wait_until="networkidle")
    medals = game.stored("medals")
    assert medals and medals["medals"]["pod-pair"]["value"] == 2
    assert (game.stored("camp") or {}).get("dew") == 2
    expect(game.find(START)).to_contain_text("风车麦丘")
    game.click(START)
    expect(game.find("#location")).to_have_text("风车麦丘")
    expect(game.find("#speed")).to_have_text("2×")
    expect(game.find("#hero-skill")).to_have_attribute("data-ready", "false")
    expect(game.find('[data-site="4"]')).to_have_attribute("aria-label", "5 号豆荚连射 1 级")
    assert game.stored("run") == run
    action = "暂停页重试" if retry else "切音效"
    print(f"{action}补存首关，刷新后续玩风车麦丘第 {run['tick']} 步，保留塔、2× 和英雄出招")


def same_action(game: HeroGame, url: str, remove: bool) -> None:
    meadow_win(game, ())
    game.click(HOME)
    game.click(GALLERY)
    game.click('.medal-slot[data-medal="first-light"]')
    if remove:
        game.click(EQUIP)
    other = HeroGame(game.page.context.new_page(), touch=False)
    other.page.goto(url, wait_until="networkidle")
    other.click(GALLERY)
    other.click('.medal-slot[data-medal="first-light"]')
    action = "从名片卸下" if remove else "佩戴到名片"
    target = None if remove else "first-light"
    for current in (other, game):
        expect(current.find(EQUIP)).to_have_text(action)
        current.click(EQUIP)
        saved = current.stored("medals")
        assert saved and saved["equipped"] == target, f"两页都点「{action}」，佩戴结果被反转"
        expect(current.find(EQUIP)).to_have_attribute("aria-pressed", str(not remove).lower())
    other.page.reload(wait_until="networkidle")
    other.click(GALLERY)
    expect(other.find('.medal-slot[data-medal="first-light"]')).to_have_attribute(
        "data-equipped", str(not remove).lower()
    )
    print(f"双页先后点「{action}」，重载后状态一致")


def check(browser: Browser, url: str, case: str) -> None:
    errors: list[str] = []

    def local_only(route: Route) -> None:
        if route.request.url.startswith(url) and route.request.method == "GET":
            route.continue_()
        else:
            errors.append("拦截非本地构建请求")
            route.abort()

    with browser.new_context(viewport={"width": 1366, "height": 768}, service_workers="block") as context:
        context.route("**/*", local_only)
        context.on("weberror", lambda error: errors.append(str(error.error)))
        context.set_default_timeout(7500)
        context.add_init_script(play.FRAMES)
        game = HeroGame(context.new_page(), touch=False)
        game.page.goto(url, wait_until="networkidle")
        if case in ("medals", "profile-medals"):
            medals(game, case == "profile-medals")
        elif case in ("pause", "pause-retry"):
            pause(game, case == "pause-retry")
        else:
            same_action(game, url, case == "unequip")
        assert not errors, errors


def main() -> None:
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
        sys.stderr.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=play.DIST, help="只读 Web 构建目录")
    parser.add_argument("--case", choices=CASES, help="仅运行指定场景，默认全部")
    args = parser.parse_args()
    failures = []
    with TemporaryDirectory(prefix="yadeng-073-payout-") as scratch, patch.dict(
        "os.environ", {"TEMP": scratch, "TMP": scratch, "TMPDIR": scratch}
    ), patch.object(play, "DIST", args.dist.resolve()), play.serve_build() as url, sync_playwright() as pw:
        with pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
            print(f"Chromium {browser.version} 无头静音，本机回环，空游客，鼠标实操，受控帧")
            for case in (args.case,) if args.case else CASES:
                print(f"检查 {case}")
                try:
                    check(browser, url, case)
                except AssertionError as error:
                    failures.append(case)
                    print(f"{case} 失败，{error}")
    if failures:
        print("未通过 " + "、".join(failures))
        raise SystemExit(1)


if __name__ == "__main__":
    main()
