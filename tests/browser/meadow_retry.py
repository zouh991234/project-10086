"""实玩一萤守草甸的投入上限和末两波重试。python -B tests/browser/meadow_retry.py [--dist dist]"""

import argparse
import json
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import Browser, expect, sync_playwright

import medals
from campaign import FRAMES
from first_run import check_controls
from hero_payout import REFUSE
from medals import ORIGIN, Collector
from play import DIST, ROOT
from tracking import CHOICE, START, WATCH, open_goal

OUT = ROOT / "test-results" / "meadow-retry"
RETRY = "#panel [data-act=retry-wave]"
UPGRADE = "#shop [data-act=upgrade]"
CARDS = "#build-picker .build-card"
GOAL = "prism-meadow"
BREAK = 4549
# 第四座塔移到 2 号木台的失败路线。第八波结束后回到这里重打，首漏到失守相隔 27 步。
LOSS_BREAK = 4547
FIRST_LEAK = 5420
LOSS_END = 5447
REST = {"tick": 0, "command": {"op": "guard", "resting": True}}


def trials() -> tuple[dict, dict]:
    source = """
        import {prismTrials} from './tools/achievement-trials.ts';
        const {miss, pass} = prismTrials(10086)[0];
        console.log(JSON.stringify([miss, pass].map(({level, seed, tick, record, stars}) =>
            ({levelId: level.id, seed, tick, record, stars}))));
    """
    miss, win = json.loads(subprocess.check_output(
        ["node", "--import", "tsx", "--input-type=module", "-e", source],
        cwd=ROOT, env={**os.environ, "TSX_DISABLE_CACHE": "1"},
    ))
    assert [miss["stars"], win["stars"]] == [2, 3]
    for result in (miss, win):
        assert result["levelId"] == "meadow" and result["seed"] == 10086
        assert result["record"][:-1] == win["record"][:12]
        assert result["record"][-1]["command"] == {"op": "light", "site": 2}
    assert miss["record"][-1]["tick"] + 60 == win["record"][-1]["tick"]
    return miss, win


