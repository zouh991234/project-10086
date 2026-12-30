"""先构建 Web 和账号服务，再运行 python -B tests/browser/reward_next_run.py --dist dist [--case guest]。"""

import argparse
import os
import secrets
import sys
import traceback
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from playwright.sync_api import TimeoutError as PlaywrightTimeout
from playwright.sync_api import Page, expect, sync_playwright

from account_switch import CLOSE, START
from accounts import AccountGame, local_site
from camp_accounts import client, open_game
from camp_race import KEY
from hero_payout import REFUSE
from payout_recovery import HOME, PAYOUT
from play import DIST, ROOT
from reward_handoff import BALANCE
from startup import bundle

CASES = ("guest", "relogin", "delete", "run-retry", "card", "tabs", "other-card", "other-run")

# 只读当前玩家的本机记录。换号前留住原玩家的读取入口，编号和存档原文留在页面内。
STORE = """window.qaStore = () => {
    const id = localStorage.getItem('project10086.current')
    const prefix = id ? 'project10086.player.' + id + '.' : 'project10086.'
    const read = key => localStorage.getItem(prefix + key)
    const rewards = prefix + 'pendingRewards.'
    read.keys = () => Object.keys(localStorage).filter(key => key.startsWith(rewards))
    read.waiting = () => {
        const keys = read.keys()
        if (keys.length !== 1) return false
        const win = JSON.parse(localStorage.getItem(keys[0]))
        return win?.version === 1 && Object.keys(win).length === 4 &&
            Number.isSafeInteger(win.wonAt) && win.wonAt > 0 && win.wonAt <= Date.now() &&
            win.hero === 'guo' && win.levelId === 'meadow' && keys[0] === rewards + win.wonAt + '.guo.meadow'
    }
    return read
}"""


def mill(game: AccountGame) -> bytes:
    return bytes(game.page.evaluate("""async () => {
        const read = window.winner || qaStore()
        const raw = read('run'), run = JSON.parse(raw), watch = read('watch')
        if (run?.levelId !== 'mill' || run.version !== 5 || run.guardian !== 'guo' ||
            run.tick !== 120 || run.speed !== 2 || !watch?.startsWith('mill:quill-row:') ||
            JSON.parse(read('profile'))?.stars.meadow !== 2 ||
            JSON.parse(read('medals'))?.medals['pod-pair']?.value !== 2) throw Error()
        const data = new TextEncoder().encode(JSON.stringify([raw, watch]))
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)))
    }"""))


@contextmanager
def queued_win(game: AccountGame, holder: Page) -> Iterator[None]:
    expect(game.find(START)).to_have_text("开始守护")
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
    holder.evaluate("""key => {
        navigator.locks.request(key, () => new Promise(release => { window.releasePayout = release }))
    }""", KEY)
    holder.wait_for_function("typeof window.releasePayout === 'function'", polling=25)
    try:
        game.win(2)
        game.page.wait_for_function("""async key => (await navigator.locks.query()).pending.some(
            lock => lock.name === key && lock.mode === 'exclusive')""", arg=KEY, polling=25)
        expect(game.find(PAYOUT)).to_have_count(0)
        assert game.page.evaluate("""() => {
            window.winner = qaStore()
            window.meadowRun = winner('run')
            return JSON.parse(meadowRun)?.levelId === 'meadow' && winner('camp') === null &&
                JSON.parse(winner('profile'))?.stars.meadow === 2 &&
                JSON.parse(winner('medals'))?.medals['pod-pair']?.value === 2
        }""")
        yield
    finally:
        # 在游戏的写入之后再申请同名锁，确保旧回调已经执行完。
        holder.evaluate("""key => {
            navigator.locks.request(key, () => { window.drained = true })
            window.releasePayout()
        }""", KEY)
        holder.wait_for_function("window.drained === true", polling=25)


