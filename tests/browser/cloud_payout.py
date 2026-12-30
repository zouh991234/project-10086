"""首关奖章暂时写不进本机，账号同步成功回包在下一局暂停或重试挑战时到达。

先构建 Web 和账号服务，再运行 python -B tests/browser/cloud_payout.py --dist dist。
"""

import argparse
import os
import secrets
import sys
import traceback
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from playwright.sync_api import Browser, Route, expect, sync_playwright

from accounts import AccountGame, local_site
from campaign import FRAMES
from camp_accounts import client, open_game
from cloud_play import CLOSE, GALLERY
from meadow_retry import FIRST_LEAK, GOAL, LOSS_BREAK, REST, RETRY as RETRY_WAVE, MeadowRetry, trials
from payout_recovery import HOME, PAYOUT, RETRY, START
from play import DIST, ROOT
from startup import bundle
from tracking import WATCH, open_goal

SANDBOX = ROOT / "test-results" / "cloud-payout"

# 只拦本次合成账号的奖章写入。首领登场后仍可能自动存档，留取胜利前最后一帧的断点。
REFUSE_MEDALS = """() => {
    const id = localStorage.getItem('project10086.current')
    if (!id) throw Error()
    const prefix = 'project10086.player.' + id + '.'
    const original = Storage.prototype.setItem
    const frame = window.renderCurrentFrame
    let refused = 0, checkpoint
    window.renderCurrentFrame = () => {
        checkpoint = localStorage.getItem(prefix + 'run')
        frame()
        if (document.querySelector('.outcome')) window.renderCurrentFrame = frame
    }
    Storage.prototype.setItem = function(key, value) {
        if (this === localStorage && key === prefix + 'medals') {
            refused++
            throw new DOMException('本机容量不足', 'QuotaExceededError')
        }
        return original.call(this, key, value)
    }
    window.payoutTest = {
        kept: () => refused > 0 && JSON.parse(checkpoint)?.levelId === 'meadow'
            && checkpoint === localStorage.getItem(prefix + 'run'),
        restore: () => { Storage.prototype.setItem = original },
        earned: () => JSON.parse(localStorage.getItem(prefix + 'medals'))?.medals['pod-pair']?.value === 2
    }
}"""


def snapshot(game: AccountGame) -> dict:
    # 编号和存档原文留在页面里。核对星露余额和小队修订号，避免重复发放。
    return game.page.evaluate("""() => {
        const id = localStorage.getItem('project10086.current')
        if (!id || localStorage.getItem('project10086.run')) throw Error()
        const read = key => JSON.parse(localStorage.getItem('project10086.player.' + id + '.' + key))
        const camp = read('camp'), run = read('run')
        if (camp.dew !== 2 || camp.wins.guo.length !== 1 || camp.wins.guo[0] !== 'meadow'
            || read('profile').stars.meadow !== 2) throw Error()
        return {
            revision: camp.revision,
            earned: read('medals')?.medals['pod-pair']?.value === 2,
            mill: run?.levelId === 'mill' && run.tick === 120 && run.speed === 2
                && run.version === 5 && run.guardian === 'guo'
        }
    }""")


def pause_next(game: AccountGame) -> None:
    # 受控帧压缩了末波的实际用时，避开战场最后一次松手后的连点保护。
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
    expect(game.find(RETRY)).to_be_visible()
    assert game.page.evaluate("payoutTest.kept() && !payoutTest.earned()")


class AccountRetry(MeadowRetry):
    def stored(self, key: str) -> dict:
        # 沿用草甸前八波的完整断点断言，只从当前合成账号读取战斗。
        assert key == "run"
        return self.page.evaluate("""goal => {
            const id = localStorage.getItem('project10086.current')
            const prefix = 'project10086.player.' + id + '.'
            if (!id || localStorage.getItem(prefix + 'watch')?.split(':')[1] !== goal) throw Error()
            return JSON.parse(localStorage.getItem(prefix + 'run'))
        }""", GOAL)

    def open_retry(self, prefix: list[dict]) -> None:
        self.page.wait_for_timeout(450)
        self.click(".outcome [data-act=home]")
        expect(self.find(GALLERY)).to_be_visible()
        # 上一局已离场。切换到逐步计时，按草甸漏怪用例的时机操作第二局。
        self.page.evaluate(FRAMES)
        open_goal(self)
        self.click(f'#panel [data-act=fresh][data-track="{GOAL}"]')
        expect(self.find(WATCH)).to_contain_text("一萤守草甸")
        self.page.evaluate("renderStart()")
        for entry in prefix:
            self.until(entry["tick"])
            self.command(entry["command"])
        self.until(FIRST_LEAK)
        expect(self.find("#wave")).to_have_text("第 9 / 10 波")
        expect(self.find(WATCH)).to_have_attribute("data-state", "missed")
        self.click("#speed")
        self.click("#retry-goal")
        expect(self.find("#panel-title")).to_have_text("重试挑战")
        expect(self.find(RETRY_WAVE)).to_contain_text("重打第 9 波")
        expect(self.find(RETRY_WAVE)).to_be_disabled()
        expect(self.find("#panel .save-warning")).to_contain_text("奖章未保存")
        assert self.page.evaluate("payoutTest.kept() && !payoutTest.earned()")