class MeadowRetry(Collector):
    def shot(self, label: str) -> None:
        device = "390x844-touch" if self.touch else "1366x768-mouse"
        self.page.screenshot(path=OUT / f"{device}-{label}.png", animations="disabled", timeout=20000)

    def stored(self, key: str) -> dict:
        data = self.page.evaluate("k => JSON.parse(localStorage.getItem('project10086.' + k))", key)
        assert isinstance(data, dict), f"缺少游客档 {key}"
        return data

    def until(self, tick: int, *, origin: int = 0, result: bool = False) -> None:
        # 重载后首帧重新计时。相对帧数和存档中的绝对步号分别校验。
        frame = tick - origin
        reached = self.page.evaluate("n => playUntil([n, 0, 0, 0])", frame)
        assert reached == [frame, "result" if result else ""], (tick, origin, reached)

    def opening(self, record: list[dict]) -> None:
        open_goal(self)
        expect(self.find(WATCH)).to_contain_text("一萤守草甸")
        self.page.evaluate("renderStart()")
        for entry in record:
            self.until(entry["tick"])
            self.command(entry["command"])
            expect(self.find(WATCH)).to_have_attribute("data-state", "tracking")

    def retry_button(self) -> None:
        expect(self.find(RETRY)).to_be_enabled()
        expect(self.find(RETRY)).to_contain_text("重打第 9 波")
        expect(self.find(RETRY)).to_contain_text("保留前 8 波")
        self.reachable(RETRY)
        check_controls(self.page, "#panel .menu-row button")

    def check_break(self, tick: int, record: list[dict], *, cleared: int, gold: int) -> None:
        find = self.find
        expect(find("#panel")).to_be_hidden()
        expect(find("#wave")).to_have_text("下波 9 / 10")
        expect(find("#launch")).to_have_text("开波 5s")
        expect(find("#speed")).to_have_text("1×")
        expect(find("#life")).to_have_text("10")
        expect(find("#charge")).to_have_text(str(cleared))
        expect(find("#crystal-count")).to_have_text(f"{cleared}/4")
        expect(find("#cash")).to_have_text(str(gold))
        expect(find(WATCH)).to_have_attribute("data-state", "tracking")
        expect(find("#retry-goal")).to_be_hidden()
        expect(find("#targets [data-can-light]")).to_have_count(4)
        run = self.stored("run")
        assert run == {
            "version": 5, "guardian": "guo", "levelId": "meadow", "seed": 10086, "tick": tick,
            "speed": 1, "record": [REST, *record],
        }, run
        if tick == BREAK:
            expect(find(WATCH)).to_contain_text("投入 720/720 金 · 点灯 0/1")
            for site, tower in ((0, "豆荚连射 1"), (2, "爆栗炮 2"), (3, "豆荚连射 3"), (4, "豆荚连射 1")):
                expect(find(f'[data-site="{site}"]')).to_have_attribute("aria-label", f"{site + 1} 号{tower} 级")

    def locked_shop(self) -> None:
        find, press = self.find, self.page.keyboard.press
        expect(find(".rank-up")).to_have_count(0)
        self.site(0)
        expect(find(UPGRADE)).to_have_attribute("data-cost", "80")
        expect(find(UPGRADE)).to_be_disabled()
        expect(find("#tip")).to_contain_text("720 金")
        press("u")
        expect(find("#cash")).to_have_text("509")
        expect(find(".cash[data-capped] > .icon")).to_be_visible()
        expect(find(".tower-name")).to_contain_text("1 级")
        self.shot("upgrade-limit")
        self.click("[data-act=deselect]")
        # 木台未选时不能留下预选，打开木台后也不能用同一个数字键直接购买。
        press("1")
        self.site(5)
        expect(find("#build-picker")).to_be_visible()
        expect(find(CARDS)).to_have_count(3)
        expect(find(CARDS + '[aria-disabled="true"]')).to_have_count(3)
        self.shot("build-limit")
        press("1")
        expect(find("#cash")).to_have_text("509")
        expect(find('[data-site="5"]')).to_have_attribute("aria-label", "6 号空塔位")
        press("Escape")
        expect(find("#panel")).to_be_hidden()
        expect(find("#build-picker")).to_be_hidden()
        expect(find(WATCH)).to_have_attribute("data-state", "tracking")

    def replay_win(self, miss: dict, win: dict) -> None:
        find = self.find
        prefix = miss["record"][:-1]
        self.opening(prefix)
        self.until(BREAK)
        self.check_break(BREAK, prefix, cleared=4, gold=509)
        self.locked_shop()
        lamp = miss["record"][-1]
        self.until(lamp["tick"])
        self.command(lamp["command"])
        assert self.stored("run")["record"] == [REST, *miss["record"]]
        self.until(miss["tick"], result=True)
        expect(find(".outcome.won .earned")).to_have_count(2)
        expect(find(".medal-recap")).to_contain_text("第 10 波漏了暮冠兽")
        expect(find(".squad-payout")).to_contain_text("今日首胜 +1")
        expect(find(".squad-payout")).to_contain_text("首次亲守 +1")
        self.retry_button()
        paid = self.stored("camp")
        assert paid["dew"] == 2 and paid["wins"][paid["hero"]] == ["meadow"]
        assert self.stored("profile")["stars"]["meadow"] == 2
        assert self.page.evaluate("localStorage.getItem('project10086.run') === null")
        assert GOAL not in self.stored("medals")["proofs"]
        self.shot("two-stars")
        self.click(RETRY)
        self.check_break(BREAK, prefix, cleared=4, gold=509)
        self.shot("retry")
        self.page.reload(wait_until="networkidle")
        expect(find(START)).to_contain_text("继续第 9 波")
        self.click(START)
        # 刷新离页会在当前步保存暂停，续玩自动恢复。两条指令都不能改变点灯时机。
        paused = [*prefix, {"tick": BREAK, "command": {"op": "pause"}}]
        self.check_break(BREAK, paused, cleared=4, gold=509)
        self.page.evaluate("renderStart()")
        self.until(BREAK + 149, origin=BREAK)
        expect(find("#launch")).to_have_text("开波 1s")
        launch = self.spark.center("#launch")
        self.until(BREAK + 150, origin=BREAK)
        expect(find("#wave")).to_have_text("第 9 / 10 波")
        # 龟群已经进入射程。开波键刚换成切换目标时，迟落下的一指不该发出集火。
        self.until(BREAK + 158, origin=BREAK)
        tap = self.page.touchscreen.tap if self.touch else self.page.mouse.click
        tap(*launch)
        expect(find("#target-card")).to_be_hidden()
        expect(find("#cycle")).to_be_enabled()
        lamp = win["record"][-1]
        self.until(lamp["tick"], origin=BREAK)
        self.command(lamp["command"])
        expect(find(WATCH)).to_contain_text("点灯 1/1")
        self.click("#wings")
        expect(find("#announcements")).to_contain_text("1 次点灯已用完")
        expect(find("#charge")).to_have_text("3")
        expect(find("#lesson[data-tap]")).to_have_count(0)
        replay = [*paused, {"tick": BREAK, "command": {"op": "resume"}}, lamp]
        assert self.stored("run")["record"] == [REST, *replay]
        self.shot("light")
        self.until(win["tick"], origin=BREAK, result=True)
        expect(find(".outcome.won .earned")).to_have_count(3)
        expect(find(".medal-recap")).to_have_attribute("data-state", "achieved")
        expect(find(".prize-strip")).to_have_attribute("data-medal", GOAL)
        expect(find(RETRY)).to_have_count(0)
        self.page.wait_for_function("localStorage.getItem('project10086.run') === null", polling=25)
        expect(find(".squad-payout")).to_have_count(0)
        assert self.stored("profile")["stars"]["meadow"] == 3
        assert self.stored("camp") == paid, "尾波重打重复领取首胜或亲守奖励"
        proof = self.stored("medals")["proofs"][GOAL]
        assert proof == {
            "version": 5, "id": GOAL, "levelId": "meadow", "seed": 10086, "tick": win["tick"], "record": replay,
        }, proof
        self.shot("three-stars")
        self.page.reload(wait_until="networkidle")
        assert self.stored("medals")["proofs"][GOAL] == proof
        assert self.stored("camp") == paid
        print(f"第 {miss['tick']} 步两星，续玩第 {BREAK} 步，第 {lamp['tick']} 步点灯，"
              f"第 {win['tick']} 步三星，炫彩凭证仅多同一步暂停和恢复，星露仍为 2")

    def replay_loss(self, miss: dict) -> None:
        # 第四座塔改建在 2 号木台，不再升级。
        find = self.find
        fourth = miss["record"][8]
        prefix = [*miss["record"][:8], {**fourth, "command": {**fourth["command"], "site": 1}}]
        self.opening(prefix)
        self.until(FIRST_LEAK - 1)
        expect(find("#life")).to_have_text("10")
        self.until(FIRST_LEAK)
        expect(find("#life")).to_have_text("8")
        expect(find("#wave")).to_have_text("第 9 / 10 波")
        expect(find(WATCH)).to_have_attribute("data-state", "missed")
        self.click("#speed")
        self.click("#retry-goal")
        expect(find("#panel-title")).to_have_text("重试挑战")
        self.retry_button()
        self.shot("first-leak")
        old = self.stored("run")
        watch = self.page.evaluate("localStorage.getItem('project10086.watch')")
        assert old["tick"] == FIRST_LEAK and old["speed"] == 2
        assert watch and GOAL in watch
        self.page.evaluate(REFUSE, ["run"])
        try:
            self.click(RETRY)
            expect(find("#panel .save-warning")).to_contain_text("已保留上一局进度")
            assert self.page.evaluate("payoutTest.failed") == ["run"]
            assert self.stored("run") == old
            assert self.page.evaluate("localStorage.getItem('project10086.watch')") == watch
            self.shot("write-failed")
        finally:
            self.page.evaluate("payoutTest.restore()")
        self.click(RETRY)
        self.check_break(LOSS_BREAK, prefix, cleared=3, gold=644)
        self.page.reload(wait_until="networkidle")
        self.click(START)
        paused = [*prefix, {"tick": LOSS_BREAK, "command": {"op": "pause"}}]
        self.check_break(LOSS_BREAK, paused, cleared=3, gold=644)
        self.page.evaluate("renderStart()")
        self.until(LOSS_END - 1, origin=LOSS_BREAK)
        self.until(LOSS_END, origin=LOSS_BREAK, result=True)
        expect(find(".outcome.lost")).to_be_visible()
        expect(find(".medal-recap")).to_contain_text("第 9 波首次漏怪")
        self.retry_button()
        self.shot("lost")
        self.click(RETRY)
        self.check_break(LOSS_BREAK, prefix, cleared=3, gold=644)
        # 同一局补齐两次升级，带着足额余额取消追踪，验证快捷键恢复。
        for _ in range(2):
            self.command({"op": "upgrade", "site": 3})
        expect(find(WATCH)).to_contain_text("投入 720/720 金")
        expect(find(".rank-up")).to_have_count(0)
        self.click("[data-act=pause]")
        find(CHOICE).select_option(value="")
        self.click("#panel .middle")
        expect(find(WATCH)).to_be_hidden()
        expect(find(".cash[data-capped]")).to_have_count(0)
        expect(find('[data-site="0"] .rank-up')).to_be_visible()
        self.site(0)
        expect(find(UPGRADE)).to_be_enabled()
        self.page.keyboard.press("u")
        expect(find("#cash")).to_have_text("359")
        self.click("[data-act=deselect]")
        self.page.keyboard.press("1")
        self.site(5)
        expect(find("#cash")).to_have_text("269")
        expect(find('[data-site="5"]')).to_have_attribute("aria-label", "6 号豆荚连射 1 级")
        print("第九波局中重试、写入失败保留原档、重载后失守重试、取消追踪恢复升级和预选通过")


