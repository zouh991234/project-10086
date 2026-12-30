"""草甸尾波重试的输入、存储与跨页保护。python -B tests/browser/meadow_edges.py [--dist dist]"""

import argparse
import sys
import traceback
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import BrowserContext, expect, sync_playwright

import medals
from campaign import FRAMES
from hero_payout import REFUSE
from meadow_retry import BREAK, FIRST_LEAK, GOAL, LOSS_BREAK, LOSS_END, RETRY, MeadowRetry, trials
from play import DIST
from tracking import START, WATCH, open_goal

NOW = datetime(2026, 12, 30, 4, tzinfo=timezone.utc)
SNAPSHOT = "['run', 'watch'].map(key => localStorage.getItem('project10086.' + key))"


def camp(context: BrowserContext, touch=False, *, timed=False) -> MeadowRetry:
    page = context.new_page()
    if timed:
        # 暂停浏览器定时器，再单独接管战斗帧。机器负载不会改变按下时按钮的禁用状态。
        page.clock.install(time=NOW)
        page.clock.pause_at(NOW + timedelta(hours=1))
    else:
        page.clock.set_fixed_time(NOW)
    page.goto(medals.ORIGIN + "/", wait_until="networkidle")
    page.evaluate(FRAMES)
    return MeadowRetry(page, touch)


def held_cycle(game: MeadowRetry, miss: dict) -> None:
    page = game.page
    game.opening(miss["record"][:-1])
    game.until(BREAK + 149)
    expect(game.find("#launch")).to_have_text("开波 1s")
    x, y = game.spark.center("#launch")
    # 第九波已有可集火目标。必须实际收到禁用时按下、启用时松开及浏览器合成的点击。
    game.until(BREAK + 158)
    expect(game.find("#wave")).to_have_text("第 9 / 10 波")
    before = page.evaluate(SNAPSHOT)
    page.evaluate("""() => {
        window.cycleEvents = []
        for (const type of ['pointerdown', 'pointerup', 'click']) {
            addEventListener(type, event => {
                const button = event.target.closest('#cycle')
                if (button) cycleEvents.push([type, button.disabled])
            }, true)
        }
    }""")
    cdp = page.context.new_cdp_session(page) if game.touch else None
    try:
        if cdp:
            cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        else:
            page.mouse.move(x, y)
            page.mouse.down()
        page.clock.run_for(319)
        assert game.find("#cycle").is_disabled(), "保护时间不足 320 毫秒"
        page.clock.run_for(1)
        assert game.find("#cycle").is_enabled(), "320 毫秒后仍不能主动切换目标"
        if cdp:
            cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        else:
            page.mouse.up()
    finally:
        if cdp:
            cdp.detach()
    events = page.evaluate("cycleEvents")
    assert events == [["pointerdown", True], ["pointerup", False], ["click", False]], events
    assert page.evaluate(SNAPSHOT) == before, f"跨过开波保护误发指令 {game.stored('run')['record'][-1]}"
    expect(game.find("#target-card")).to_be_hidden()
    # 同一位置再点一次应正常集火，排除因没有可选目标而误判通过。
    (page.touchscreen.tap if game.touch else page.mouse.click)(x, y)
    expect(game.find("#target-card")).to_be_visible()
    last = game.stored("run")["record"][-1]
    assert last["tick"] == BREAK + 158 and last["command"]["op"] == "focus", last


def loss_record(miss: dict) -> list[dict]:
    # 与 meadow_retry.replay_loss 一致，第四座塔改到 2 号木台，不再升级。
    fourth = miss["record"][8]
    return [*miss["record"][:8], {**fourth, "command": {**fourth["command"], "site": 1}}]


def first_leak(game: MeadowRetry, record: list[dict]) -> None:
    game.opening(record)
    game.until(FIRST_LEAK)
    expect(game.find(WATCH)).to_have_attribute("data-state", "missed")
    game.click("#retry-goal")
    expect(game.find("#panel-title")).to_have_text("重试挑战")
    expect(game.find(RETRY)).to_be_enabled()


def restored_storage(game: MeadowRetry, miss: dict) -> None:
    page = game.page
    record = loss_record(miss)
    page.evaluate(REFUSE, ["run"])
    try:
        first_leak(game, record)
        assert page.evaluate("payoutTest.failed.length") > 0
        assert page.evaluate(SNAPSHOT) == [None, None]
        expect(game.find(".save-warning")).to_contain_text("无法保存战斗进度")
    finally:
        page.evaluate("payoutTest.restore()")
    # 不关闭弹窗，也不经过额外的自动存档。
    game.click(RETRY)
    assert page.evaluate(SNAPSHOT)[0], "恢复写入后首次重打仍未保存前八波"
    game.check_break(LOSS_BREAK, record, cleared=3, gold=644)
    assert GOAL in page.evaluate(SNAPSHOT)[1]


