"""在隔离的普通 Web 构建上验证贵族、模拟首充、月卡和名片框。用 python -B tests/browser/nobility.py [--dist dist] 运行。"""

import argparse
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

from play import DIST, Meadow
from playwright.sync_api import Browser, BrowserContext, Route, expect, sync_playwright

ORIGIN = "http://nobility.test"
DOOR = ".squad-doors [data-act=nobles]"
CLOSE = "#panel [data-act=close]"
CONFIRM = "#panel [data-act=charge-confirm]"
CLAIM = "#panel [data-act=card-claim]"
FRAMES = "#panel [data-act=noble-frames]"
CROWN = "#panel [data-act=frame-pick][data-frame=crown]"
DAWN = "#panel [data-act=frame-pick][data-frame=dawn]"
START = datetime(2026, 12, 29, 15, 59, tzinfo=timezone.utc)


class Camp(Meadow):
    def saved(self, **expected) -> dict:
        # 锁内复读后才提交结果。未结束的跨页写入不能当成消费失败。
        if expected:
            expect(self.find("#panel")).not_to_have_attribute("aria-busy", "true")
        # 只读当前游客档。领取、兑换和换装都必须经过可见按钮。
        data = self.page.evaluate("JSON.parse(localStorage.getItem('project10086.camp'))") or {}
        for field, value in expected.items():
            assert data.get(field) == value, (field, data.get(field), value)
        return data

    def home(self, level: int) -> None:
        expect(self.find("#panel")).not_to_have_attribute("aria-busy", "true")
        if self.find("#panel").is_visible():
            self.click(CLOSE)
        expect(self.find("#panel")).to_be_hidden()
        expect(self.find(DOOR)).to_have_attribute("aria-label", f"贵族 V{level}")

    def panel(self, section: str = "") -> None:
        self.click(DOOR)
        if section:
            self.click(section)

    def prepare_charge(self, first: bool) -> None:
        before = self.saved()
        self.panel()
        offers = self.find("#panel [data-act=noble-pay]").evaluate_all("items => items.map(b => b.dataset.amount)")
        assert offers == (["6"] if first else ["6", "30", "68", "128"]), offers
        self.click('#panel [data-act=noble-pay][data-amount="6"]')
        if first:
            expect(self.find("#panel-title")).to_contain_text("魔王郭")
            self.click("#panel [data-act=first-gift]")
        expect(self.find(CONFIRM)).to_have_attribute("data-amount", "6")
        expect(self.find("#panel .gift-cost")).to_contain_text("¥0.00")
        expect(self.find(CONFIRM)).to_have_text("免费领取")
        assert self.saved() == before, "尚未确认就改变了小队档案"

    def redeem(self, points: int, dew: int) -> None:
        before = self.saved()
        self.panel("#panel [data-act=noble-code]")
        self.find("#noble-code").fill("YADENG-V1")
        self.click("#panel [data-act=code-apply]")
        expect(self.find("#panel [role=status]")).to_contain_text("兑换码无效")
        assert self.saved() == before
        self.find("#noble-code").fill("YADENG-V10")
        self.click("#panel [data-act=code-apply]")
        after = self.saved(redeemed=True, points=points, firstGift=bool(points), hero="guo", dew=dew)
        assert after["revision"] == before.get("revision", 0) + 1
        expect(self.find("#panel-title")).to_contain_text("贵族 V10")
        self.click("#panel [data-act=noble-code]")
        expect(self.find("#noble-code")).to_be_disabled()
        expect(self.find("#panel [data-act=code-apply]")).to_be_disabled()
        assert self.saved() == after
        self.home(10)

    def reload(self, level: int, snapshot: dict) -> None:
        self.page.reload()
        self.home(level)
        assert self.saved() == snapshot, "重载后小队记录变化"


def enter(context: BrowserContext, touch: bool = False) -> Camp:
    page = context.new_page()
    if touch:
        page.clock.set_fixed_time(START)
    page.goto(ORIGIN + "/")
    game = Camp(page, touch)
    expect(game.find(DOOR)).to_be_visible()
    game.home(0)
    return game


