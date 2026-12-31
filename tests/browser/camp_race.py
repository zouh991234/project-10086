"""用同源双页验证小队并发写入。python -B tests/browser/camp_race.py [--dist dist]"""

import argparse
import sys
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch

import play
from nobility import CARD, CLOSE, CONFIRM, HEROES, Camp
from playwright.sync_api import Browser, Route, expect, sync_playwright

KEY = "project10086.camp"
FESTIVAL = ".home [data-act=festival]"
XU = "#panel [data-act=leader-pick][data-hero=xu]"
WEI = "#panel [data-act=leader-pick][data-hero=wei]"
KING = "#panel [data-act=leader-pick][data-hero=king]"
EQUIP = "#panel [data-act=leader-equip]"
CLAIM = "#panel [data-act=first-gift]"
STATUS = "#panel [role=status]"
EQUIPPED = "#panel .squad-note[data-equipped]"
SHOW = "#panel .coronated"


@contextmanager
def pair(browser: Browser, url: str) -> Iterator[tuple[Camp, Camp]]:
    errors: list[str] = []

    def local_only(route: Route) -> None:
        request = route.request
        if request.method == "GET" and request.url.startswith(url):
            route.continue_()
        else:
            errors.append("出现非本机构建请求")
            route.abort()

    with browser.new_context(
        viewport={"width": 1366, "height": 768}, service_workers="block", reduced_motion="reduce",
    ) as context:
        context.route("**/*", local_only)
        context.on("weberror", lambda error: errors.append(str(error.error)))
        context.on("response", lambda r: errors.append(f"HTTP {r.status}") if r.status >= 400 else None)
        context.set_default_timeout(7500)
        a, b = Camp(context.new_page(), False), Camp(context.new_page(), False)
        for game in (a, b):
            game.page.goto(url, wait_until="networkidle")
            expect(game.find(HEROES)).to_have_attribute("data-hero", "guo")
            assert game.page.evaluate("isSecureContext && !!navigator.locks"), "需要支持 Web Locks 的可信回环站"
            assert not game.saved(), "应从空游客档开始"
        yield a, b
        assert not errors, errors


def contend(first: Camp, left: str, second: Camp, right: str) -> None:
    # 只暂持浏览器的真实写锁。让两页各自点按钮，等两次写入同时排队后放行，无需抢同一毫秒。
    page = first.page
    page.evaluate("""key => new Promise(ready => {
        navigator.locks.request(key, () => new Promise(release => {
            window.releaseCampTest = release
            ready()
        }))
    })""", KEY)
    try:
        for count, (game, selector) in enumerate(((first, left), (second, right)), 1):
            game.click(selector)
            assert not game.saved(), "小队写入未等待另一页释放锁"
            page.wait_for_function("""async ([key, count]) => {
                const {pending} = await navigator.locks.query()
                return pending.filter(lock => lock.name === key && lock.mode === 'exclusive').length === count
            }""", arg=[KEY, count], polling=25)
            expect(game.find(SHOW)).to_have_count(0)
    finally:
        page.evaluate("() => { window.releaseCampTest(); delete window.releaseCampTest }")


def choose_xu(game: Camp) -> None:
    game.click(HEROES)
    game.click(XU)
    expect(game.find(EQUIP)).to_be_enabled()


def prepare_gift(game: Camp) -> None:
    game.click(FESTIVAL)
    game.click(CLAIM)
    expect(game.find(CONFIRM)).to_have_attribute("data-revision", "0")


def verify_pair(a: Camp, b: Camp, **expected: object) -> None:
    record = a.saved(**expected)
    assert b.saved() == record, "两页读取的小队档案不同"
    b.page.reload(wait_until="networkidle")
    expect(b.find(HEROES)).to_have_attribute("data-hero", record["hero"])
    assert b.saved() == record, "重载后小队记录变化"


def equip_and_card(browser: Browser, url: str) -> None:
    with pair(browser, url) as (a, b):
        choose_xu(a)
        b.panel(CARD)
        contend(a, EQUIP, b, "#panel [data-act=card-open]")
        expect(b.find(STATUS)).to_contain_text("已免费开通")
        expect(b.find("#panel [data-act=card-claim]")).to_have_text("领取 1 星露")
        expect(b.find(CARD + " .unread")).to_be_visible()
        # 等甲页也收到月卡变动，再检查换人反馈，避免只读到换人后的第一帧。
        a.check_growth(0, 0, available=1)
        expect(a.find(EQUIPPED)).to_have_text("徐教授将守在终点")
        assert b.saved()["card"]["claimed"] == 0
        verify_pair(a, b, revision=2, hero="xu", firstGift=False, points=0, dew=0)
    print("换人和开通月卡同时排队，两项均保留")


