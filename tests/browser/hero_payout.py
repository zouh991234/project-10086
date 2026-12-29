"""实玩魔王郭双式胜局，在结算前一步模拟小队和星级存储容量不足。

先用 npx --no-install tsx tools/hero-balance.ts 生成输入。
python -B tests/browser/hero_payout.py --dist dist
"""

import argparse
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import Browser, Page, Route, expect, sync_playwright

import play
from campaign import FRAMES
from hero_skills import BALANCE, HEROES, START, HeroGame, king_battle

WON_AT = datetime(2026, 12, 30, 23, 59, tzinfo=timezone(timedelta(hours=8)))
WIN_DAY = (WON_AT.date() - datetime(1970, 1, 1).date()).days
RETRY = "#panel .save-warning [data-act=retry-save]"
PAYOUT = "#panel .squad-payout"

# 只拦截本页游客的指定键。战斗断点、奖章等仍然由游戏照常读写。
REFUSE = """
names => {
  const original = Storage.prototype.setItem;
  const blocked = new Set(names.map(name => 'project10086.' + name));
  const failed = [];
  Storage.prototype.setItem = function(key, value) {
    if (this === localStorage && blocked.has(key)) {
      failed.push(key.slice('project10086.'.length));
      throw new DOMException('回归测试容量不足', 'QuotaExceededError');
    }
    return original.call(this, key, value);
  };
  window.payoutTest = {
    failed,
    allowProfile: () => blocked.delete('project10086.profile'),
    restore: () => { Storage.prototype.setItem = original; }
  };
}
"""


class PayoutGame(HeroGame):
    def __init__(self, page: Page, failed: tuple[str, ...]) -> None:
        super().__init__(page, touch=False)
        self.failed = failed

    def stars(self) -> int:
        profile = self.stored("profile") or {}
        return profile.get("stars", {}).get("meadow", 0)

    def until(self, tick: int, *, result: bool = False) -> None:
        if not result:
            return super().until(tick)
        # king_battle 已通过真实按钮打到末步前，施放过两式，本局尚未结算。
        checkpoint = self.stored("run")
        start = self.stored("camp")
        assert checkpoint and checkpoint["version"] == 2 and checkpoint["tick"] < tick
        assert start and start["lastWin"] is None and not start["wins"]["king"]
        assert self.stars() == 0
        self.page.evaluate(REFUSE, self.failed)
        try:
            super().until(tick, result=True)
            expect(self.find("#panel-title")).to_have_text("守护成功")
            expect(self.find(".criterion.pass")).to_have_count(3)
            # 小队写入排在浏览器锁后。战报先出现，等到奖励或可重试的警告出现再读存档。
            expect(self.find(f"{RETRY}, {PAYOUT}").first).to_be_visible()
            if "camp" not in self.failed:
                expect(self.find(PAYOUT)).to_contain_text("首次亲守 +1")
            blocked = self.page.evaluate("payoutTest.failed")
            kept = self.stored("run") == checkpoint
            camp = self.stored("camp")
            assert camp
            print(f"第 {tick} 步拦截 {blocked}，已存 {self.stars()} 星，"
                  f"星露增加 {camp['dew'] - start['dew']}，断点保留 {kept}，"
                  f"有重试按钮 {self.find(RETRY).is_visible()}")
            assert set(blocked) == set(self.failed), (blocked, self.failed)
            assert kept, "胜局尚未全部保存，原战斗断点已被清除"
            assert self.stars() == (0 if "profile" in self.failed else 3), "首次结算的星级与写入结果不符"
            if "camp" in self.failed:
                assert camp == start, "小队写入被拒时不应显示已保存的星露"
            else:
                assert camp["dew"] == start["dew"] + 2 and camp["lastWin"] == WIN_DAY, "星露未按胜利日发放"

            retry = self.find(RETRY)
            expect(retry).to_be_enabled()
            expect(retry).to_have_text("重试保存")
            self.page.clock.set_fixed_time(WON_AT + timedelta(minutes=2))
            if len(self.failed) == 2:
                # 恢复星级保存后，小队仍然写不进去，必须继续保留断点和重试入口。
                self.page.evaluate("payoutTest.allowProfile()")
                self.click(RETRY)
                self.page.wait_for_function("""() =>
                  payoutTest.failed.filter(k => k === 'camp').length >= 2 ||
                  localStorage.getItem('project10086.run') === null""", polling=25)
                attempts = self.page.evaluate("payoutTest.failed.filter(k => k === 'camp').length")
                print(f"单独恢复 profile 后，已存 {self.stars()} 星，小队写入尝试 {attempts} 次，"
                      f"断点保留 {self.stored('run') == checkpoint}，有重试按钮 {retry.is_visible()}")
                assert self.stars() == 3, "星级补存失败"
                assert self.stored("camp") == start, "小队写入仍被拒，存档内容却已变化"
                assert attempts >= 2, "重试保存时没有再次尝试写入小队奖励"
                assert self.stored("run") == checkpoint, "仅恢复星级写入后丢失战斗断点"
                expect(retry).to_be_enabled()
        finally:
            self.page.evaluate("payoutTest.restore()")

        self.click(RETRY)
        expect(self.find("#panel .save-warning")).to_have_count(0)
        expect(self.find(PAYOUT)).to_have_count(1)
        expect(self.find(PAYOUT)).to_contain_text("今日首胜 +1")
        expect(self.find(PAYOUT)).to_contain_text("首次亲守 +1")
        assert self.stars() == 3 and self.stored("run") is None
        paid = self.stored("camp")
        assert paid and paid["hero"] == "king" and paid["wins"]["king"] == ["meadow"]
        assert paid["lastWin"] == WIN_DAY, "跨日重试错误占用了次日首胜"
        assert paid["dew"] == start["dew"] + 2, "首胜或首次亲守漏发、重复发放"
        if "camp" not in self.failed:
            assert paid == camp, "重试星级时小队奖励被再次写入"