def desktop(context: BrowserContext) -> None:
    old = enter(context)
    initial = old.saved()
    old.prepare_charge(first=True)
    old.click("#panel [data-act=charge-cancel]")
    expect(old.find(CONFIRM)).to_be_hidden()
    old.home(0)
    assert old.saved() == initial, "取消首充后写入了首礼"

    # 两页都先打开同一份确认。第二页完成后，再回第一页实点旧按钮。
    old.prepare_charge(first=True)
    game = enter(context)
    game.prepare_charge(first=True)
    game.click(CONFIRM)
    expect(game.find("#panel [data-act=king-equip]")).to_be_visible()
    first = game.saved(firstGift=True, hero="guo", points=6, dew=1, redeemed=False)
    game.home(1)
    old.page.bring_to_front()
    old.click(CONFIRM)
    expect(old.find("#panel [role=status]")).to_contain_text("重新确认")
    assert old.saved() == first, "旧确认重复发放首礼或累计模拟金额"
    old.page.close()
    game.page.bring_to_front()
    game.reload(1, first)

    # 后续模拟不再绕到首充海报。余额不足时，晨曦框不可兑换。
    game.prepare_charge(first=False)
    game.click(CONFIRM)
    game.home(1)
    second = game.saved(firstGift=True, hero="guo", points=12, dew=1)
    assert second["revision"] == first["revision"] + 1
    game.panel(FRAMES)
    expect(game.find(CROWN)).to_be_disabled()
    expect(game.find(DAWN)).to_be_disabled()
    game.home(1)
    assert game.saved() == second

    game.redeem(points=12, dew=10)
    game.panel(FRAMES)
    game.click(CROWN)
    crown = game.saved(frame="crown", dew=10)
    game.home(10)
    expect(game.find(".player-card")).to_have_attribute("data-frame", "crown")
    game.reload(10, crown)
    expect(game.find(".player-card")).to_have_attribute("data-frame", "crown")

    game.panel(FRAMES)
    game.click(DAWN)
    expect(game.find("#panel [data-act=frame-confirm]")).to_be_visible()
    assert game.saved() == crown, "换框尚未确认就提前扣除星露"
    game.click("#panel [data-act=frame-confirm]")
    game.home(10)
    game.saved(frame="dawn", dew=4, owned=["dawn"])
    for frame in (CROWN, DAWN):
        game.panel(FRAMES)
        game.click(frame)
        game.home(10)
    worn = game.saved(frame="dawn", dew=4, owned=["dawn"])
    game.reload(10, worn)
    expect(game.find(".player-card")).to_have_attribute("data-frame", "dawn")


def mobile(context: BrowserContext) -> None:
    game = enter(context, touch=True)
    card = "#panel [data-act=noble-card]"
    game.panel(card)
    game.click("#panel [data-act=card-open]")
    opened = game.saved(firstGift=False, points=0, dew=0)
    assert opened["card"]["claimed"] == 0
    game.click(CLAIM)
    first = game.saved(firstGift=False, points=0, dew=1)
    assert first["card"]["claimed"] == 1
    expect(game.find(CLAIM)).to_have_count(0)
    expect(game.find(".moon-card button")).to_be_disabled()
    game.home(0)
    game.reload(0, first)

    # 浏览器时间从 UTC+8 的 23:59 跨过零点，再跳到过期后，不改本机时钟或档案。
    for elapsed, total in ((timedelta(minutes=1), 2), (timedelta(days=31), 30)):
        game.page.clock.set_fixed_time(START + elapsed)
        game.panel(card)
        expect(game.find(CLAIM)).to_have_text(f"领取 {total - game.saved()['dew']} 星露")
        game.click(CLAIM)
        saved = game.saved(firstGift=False, points=0, dew=total)
        assert saved["card"]["claimed"] == total
        expect(game.find(CLAIM)).to_have_count(0)
        game.home(0)
        game.reload(0, saved)

    # 兑换直升不发首礼，已到 V10 仍有独立的首次模拟入口。
    game.redeem(points=0, dew=40)
    redeemed = game.saved()
    game.prepare_charge(first=True)
    game.click(CLOSE)
    game.home(10)
    assert game.saved() == redeemed
    game.prepare_charge(first=True)
    game.click(CONFIRM)
    expect(game.find("#panel [data-act=king-equip]")).to_be_visible()
    earned = game.saved(firstGift=True, redeemed=True, hero="guo", points=6, dew=40)
    assert earned["card"]["claimed"] == 30
    game.home(10)
    game.reload(10, earned)
    game.panel()
    expect(game.find("#panel [data-act=noble-pay]")).to_have_count(0)
    game.home(10)