def run(browser: Browser, touch: bool, miss: dict, win: dict) -> None:
    width, height = (390, 844) if touch else (1366, 768)
    with browser.new_context(viewport={"width": width, "height": height}, has_touch=touch, is_mobile=touch,
                             device_scale_factor=2 if touch else 1, service_workers="block") as context:
        context.route("**/*", medals.serve)
        errors: list[str] = []
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(7500)
        page.clock.set_fixed_time(datetime(2026, 12, 30, 4, tzinfo=timezone.utc))
        page.add_init_script(FRAMES)
        page.goto(ORIGIN + "/", wait_until="networkidle")
        game = MeadowRetry(page, touch)
        try:
            print(f"{width}×{height}，{'模拟触控' if touch else '鼠标'}，独立游客档")
            game.replay_win(miss, win)
            game.replay_loss(miss)
            assert not errors, errors
        except Exception:
            game.shot("failure")
            if errors:
                print(errors, file=sys.stderr)
            raise


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST, help="普通 Web 构建目录")
    dist = parser.parse_args().dist.resolve()
    if not (dist / "index.html").is_file():
        raise FileNotFoundError(dist / "index.html")
    OUT.mkdir(parents=True, exist_ok=True)
    miss_run, win_run = trials()
    with patch.object(medals, "DIST", dist), sync_playwright() as driver:
        with driver.chromium.launch(headless=True, args=["--mute-audio"]) as chromium:
            print(f"Chromium {chromium.version}，{dist.name}，受控帧")
            for simulated in (False, True):
                run(chromium, simulated, miss_run, win_run)