def check(browser: Browser, url: str, files: dict[str, bytes], prefix: list[dict] | None = None) -> None:
    endpoint = url + "api/v1/save"
    held: list[Route] = []

    def delay_upload(route: Route) -> None:
        if route.request.method != "PUT":
            return route.fallback()
        held.append(route)
        if len(held) > 1:
            route.abort()

    with client(browser, url, files) as context:
        game = open_game(context, url)
        page = game.page
        game.account()
        game.register("qa_" + secrets.token_hex(6), secrets.token_urlsafe(24))
        game.click(CLOSE)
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
        page.evaluate(REFUSE_MEDALS)
        page.route(endpoint, delay_upload)
        with page.expect_request(lambda r: r.url == endpoint and r.method == "PUT"):
            game.win(2)
        expect(game.find(PAYOUT)).to_contain_text("首次亲守 +1")
        expect(game.find(RETRY)).to_be_visible()
        assert len(held) == 1
        # 内存库先实际提交，浏览器尚未收到响应。只核对状态，不读取账号请求和会话头。
        reply = held[0].fetch(max_redirects=0)
        assert reply.status == 200 and page.evaluate("payoutTest.kept()")
        paid = snapshot(game)
        assert not paid["earned"]
        if prefix is not None:
            challenge = AccountRetry(page, touch=False)
            challenge.open_retry(prefix)
        else:
            pause_next(game)
        assert snapshot(game) == paid
        page.evaluate("payoutTest.restore()")
        with page.expect_response(lambda r: r.url == endpoint and r.request.method == "PUT") as upload:
            held[0].fulfill(response=reply)
        assert upload.value.status == 200
        page.wait_for_function("() => payoutTest.earned()", polling=25)
        updated = snapshot(game)
        assert updated["earned"] and updated["revision"] == paid["revision"]
        if prefix is not None:
            paused = challenge.stored("run")
            assert paused["version"] == 5 and paused["tick"] == FIRST_LEAK and paused["speed"] == 2
            assert paused["record"] == [REST, *prefix, {"tick": FIRST_LEAK, "command": {"op": "pause"}}]
            print("首局两星、奖章拒写，第二局第九波漏怪后重打禁用，回包已补存奖章和本局断点")
            expect(game.find("#panel-title")).to_have_text("重试挑战")
            expect(game.find(RETRY_WAVE)).to_be_enabled()
            expect(game.find("#panel .save-warning")).to_have_count(0)
            challenge.retry_button()
            challenge.click(RETRY_WAVE)
            challenge.check_break(LOSS_BREAK, prefix, cleared=3, gold=644)
            assert len(held) == 1 and snapshot(game) == updated
            print("原弹窗恢复重打，第八波结束时的阵容、资源、追踪和完整指令保留，星露仍为 2")
            return
        ready = game.find(HOME).inner_text().strip() == "保存回营"
        cleared = not game.find("#panel .save-warning").count()
        print(f"首关提交成功，双荚齐发已补存，暂停页显示保存回营 {ready}，第二关断点 {updated['mill']}")

        # 即使旧版按钮没有更新，也要实点回营并刷新，核实丢失的是实际进度还是仅有文案。
        game.click(HOME)
        expect(game.find(START)).to_be_visible()
        page.reload(wait_until="networkidle")
        expect(game.find(START)).to_be_visible()
        restored = snapshot(game)
        assert restored["earned"] and restored["revision"] == paid["revision"]
        game.click(GALLERY)
        expect(game.find('.medal-slot[data-medal="pod-pair"]')).to_have_attribute("data-earned", "true")
        game.click(CLOSE)
        game.click(START)
        expect(game.find("#world")).to_be_visible()
        resumed = game.find("#location").inner_text() == "风车麦丘"
        print(f"刷新后奖章保留，星露仍为 2，实际续玩风车麦丘 {resumed}")
        assert ready and cleared and updated["mill"] and restored == updated and resumed
        expect(game.find("#speed")).to_have_text("2×")
        expect(game.find("#hero-skill")).to_have_attribute("data-ready", "false")
        expect(game.find('[data-site="4"]')).to_have_attribute("aria-label", "5 号豆荚连射 1 级")
        assert len(held) == 1 and snapshot(game) == updated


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
    SANDBOX.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=SANDBOX) as scratch, patch.dict(
        os.environ, {"TEMP": scratch, "TMP": scratch, "TMPDIR": scratch}
    ), local_site() as url, sync_playwright() as driver, driver.chromium.launch(
        headless=True, args=["--mute-audio", "--disable-background-networking"]
    ) as browser:
        print(f"Chromium {browser.version}，本机回环内存库，Web {info['sha256'][:16]}")
        check(browser, url, files)
        print("暂停中收到同步结果，自动保存风车麦丘第 120 步并恢复塔、倍速和英雄出招通过")
        miss, _ = trials()
        # 同 meadow_retry.replay_loss，第四座塔改放二号木台，首漏发生在第九波。
        prefix = miss["record"][:9]
        prefix[-1]["command"]["site"] = 1
        check(browser, url, files, prefix)


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
        sys.stderr.reconfigure(encoding="utf-8")
    try:
        main()
    except Exception as error:
        # 浏览器异常可能带表单快照，只报告失败位置和异常类型。
        frames = [f for f in traceback.extract_tb(error.__traceback__) if f.filename == __file__]
        line = frames[-1].lineno if frames else "?"
        raise SystemExit(f"账号补存检查失败，cloud_payout.py 第 {line} 行，{type(error).__name__}") from None