def check(browser: Browser, url: str, plan: dict, failed: tuple[str, ...]) -> None:
    errors: list[str] = []

    def local_only(route: Route) -> None:
        if route.request.url.startswith(url):
            route.continue_()
        else:
            errors.append("发现非本地请求")
            route.abort()

    with browser.new_context(viewport={"width": 1366, "height": 768}, service_workers="block") as context:
        context.route("**/*", local_only)
        page = context.new_page()
        page.set_default_timeout(7500)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.clock.set_fixed_time(WON_AT)
        page.add_init_script(FRAMES)
        page.goto(url, wait_until="networkidle")
        game = PayoutGame(page, failed)
        game.click("[data-act=festival]")
        game.click("[data-act=first-gift]")
        game.click("[data-act=charge-confirm]")
        game.click("[data-act=king-equip]")
        game.click("#panel [data-act=close]")
        game.click(START)
        king_battle(game, plan, capture=False)
        paid = game.stored("camp")
        page.reload(wait_until="networkidle")
        expect(game.find(HEROES)).to_have_attribute("data-hero", "king")
        assert game.stars() == 3 and game.stored("camp") == paid and game.stored("run") is None
        assert not errors, errors


def main() -> None:
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=play.DIST, help="只读 Web 构建目录")
    dist = parser.parse_args().dist.resolve()
    if not (dist / "index.html").is_file():
        raise FileNotFoundError(dist / "index.html")
    study = json.loads(BALANCE.read_text(encoding="utf-8"))
    plan = next(row for row in study["combo"] if row["seed"] == 10086)
    assert plan["levelId"] == "meadow" and plan["stars"] == 3 and plan["casts"] == 2
    failures = []
    with patch.object(play, "DIST", dist), play.serve_build() as url, sync_playwright() as pw:
        with pw.chromium.launch(headless=True) as browser:
            print(f"Chromium {browser.version}，独立游客档，UTC+8 23:59 通关，次日 00:01 重试")
            for keys in [("camp",), ("camp", "profile"), ("profile",)]:
                label = "+".join(keys)
                try:
                    check(browser, url, plan, keys)
                    print(label, "跨日补存三星及星露、断点清理和重载核对通过")
                except AssertionError as error:
                    failures.append(label)
                    print(label, "失败", error)
    if failures:
        print("未通过 " + "、".join(failures))
        raise SystemExit(1)


if __name__ == "__main__":
    main()