def pause_mill(game: AccountGame, *, from_result: bool = True) -> None:
    if from_result:
        game.find(".outcome [data-act=next]").press("Enter")
    expect(game.find("#location")).to_have_text("风车麦丘")
    game.purchase(4, 90, build="pod")
    game.click("#launch")
    game.click("#speed")
    game.advance(9)
    game.click("#hero-skill")
    game.click("[data-act=pause]")
    game.find("#watch-choice").select_option("quill-row")


def save_mill(game: AccountGame) -> bytes:
    expect(game.find(HOME)).to_have_text("保存回营")
    game.click(HOME)
    expect(game.find(START)).to_contain_text("风车麦丘")
    return mill(game)


def switch(game: AccountGame, case: str, name: str, password: str) -> None:
    if case == "guest":
        game.register(name, password)
        return
    if case == "delete":
        game.click("#panel [data-act=delete]")
        game.fill("password", password)
        game.consent("confirmDelete", "delete")
        game.submit("delete")
    else:
        game.submit("logout", control="#panel [data-act=logout]")
    game.guest()


def handoff(game: AccountGame, case: str) -> None:
    page = game.page
    name, password = "qa_" + secrets.token_hex(6), secrets.token_urlsafe(24)
    uploads: list[bool] = []
    page.on("request", lambda request: uploads.append(True) if request.method == "PUT" else None)
    if case != "guest":
        game.account()
        game.register(name, password)
        game.click(CLOSE)
    owner = "游客" if case == "guest" else name
    with queued_win(game, page):
        pause_mill(game)
        original = save_mill(game)
        assert page.evaluate("winner('camp') === null")
        journaled = page.evaluate("winner.waiting()")
        game.account()
        earned = game.status(owner, 2)
        switch(game, case, name, password)

    if case != "delete":
        assert mill(game) == original and page.evaluate("winner('camp') === null")
        assert page.evaluate("winner.waiting()") == journaled
    # 用另一身份刷新，丢弃获胜页面的全部内存，回到原玩家时不能依靠旧回调补发。
    for reload in (False, True):
        if reload:
            page.reload(wait_until="networkidle")
            game.account()
        game.status(name if case == "guest" else "游客", 0, 0)
        expect(game.find(BALANCE)).to_contain_text("星露 0")
        assert page.evaluate("""() => {
            const read = qaStore()
            return !read.keys().length && ['camp', 'run', 'watch'].every(key => read(key) === null)
        }""")
        if case == "delete":
            assert page.evaluate("!Object.keys(localStorage).some(k => k.startsWith('project10086.player.'))")
    if case == "delete":
        assert journaled
        print("排队期间注销，放锁及刷新后账号本地记录均已清除，游客为空")
        return
    if case == "guest":
        game.submit("logout", control="#panel [data-act=logout]")
        game.guest()
    else:
        game.login(name, password)
    game.status(owner, 2, earned)
    assert mill(game) == original
    wait_paid(game, case)
    assert journaled
    # 已打开的名片也要主动更新，不能关掉再开才看见奖励。
    expect(game.find(BALANCE)).to_contain_text("星露 2")
    game.click(CLOSE)
    resume(game, case, original, owner, earned)
    if case == "guest":
        assert not uploads


def run_retry(game: AccountGame) -> None:
    page = game.page
    with queued_win(game, page):
        # 仅拒写本页游客的战斗断点，先前的草甸断点与待发星露必须同时存在。
        page.evaluate(REFUSE, ["run"])
        try:
            pause_mill(game)
            expect(game.find(HOME)).to_have_text("回营地")
            expect(game.find("#panel .save-warning")).to_be_visible()
            assert page.evaluate("""payoutTest.failed.length > 0 && winner('run') === meadowRun &&
                winner('camp') === null && winner.waiting()""")
        finally:
            page.evaluate("payoutTest.restore()")
    # 放锁后不点击按钮，先确认旧局到账已在暂停页触发补存。
    wait_paid(game, "run-retry")
    expect(game.find(HOME)).to_have_text("保存回营")
    expect(game.find("#panel .save-warning")).to_have_count(0)
    original = mill(game)
    assert save_mill(game) == original
    resume(game, "run-retry", original)