def competing_heroes(browser: Browser, url: str) -> None:
    with pair(browser, url) as (a, b):
        choose_xu(a)
        b.click(HEROES)
        b.click(WEI)
        contend(a, EQUIP, b, EQUIP)
        expect(b.find(EQUIPPED)).to_have_text("摸鱼伟将守在终点")
        expect(a.find(HEROES)).to_have_attribute("data-hero", "wei")
        expect(a.find(WEI)).to_have_attribute("aria-label", "摸鱼伟，出战中")
        expect(a.find(XU)).to_have_attribute("aria-pressed", "true")
        expect(a.find(XU)).to_have_attribute("aria-label", "徐教授")
        expect(a.find(EQUIP)).to_have_text("出战")
        expect(a.find(STATUS)).not_to_contain_text("徐教授将守在终点")
        expect(a.find(EQUIPPED)).to_have_count(0)
        verify_pair(a, b, revision=2, hero="wei", firstGift=False, points=0, dew=0)
    print("两页依次换人，原页仍查看徐教授，出战标记和操作以最后换入的摸鱼伟为准")


def equip_and_gift(browser: Browser, url: str, *, gift_first: bool) -> None:
    with pair(browser, url) as (a, b):
        choose_xu(a)
        prepare_gift(b)
        if gift_first:
            contend(b, CONFIRM, a, EQUIP)
        else:
            contend(a, EQUIP, b, CONFIRM)
            expect(b.find(STATUS)).to_contain_text("重新确认")
            expect(b.find(SHOW)).to_have_count(0)
            b.saved(revision=1, hero="xu", firstGift=False, points=0, dew=0)
            expect(a.find(EQUIPPED)).to_have_text("徐教授将守在终点")
            expect(a.find(KING)).to_have_attribute("aria-label", "魔王郭，未招募")
            b.click(CLAIM)
            expect(b.find(CONFIRM)).to_have_attribute("data-revision", "1")
            b.click(CONFIRM)
        expect(b.find(SHOW)).to_be_visible()
        expect(b.find(STATUS)).to_contain_text("首礼已领")
        # 等原页小队显示魔王郭已解锁，再核对换人反馈，避免读到刷新前的旧面板。
        expect(a.find(KING)).to_have_attribute("aria-label", "魔王郭")
        a.check_growth(1, 1)
        expect(a.find(XU)).to_have_attribute("aria-label", "徐教授，出战中")
        expect(a.find(XU)).to_have_attribute("aria-pressed", "true")
        expect(a.find("#panel [data-act=leader-play]")).to_have_text("开始守护")
        expect(a.find(EQUIPPED)).to_have_text("徐教授将守在终点")
        a.click(KING)
        expect(a.find(EQUIP)).to_have_text("出战")
        a.click(XU)
        expect(a.find(STATUS)).to_have_text("")
        expect(a.find(EQUIPPED)).to_have_count(0)
        verify_pair(a, b, revision=2, hero="xu", firstGift=True, points=6, dew=1)
    print("首礼后换人，英雄和首礼均保留" if gift_first else "换人后旧首礼需重新确认，确认后两项均保留")


def duplicate_gift(browser: Browser, url: str) -> None:
    with pair(browser, url) as (a, b):
        prepare_gift(a)
        prepare_gift(b)
        contend(a, CONFIRM, b, CONFIRM)
        expect(a.find(SHOW)).to_be_visible()
        expect(a.find(STATUS)).to_contain_text("首礼已领")
        expect(b.find(STATUS)).to_contain_text("重新确认")
        expect(b.find(SHOW)).to_have_count(0)
        expect(b.find(CLAIM)).to_have_count(0)
        verify_pair(a, b, revision=1, hero="guo", firstGift=True, points=6, dew=1)
    print("双页首礼只加冕一次、只记 6 元和 1 星露")


def refresh_home(browser: Browser, url: str) -> None:
    with pair(browser, url) as (a, b):
        prepare_gift(b)
        b.click(CONFIRM)
        b.click("#panel [data-act=king-equip]")
        expect(b.find(EQUIPPED)).to_have_text("魔王郭将守在终点")
        b.click(CLOSE)
        a.page.bring_to_front()
        expect(a.find(HEROES)).to_have_attribute("data-hero", "king")
        expect(a.find(FESTIVAL)).to_have_text("星冠")
        expect(a.find(FESTIVAL)).to_have_attribute("aria-label", "星冠降临，魔王郭，已加入小队")
        a.click(HEROES)
        expect(a.find(KING)).to_have_attribute("aria-label", "魔王郭，出战中")
        a.leave_squad(1, 1)
        a.click(".home [data-act=start]")
        expect(a.find("#hero-skill")).to_have_attribute("data-hero", "king")
        a.saved(revision=2, hero="king", firstGift=True, points=6, dew=1)
    print("另一页无需重载，营地更新英雄和首礼，小队显示贵族等级与星露，开战英雄一致")


def main() -> None:
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
        sys.stderr.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=play.DIST, help="指定普通 Web 构建目录")
    dist = parser.parse_args().dist.resolve()
    if not __debug__:
        raise SystemExit("请开启 Python 断言")
    with patch.object(play, "DIST", dist), play.serve_build() as url, sync_playwright() as driver:
        with driver.chromium.launch(headless=True, args=["--disable-background-networking"]) as browser:
            print(f"Chromium {browser.version}，回环站 Web Locks，构建 {dist.name}")
            equip_and_card(browser, url)
            competing_heroes(browser, url)
            equip_and_gift(browser, url, gift_first=True)
            equip_and_gift(browser, url, gift_first=False)
            duplicate_gift(browser, url)
            refresh_home(browser, url)


if __name__ == "__main__":
    main()