def restricted(context: BrowserContext) -> None:
    # 只在本地测试站禁用写入协调接口。公告不能以已读标记可写作为展示前提。
    context.add_init_script("""
      Object.defineProperty(navigator, 'locks', {value: undefined})
      Object.defineProperty(window, 'indexedDB', {
        get() { throw new DOMException('不可用', 'SecurityError') }
      })
    """)
    game = enter(context)
    game.click(".home [data-act=bulletin]")
    expect(game.find("#panel .letter")).to_contain_text("星冠降临")
    expect(game.find(".read-only-letter")).to_have_text("本次已读状态未保存")
    game.click("#panel [data-act=festival]")
    game.click("#panel [data-act=first-gift]")
    game.click(CONFIRM)
    expect(game.find("#panel [role=status]")).to_contain_text("暂时无法保存")
    expect(game.find("#panel [data-act=king-equip]")).to_have_count(0)
    assert not game.saved()
    game.home(0)
    expect(game.find(".bulletin-button .unread")).to_be_visible()


def run(browser: Browser, dist: Path, touch: bool, *, limited: bool = False) -> None:
    blocked: list[str] = []
    errors: list[str] = []

    def serve(route: Route) -> None:
        # 不开放端口，不转发到账号、支付或其他服务。
        req = route.request
        path = (dist / (urlsplit(req.url).path.lstrip("/") or "index.html")).resolve()
        if (req.method == "GET" and req.url.startswith(ORIGIN + "/")
                and path.is_relative_to(dist) and path.is_file()):
            route.fulfill(path=path)
        else:
            blocked.append(f"{req.method} {req.resource_type}")
            route.abort()

    width, height = (390, 844) if touch else (1366, 768)
    with browser.new_context(
        viewport={"width": width, "height": height}, has_touch=touch, is_mobile=touch,
        device_scale_factor=2 if touch else 1, reduced_motion="reduce", service_workers="block",
    ) as context:
        context.route("**/*", serve)
        context.on("weberror", lambda error: errors.append(str(error.error)))
        context.set_default_timeout(6000)
        if limited:
            restricted(context)
        elif touch:
            mobile(context)
        else:
            desktop(context)
        assert not errors, errors
        assert not blocked, ("非静态或缺失资源请求", blocked)


def main() -> None:
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST, help="指定普通 Web 构建目录")
    dist = parser.parse_args().dist.resolve()
    if not (dist / "index.html").is_file():
        raise FileNotFoundError(dist / "index.html")
    with sync_playwright() as driver, driver.chromium.launch(headless=True) as browser:
        print(f"Chromium {browser.version} 无头模式，构建 {dist.name}，隔离游客档")
        run(browser, dist, touch=False, limited=True)
        print('存储受限仍可读公告，写入失败时不发奖、不清已读红点')
        run(browser, dist, touch=False)
        print("桌面鼠标 · 取消、双页过时确认、追加模拟、兑换、换框及重载通过")
        run(browser, dist, touch=True)
        print("手机模拟触控 · 免费月卡、跨日与到期补领、先兑换再领首礼及重载通过")


if __name__ == "__main__":
    main()