def card(game: AccountGame) -> None:
    with queued_win(game, game.page):
        pause_mill(game)
        original = save_mill(game)
        game.account()
        earned = game.status("游客", 2)
        expect(game.find(BALANCE)).to_contain_text("星露 0")
        assert game.page.evaluate("winner('camp') === null && winner.waiting()")
    wait_paid(game, "card")
    expect(game.find(BALANCE)).to_contain_text("星露 2")
    assert mill(game) == original
    game.click(CLOSE)
    resume(game, "card", original, earned=earned)


def tabs(game: AccountGame) -> None:
    # 只加载构建内的同源静态图标来持锁。两个游戏页都关闭后，不留能代为结算的旧回调。
    context, url = game.page.context, game.page.url
    holder = context.new_page()
    holder.goto(url + "sprig.svg")
    game.page.bring_to_front()
    with queued_win(game, holder):
        other = open_game(context, url)
        expect(other.find(START)).to_contain_text("继续第 10 波")
        other.click(".home [data-act=levels]")
        other.click('[data-act=stage][data-index="1"]')
        other.click("#panel [data-act=fresh]")
        pause_mill(other, from_result=False)
        original = save_mill(other)
        game.page.close()
        assert mill(other) == original
        journaled = other.page.evaluate("qaStore().waiting()")
        other.page.close()
    assert holder.evaluate("localStorage.getItem('project10086.camp') === null")
    fresh = open_game(context, url)
    holder.close()
    assert mill(fresh) == original
    wait_paid(fresh, "tabs")
    assert journaled
    resume(fresh, "tabs", original)


def other_page(game: AccountGame, case: str) -> None:
    # 先获胜的页面排在写锁前面。第二页也等着补同一份，实际只能拿到 0。
    with queued_win(game, game.page):
        if case == "other-run":
            # 把结算页和补领页隔开，强制旧断点先清空，再放行麦丘补存。
            game.page.evaluate("""key => {
                navigator.locks.request(key, async () => {
                    const until = performance.now() + 3000
                    while (winner('run') !== null && performance.now() < until)
                        await new Promise(resolve => setTimeout(resolve, 20))
                    window.clearedBeforeRetry = winner('run') === null
                })
            }""", KEY)
        other = open_game(game.page.context, game.page.url)
        count = 3 if case == "other-run" else 2
        other.page.wait_for_function("""async ([key, count]) =>
            (await navigator.locks.query()).pending.filter(lock => lock.name === key).length >= count""",
            arg=[KEY, count], polling=25, timeout=4000)
        assert other.page.evaluate("qaStore().waiting()")
        if case == "other-card":
            other.account()
            expect(other.find(BALANCE)).to_contain_text("星露 0")
            other.find(BALANCE).focus()
        else:
            other.click(".home [data-act=levels]")
            other.click('[data-act=stage][data-index="1"]')
            other.click("#panel [data-act=fresh]")
            other.page.evaluate(REFUSE, ["run"])
            try:
                pause_mill(other, from_result=False)
                expect(other.find(HOME)).to_have_text("回营地")
                expect(other.find("#panel .save-warning")).to_be_visible()
                assert other.page.evaluate("payoutTest.failed.length > 0")
            finally:
                other.page.evaluate("payoutTest.restore()")
    wait_paid(other, case)
    assert other.page.evaluate("JSON.parse(qaStore()('camp')).revision === 1 && !qaStore().keys().length")
    if case == "other-card":
        expect(other.find(BALANCE)).to_contain_text("星露 2")
        expect(other.find(BALANCE)).to_be_focused()
        print("胜局由另一页入账，名片原位同步余额且保留焦点")
    else:
        assert game.page.evaluate("window.clearedBeforeRetry === true")
        expect(other.find(HOME)).to_have_text("保存回营")
        expect(other.find("#panel .save-warning")).to_have_count(0)
        original = mill(other)
        assert save_mill(other) == original
        resume(other, case, original)


