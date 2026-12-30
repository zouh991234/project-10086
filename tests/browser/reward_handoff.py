"""先构建 Web 和账号服务，再运行 python -B tests/browser/reward_handoff.py [--dist dist]。"""

import argparse
import os
import secrets
import sys
import traceback
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

from account_switch import CLOSE, START
from accounts import AccountGame, local_site
from camp_accounts import client, open_game
from camp_race import KEY
from payout_recovery import HOME, PAYOUT
from play import DIST, ROOT
from startup import bundle

BALANCE = "#panel [data-act=noble-frames]"


def unpaid_checkpoint(game: AccountGame) -> bytes:
    # 只取断点摘要。星级和实战奖章已写入游客档，小队尚未收到首胜和亲守奖励。
    return bytes(game.page.evaluate("""async () => {
        const read = suffix => localStorage.getItem('project10086.' + suffix)
        const raw = read('run'), run = JSON.parse(raw)
        if (run?.levelId !== 'meadow' || !(run.tick > 0) || run.guardian !== 'guo' || run.speed !== 2 ||
            JSON.parse(read('profile'))?.stars.meadow !== 2 ||
            JSON.parse(read('medals'))?.medals['pod-pair']?.value !== 2 || read('camp') !== null) throw Error()
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))))
    }"""))


def empty_account(game: AccountGame, name: str) -> None:
    game.status(name, 0, 0)
    expect(game.find(BALANCE)).to_contain_text("星露 0")
    assert game.page.evaluate("""() => {
        const id = localStorage.getItem('project10086.current')
        return !!id && ['camp', 'run', 'watch'].every(
            key => localStorage.getItem('project10086.player.' + id + '.' + key) === null)
    }""")


def handoff(game: AccountGame) -> None:
    page = game.page
    expect(game.find(START)).to_have_text("开始守护")
    assert page.evaluate("isSecureContext && !!navigator.locks && localStorage.length === 0")
    name, password = "qa_" + secrets.token_hex(6), secrets.token_urlsafe(24)
    uploads: list[bool] = []
    page.on("request", lambda request: uploads.append(True) if request.method == "PUT" else None)

    game.click(START)
    game.ready()
    game.purchase(2, 90, 80, build="pod")
    game.click("#launch")
    game.click("[data-act=speed]")
    game.purchase(2, 125)
    game.purchase(3, 135, 110, 165, build="nut")
    game.purchase(1, 135, 110, 165, build="nut")
    game.purchase(4, 90, 80, 125, build="pod")

    # 只占用真实的小队写锁。胜利、存档、切换玩家都由游戏自身处理。
    page.evaluate("""key => {
        navigator.locks.request(key, () => new Promise(release => { window.releasePayout = release }))
    }""", KEY)
    page.wait_for_function("typeof window.releasePayout === 'function'", polling=25)
    try:
        game.win(2)
        page.wait_for_function("""async key => {
            const {pending} = await navigator.locks.query()
            return pending.filter(lock => lock.name === key && lock.mode === 'exclusive').length === 1
        }""", arg=KEY, polling=25)
        expect(game.find(PAYOUT)).to_have_count(0)
        original = unpaid_checkpoint(game)
        game.find(HOME).press("Enter")
        expect(game.find(START)).to_have_text("继续守护")
        game.account()
        earned = game.status("游客", 2)
        game.register(name, password)
        expect(game.find("#panel [data-act=adopt]")).to_be_visible()
        assert page.evaluate("!!localStorage.getItem('project10086.current')")
        assert unpaid_checkpoint(game) == original
    finally:
        # 同名独占锁排在游戏的写入之后，等旧回调执行完再检查断点。
        page.evaluate("""key => {
            navigator.locks.request(key, () => { window.payoutDrained = true })
            window.releasePayout()
            delete window.releasePayout
        }""", KEY)
        page.wait_for_function("window.payoutDrained === true", polling=25)
    assert unpaid_checkpoint(game) == original
    empty_account(game, name)
    print("游客两星已保存，星露排队时回营注册，放锁后原断点保留，新账号为空", flush=True)

    game.submit("logout", control="#panel [data-act=logout]")
    game.guest()
    game.status("游客", 2, earned)
    # 切回游客直接补发。原局仍能继续，重打同一天的胜局不能再领第二次。
    expect(game.find(BALANCE)).to_contain_text("星露 2")
    assert page.evaluate("""() => {
        const camp=JSON.parse(localStorage.getItem('project10086.camp'))
        return camp.dew === 2 && camp.revision === 1 && camp.wins.guo.join() === 'meadow' &&
            camp.lastWin === camp.lastDay && !Object.keys(localStorage).some(k=>k.startsWith('project10086.pendingRewards.'))
    }""")
    game.click(CLOSE)
    expect(game.find(START)).to_contain_text("继续第 10 波")
    assert bytes(page.evaluate("""async () => Array.from(new Uint8Array(await crypto.subtle.digest(
      'SHA-256',new TextEncoder().encode(localStorage.getItem('project10086.run')))))""")) == original
    game.click(START)
    expect(game.find("#location")).to_have_text("晴风草甸")
    expect(game.find("#speed")).to_have_text("2×")
    expect(game.find("#hero-skill")).to_have_attribute("data-hero", "guo")
    game.advance(until=".outcome")
    expect(game.find("#panel-title")).to_have_text("守护成功")
    expect(game.find(".outcome .earned")).to_have_count(2)
    page.wait_for_function("localStorage.getItem('project10086.run') === null", polling=25)
    expect(game.find(PAYOUT)).to_have_count(0)
    game.click(HOME)
    expect(game.find(START)).to_have_text("继续守护")
    page.reload(wait_until="networkidle")
    expect(game.find(START)).to_have_text("继续守护")
    assert page.evaluate("""() => {
        const read = suffix => localStorage.getItem('project10086.' + suffix)
        const camp = JSON.parse(read('camp'))
        return read('current') === null && read('run') === null && read('watch') === null &&
            camp?.revision === 1 && camp.dew === 2 && camp.wins.guo.length === 1 && camp.wins.guo[0] === 'meadow'
    }""")
    game.account()
    game.status("游客", 2, earned)
    expect(game.find(BALANCE)).to_contain_text("星露 2")
    game.login(name, password)
    empty_account(game, name)
    assert not uploads


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST, help="普通 Web 构建目录")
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
        print(f"Chromium {browser.version}，本机回环内存库，受控帧，Web {str(info['sha256'])[:16]}", flush=True)
        with client(browser, url, files) as context:
            handoff(open_game(context, url))
        print("换回游客补发首胜和亲守，续玩末波未重复发奖，重载后断点清除，重登账号仍为空且未上传进度")


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
        sys.stderr.reconfigure(encoding="utf-8")
    try:
        main()
    except Exception as error:
        # 浏览器异常可能附带表单值或页面快照。只报告脚本位置和异常类型。
        frames = [f for f in traceback.extract_tb(error.__traceback__) if f.filename == __file__]
        line = frames[-1].lineno if frames else "?"
        raise SystemExit(f"换号结算检查失败，reward_handoff.py 第 {line} 行，{type(error).__name__}") from None