def replaced_checkpoint(game: MeadowRetry, miss: dict) -> None:
    first_leak(game, loss_record(miss))
    other = camp(game.page.context)
    expect(other.find(START)).to_contain_text("继续第 9 波")
    open_goal(other)
    other.click("#panel [data-act=fresh]")
    other.command({"op": "launch"})
    other.command({"op": "pause"})
    current = other.page.evaluate(SNAPSHOT)
    assert other.stored("run")["tick"] == 0 and GOAL in current[1]
    assert game.page.evaluate(SNAPSHOT) == current
    game.click(RETRY)
    expect(game.find("#panel-title")).to_have_text("重试挑战")
    expect(game.find(".save-warning")).to_contain_text("其他页面已更新战斗进度")
    assert other.page.evaluate(SNAPSHOT) == current, "旧弹窗改写了另一页同关新局或奖章追踪"


def pending_payout(game: MeadowRetry, miss: dict) -> None:
    page = game.page
    game.opening(miss["record"])
    # 只占用合成游客的小队写锁。让前局星露排队，星级和新局断点照常保存。
    page.evaluate("""() => new Promise(ready => {
        navigator.locks.request('project10086.camp', () => new Promise(release => {
            window.releasePayout = release
            ready()
        }))
    })""")
    try:
        game.until(miss["tick"], result=True)
        expect(game.find(".outcome.won .earned")).to_have_count(2)
        expect(game.find(RETRY)).to_be_disabled()
        game.click("#panel [data-act=retry]")
        expect(game.find("#launch")).to_be_visible()
        page.evaluate("renderStart()")
        # 受控帧在同一页连续计数。下一局从本次胜利的时刻开始。
        record = loss_record(miss)
        for entry in record:
            game.until(miss["tick"] + entry["tick"])
            game.command(entry["command"])
        game.until(miss["tick"] + LOSS_END, result=True)
        expect(game.find(".outcome.lost")).to_be_visible()
        assert page.evaluate("localStorage.getItem('project10086.camp') === null")
        assert game.find(RETRY).is_enabled(), "前局星露仍在排队，下一局失败战报无法重打"
        game.click(RETRY)
        game.check_break(LOSS_BREAK, record, cleared=3, gold=644)
        current = page.evaluate(SNAPSHOT)
    finally:
        page.evaluate("releasePayout()")
    page.wait_for_function("localStorage.getItem('project10086.camp') !== null", polling=25)
    paid = game.stored("camp")
    assert paid["dew"] == 2 and paid["wins"][paid["hero"]] == ["meadow"]
    assert game.stored("profile")["stars"]["meadow"] == 2
    assert page.evaluate(SNAPSHOT) == current, "前局奖励到账后清除了新断点或追踪"


def run(dist: Path) -> None:
    miss, _ = trials()
    cases = [
        ("鼠标按住跨过开波保护", held_cycle, False),
        ("模拟触控按住跨过开波保护", held_cycle, True),
        ("恢复写入后在原弹窗重打", restored_storage, False),
        ("另一页同关换局后拒绝覆盖", replaced_checkpoint, False),
        ("前局星露延迟不阻塞新局重打", pending_payout, False),
    ]
    failed = []
    # 本地回环只用作 Web Locks 的安全来源。所有请求由现有构建目录直接响应或拦截。
    with (
        patch.object(medals, "DIST", dist),
        patch.object(medals, "ORIGIN", "http://127.0.0.1"),
        sync_playwright() as driver,
        driver.chromium.launch(headless=True, args=["--mute-audio"]) as browser,
    ):
        print(f"Chromium {browser.version}，{dist.name}，每例使用独立空白游客")
        for name, case, touch in cases:
            width, height = (390, 844) if touch else (1366, 768)
            with browser.new_context(
                viewport={"width": width, "height": height}, service_workers="block",
                has_touch=touch, is_mobile=touch, device_scale_factor=2 if touch else 1,
            ) as ctx:
                ctx.route("**/*", medals.serve)
                ctx.set_default_timeout(10000)
                errors: list[str] = []
                ctx.on("page", lambda page: page.on("pageerror", lambda error: errors.append(str(error))))
                try:
                    case(camp(ctx, touch, timed=case is held_cycle), miss)
                    assert not errors, errors
                    print("通过", name)
                except Exception:
                    failed.append(name)
                    print("失败", name, *errors)
                    traceback.print_exc()
    if failed:
        raise SystemExit("未通过 " + "、".join(failed))


if __name__ == "__main__":
    if sys.platform == "win32":
        for stream in (sys.stdout, sys.stderr):
            if not stream.isatty():
                stream.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST, help="普通 Web 构建目录")
    build = parser.parse_args().dist.resolve()
    if not (build / "index.html").is_file():
        raise FileNotFoundError(build / "index.html")
    run(build)