def wait_paid(game: AccountGame, case: str) -> None:
    page = game.page
    # 先检查实际到账。旧包即使没有待发键，也必须走到原玩家的余额判定。
    try:
        page.wait_for_function("() => JSON.parse(qaStore()('camp'))?.dew === 2", polling=25, timeout=4000)
    except PlaywrightTimeout:
        dew = page.evaluate("JSON.parse(qaStore()('camp'))?.dew ?? 0")
        raise SystemExit(f"{case} 草甸两星已保存，原玩家实际星露 {dew}，应为 2") from None


def resume(game: AccountGame, case: str, original: bytes, owner: str = "游客", earned: int | None = None) -> None:
    page = game.page
    for reload in (False, True):
        if reload:
            page.reload(wait_until="networkidle")
        expect(game.find(START)).to_contain_text("风车麦丘")
        assert mill(game) == original
        assert page.evaluate("""() => {
            const read = qaStore(), camp = JSON.parse(read('camp'))
            return camp?.revision === 1 && camp.dew === 2 && camp.lastWin > 0 && camp.lastWin === camp.lastDay &&
                camp.wins.guo.length === 1 && camp.wins.guo[0] === 'meadow' && !read.keys().length
        }""")
        game.account()
        game.status(owner, 2, earned)
        expect(game.find(BALANCE)).to_contain_text("星露 2")
        game.click(CLOSE)
    game.click(START)
    expect(game.find("#location")).to_have_text("风车麦丘")
    expect(game.find("#speed")).to_have_text("2×")
    expect(game.find("#hero-skill")).to_have_attribute("data-ready", "false")
    expect(game.find('[data-site="4"]')).to_have_attribute("aria-label", "5 号豆荚连射 1 级")
    expect(game.find("#medal-watch")).to_contain_text("长坡箭雨")
    game.advance(3)
    game.click("[data-act=pause]")
    assert page.evaluate("JSON.parse(qaStore()('run')).tick > 120")
    print(f"{case} 原玩家首胜和亲守各得 1 星露，重载无重复，麦丘断点和追踪原文保留，续玩超过第 120 步")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST, help="普通 Web 构建目录")
    parser.add_argument("--case", choices=CASES, help="仅运行指定场景，默认全部")
    args = parser.parse_args()
    if not __debug__ or os.environ.get("DEBUG") or os.environ.get("PWDEBUG"):
        raise SystemExit("请开启 Python 断言并关闭调试日志")
    files, info = bundle(args.dist.resolve())
    html = files["index.html"]
    assert html.count(b"</head>") == 1 and b"<base" not in html.lower()
    files["index.html"] = html.replace(b"</head>", b'<meta name="game-api" content="./api/v1/" /></head>')
    with TemporaryDirectory(dir=ROOT) as scratch, patch.dict(
        os.environ, {"TEMP": scratch, "TMP": scratch, "TMPDIR": scratch}
    ), local_site() as url, sync_playwright() as driver, driver.chromium.launch(
        headless=True, args=["--mute-audio", "--disable-background-networking"],
    ) as browser:
        print(f"Chromium {browser.version} 无头静音，回环内存库，受控帧，Web {str(info['sha256'])[:16]}")
        for case in (args.case,) if args.case else CASES:
            print(f"检查 {case}", flush=True)
            with client(browser, url, files) as context:
                context.add_init_script(STORE)
                game = open_game(context, url)
                assert game.page.evaluate("isSecureContext && !!navigator.locks && localStorage.length === 0")
                if case == "run-retry":
                    run_retry(game)
                elif case == "card":
                    card(game)
                elif case == "tabs":
                    tabs(game)
                elif case in ("other-card", "other-run"):
                    other_page(game, case)
                else:
                    handoff(game, case)


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
        sys.stderr.reconfigure(encoding="utf-8")
    try:
        main()
    except Exception as error:
        # 避免浏览器异常带出账号表单和页面快照。
        frames = [f for f in traceback.extract_tb(error.__traceback__) if f.filename == __file__]
        line = frames[-1].lineno if frames else "?"
        raise SystemExit(f"跨关结算检查失败，reward_next_run.py 第 {line} 行，{type(error).__name__}") from None
