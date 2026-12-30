"""游客营地多页续玩、换人与战报回营。python -B tests/browser/continuity.py [--dist dist]"""

import argparse
import re
import sys
from pathlib import Path
from unittest.mock import patch

import play
from camp_race import EQUIP, KEY, XU, choose_xu, pair
from leader_resume import FRESH, LEAD, NOTE, START, leader_resume
from nobility import BULLETIN, CLOSE, GIFT_LETTER, HEROES, LETTER_BACK, Camp
from playwright.sync_api import Browser, expect, sync_playwright

HOME = "#panel .menu-row [data-act=home]"


def checkpoint(game: Camp) -> dict | None:
    return game.page.evaluate("JSON.parse(localStorage.getItem('project10086.run'))")


def switch_prompt(game: Camp, stage: int) -> None:
    game.click(".home [data-act=levels]")
    game.click(f'[data-act=stage][data-index="{stage}"]')
    expect(game.find("#panel-title")).to_have_text("还有一局在进行")
    expect(game.find("#panel .paper")).to_contain_text("已保留「晴风草甸」")


def cast_and_pause(game: Camp, leader: str = "guo") -> dict:
    game.advance(6)
    game.click("#hero-skill")
    game.click("[data-act=speed]")
    game.click("[data-act=pause]")
    current = checkpoint(game)
    assert current and current["tick"] > 0 and current["version"] == 5 and current["guardian"] == leader and current["speed"] == 2
    return current


def stale_camp(browser: Browser, url: str, door: str, action: str) -> None:
    with pair(browser, url) as (a, b):
        a.page.evaluate(play.FRAMES)
        b.page.evaluate(play.FRAMES)
        expect(a.find(START)).to_have_text("开始守护")
        if door:
            a.click(door)
        expect(a.find(action)).to_be_visible()
        # 甲页打开入口时还没有续局。乙页开战后，甲页第一次点击只能更新营地。
        b.click(START)
        b.click("#launch")
        current = cast_and_pause(b)
        a.click(action)
        expect(a.find("#announcements")).to_be_visible()
        expect(a.find("#announcements")).to_contain_text("续局已在其他页面更新")
        expect(a.find("#panel")).to_be_hidden()
        expect(a.find("#field")).to_be_hidden()
        expect(a.find(START)).to_contain_text("继续第 1 波")
        assert checkpoint(a) == current
        a.click(START)
        expect(a.find("#speed")).to_have_text("2×")
        expect(a.find("#hero-skill")).to_have_attribute("data-ready", "false")
        expect(a.find("#launch")).to_be_hidden()
        assert checkpoint(a) == current
    print("另一页新增续局，旧入口返回营地，主动续玩保留出招与倍速", action)


def stale_pause(browser: Browser, url: str) -> None:
    with pair(browser, url) as (a, b):
        a.page.evaluate(play.FRAMES)
        a.click(START)
        a.click("#launch")
        a.advance(6)
        a.click("[data-act=pause]")
        expect(a.find(HOME)).to_have_text("保存回营")
        original = checkpoint(a)
        assert original and original["version"] == 5 and original["guardian"] == "guo"
        b.page.reload(wait_until="networkidle")
        b.page.evaluate(play.FRAMES)
        b.click(START)
        expect(b.find("#hero-skill")).to_have_attribute("data-ready", "true")
        expect(b.find("#launch")).to_be_hidden()
        current = cast_and_pause(b)
        assert current["tick"] > original["tick"]
        expect(a.find(HOME)).to_have_text(re.compile(r"^\s*(?:回营地|返回营地)\s*$"))
        warning = a.find("#panel .save-warning")
        expect(warning).to_be_visible()
        expect(warning).to_contain_text(re.compile("其他页面.*更新"))
        assert checkpoint(a) == current

        # 甲页仍能继续本局。乙页再次推进时不能把甲页切回营地，也不能让甲页接管乙页的进度。
        a.click("#panel .middle")
        b.click("#panel .middle")
        b.advance(6)
        b.click("[data-act=pause]")
        latest = checkpoint(b)
        assert latest and latest["tick"] > current["tick"]
        a.advance(6)
        expect(a.find("#panel")).to_be_hidden()
        expect(a.find("#speed")).to_have_text("1×")
        expect(a.find("#hero-skill")).to_have_attribute("data-ready", "true")
        a.click("[data-act=pause]")
        a.click(HOME)
        expect(a.find(START)).to_contain_text("继续第 1 波")
        assert checkpoint(a) == latest, "旧暂停页回营不得覆盖另一页的新进度"
    print("暂停时另一页续玩，旧页及时提醒并保留本局，回营后读取新断点")


def stale_hero(browser: Browser, url: str) -> None:
    with pair(browser, url) as (a, b):
        a.click(HEROES)
        expect(a.find(LEAD)).to_be_visible()
        expect(a.find(LEAD)).to_have_text("开始守护")
        choose_xu(b)
        b.click(EQUIP)
        b.saved(hero="xu")
        a.page.bring_to_front()
        expect(a.find(HEROES)).to_have_attribute("data-hero", "xu")
        expect(a.find("#panel .roster")).to_have_attribute("data-hero", "guo")
        expect(a.find(XU)).to_have_attribute("aria-label", "徐教授，出战中")
        expect(a.find(EQUIP)).to_have_text("出战")
        a.click(XU)
        a.click(LEAD)
        expect(a.find("#hero-skill")).to_have_attribute("data-hero", "xu")
    print("小队保留查看对象，另一页换人后更新出战标记和按钮，开战人选一致")


def change_active_hero(browser: Browser, url: str) -> None:
    with browser.new_context(viewport={"width": 1120, "height": 720}, reduced_motion="reduce") as context:
        context.add_init_script(play.FRAMES)
        page = context.new_page()
        game = Camp(page, False)
        page.goto(url, wait_until="networkidle")
        game.click(START)
        game.click("#launch")
        game.advance(4)
        game.click("#hero-skill")
        game.leave()
        before = checkpoint(game)
        assert before and any(c["command"]["op"] == "hero" for c in before["record"])
        choose_xu(game)
        expect(game.find(EQUIP)).to_have_text("下局出战")
        game.click(EQUIP)
        expect(game.find(NOTE)).to_contain_text("本局唐王郭已出招，徐教授下局出战")
        expect(game.find(LEAD)).to_have_text("选关开局")
        game.click(LEAD)
        game.click('[data-act=stage][data-index="0"]')
        game.click(FRESH)
        expect(game.find("#hero-skill")).to_have_attribute("data-hero", "xu")
        expect(game.find("#launch")).to_be_visible()
        assert checkpoint(game) == before
        game.click("#launch")
        assert checkpoint(game)["tick"] == 0
    print("单页换英雄能重新布阵，开波前仍保留上一局出招存档")


def delayed_notice(browser: Browser, url: str) -> None:
    with browser.new_context(viewport={"width": 844, "height": 390}, has_touch=True) as context:
        page = context.new_page()
        page.goto(url, wait_until="networkidle")
        game = Camp(page, True)
        page.evaluate("""key => new Promise(ready => {
            navigator.locks.request(key, () => new Promise(release => {
                window.releaseNotice = release
                ready()
            }))
        })""", KEY)
        try:
            game.open_gift_letter()
            page.wait_for_function("""async key => {
                const {pending} = await navigator.locks.query()
                return pending.filter(lock => lock.name === key && lock.mode === 'exclusive').length === 1
            }""", arg=KEY, polling=25)
            game.click(LETTER_BACK)
            expect(game.find(GIFT_LETTER)).to_be_focused()
            expect(game.find(GIFT_LETTER)).to_have_attribute("data-read", "false")
            game.click(CLOSE)
            expect(game.find(BULLETIN)).to_be_focused()
            expect(game.find(BULLETIN + " .unread")).to_be_visible()
            game.click(START)
            expect(game.find('#launch')).to_be_visible()
            assert not game.saved()
        finally:
            page.evaluate("() => { window.releaseNotice(); delete window.releaseNotice }")
        game.saved(noticeRead=True, revision=1, firstGift=False, points=0, dew=0)
        assert page.evaluate("localStorage.getItem('project10086.notices')") is None
        expect(game.find('.home')).to_have_count(0)
        game.site(2)
        game.click('[data-kind=pod]')
        game.click('#launch')
        expect(game.find('#cash')).to_have_text('90')
        expect(game.find('#hero-skill')).to_have_attribute("data-ready", "true")
    print("公告已读排队期间开战，延迟写入后战场仍可建塔开波")


def delayed_payout(game: Camp) -> None:
    # 实战两星。小队写入在真实浏览器锁上排队，玩家在星级到账后立即回营。
    game.click(START)
    game.ready()
    game.purchase(2, 90, 80, build="pod")
    game.click("#launch")
    game.click("[data-act=speed]")
    game.purchase(2, 125)
    game.purchase(3, 135, 110, 165, build="nut")
    game.purchase(1, 135, 110, 165, build="nut")
    game.purchase(4, 90, 80, 125, build="pod")
    game.page.evaluate("""key => new Promise(ready => {
        navigator.locks.request(key, () => new Promise(release => {
            window.releasePayout = release
            ready()
        }))
    })""", KEY)
    try:
        game.win(2)
        assert checkpoint(game) and not game.saved()
        game.click(HOME)
        expect(game.find(START)).to_have_text("继续守护")
        assert checkpoint(game), "星露未到账前不能删除原断点"
    finally:
        game.page.evaluate("() => { window.releasePayout(); delete window.releasePayout }")
    game.page.wait_for_function("localStorage.getItem('project10086.run') === null", polling=25)
    game.saved(dew=2)
    game.page.reload(wait_until="networkidle")
    expect(game.find(START)).to_have_text("继续守护")
    expect(game.find(".camp-stars")).to_contain_text("2/30")
    game.click(HEROES)
    game.leave_squad(0, 2)
    game.saved(dew=2)
    assert checkpoint(game) is None
    print("星露排队时回营，到账后清理已胜局，刷新保留两星和两份星露")


def cross_level(browser: Browser, url: str) -> None:
    with pair(browser, url) as (a, b):
        a.page.evaluate(play.FRAMES)
        delayed_payout(a)
        a.page.evaluate(play.FRAMES)
        a.select(2)
        a.click("#launch")
        a.leave()
        switch_prompt(a, 0)
        b.page.reload(wait_until="networkidle")
        b.page.evaluate(play.FRAMES)
        switch_prompt(b, 1)
        b.click(FRESH)
        expect(b.find("#location")).to_have_text("风车麦丘")
        b.click("#launch")
        b.advance(5)
        b.click("#hero-skill")
        b.leave()
        current = checkpoint(b)
        assert current and current["levelId"] == "mill" and current["version"] == 5 and current["guardian"] == "guo"
        choose_xu(b)
        b.click(EQUIP)
        b.saved(hero="xu")
        a.page.bring_to_front()
        expect(a.find(HEROES)).to_have_attribute("data-hero", "xu")
        expect(a.find("#panel")).to_be_hidden()
        expect(a.find(START)).to_contain_text("风车麦丘")
        expect(a.find(START)).to_contain_text("唐王郭")
        assert checkpoint(a) == current, "旧换局弹窗不得接管另一页的新断点"
        a.click(START)
        expect(a.find("#location")).to_have_text("风车麦丘")
        expect(a.find("#hero-skill")).to_have_attribute("data-hero", "guo")
        expect(a.find("#launch")).to_be_hidden()
    print("换关后再换英雄，旧确认失效，第二关断点与局内出招英雄均保留")


def swap_during_prompt(browser: Browser, url: str) -> None:
    with pair(browser, url) as (a, b):
        a.page.evaluate(play.FRAMES)
        a.click(START)
        a.click("#launch")
        cast_and_pause(a)
        a.click(HOME)
        current = checkpoint(a)
        switch_prompt(a, 0)
        choose_xu(b)
        b.click(EQUIP)
        b.saved(hero="xu")
        expect(a.find("#panel .paper")).to_contain_text("旧局由唐王郭守灯，新局由徐教授出战")
        expect(a.find(FRESH)).to_have_attribute("data-index", "0")
        assert checkpoint(a) == current
        a.click(FRESH)
        expect(a.find("#hero-skill")).to_have_attribute("data-hero", "xu")
        expect(a.find("#launch")).to_be_visible()
        assert checkpoint(a) == current
    print("确认页打开时另一页换人，原地更新新局人选，布阵保留旧局")


def same_level_different_guard(browser: Browser, url: str) -> None:
    with pair(browser, url) as (a, b):
        a.page.evaluate(play.FRAMES)
        a.click(START)
        a.click("#launch")
        cast_and_pause(a)
        a.click(HOME)
        b.page.reload(wait_until="networkidle")
        b.page.evaluate(play.FRAMES)
        choose_xu(b)
        b.click(EQUIP)
        b.saved(hero="xu")
        expect(a.find(START)).to_contain_text("唐王郭")
        b.click(LEAD)
        b.click(play.FIRST)
        b.click(FRESH)
        b.click("#launch")
        current = cast_and_pause(b, "xu")
        assert [entry["command"]["hero"] for entry in current["record"] if entry["command"]["op"] == "hero"] == ["xu"]
        a.click(START)
        expect(a.find("#field")).to_be_hidden()
        expect(a.find("#announcements")).to_contain_text("续局已在其他页面更新")
        expect(a.find(START)).not_to_contain_text("唐王郭")
        assert checkpoint(a) == current
        a.click(START)
        expect(a.find("#hero-skill")).to_have_attribute("data-hero", "xu")
        expect(a.find("#speed")).to_have_text("2×")
        assert checkpoint(a) == current
    print("同关换局后守灯人不同，旧营地先更新，再次续玩沿用新人选与原断点")


def replaced_guard_panel(browser: Browser, url: str) -> None:
    with pair(browser, url) as (a, b):
        a.page.evaluate(play.FRAMES)
        a.click(START)
        a.click("#launch")
        cast_and_pause(a)
        a.click(HOME)
        choose_xu(a)
        a.click(EQUIP)
        expect(a.find(LEAD)).to_have_text("选关开局")
        b.page.reload(wait_until="networkidle")
        b.page.evaluate(play.FRAMES)
        switch_prompt(b, 0)
        b.click(FRESH)
        b.click("#launch")
        b.advance(2)
        b.leave()
        current = checkpoint(b)
        assert current and current["version"] == 5 and current["guardian"] == "xu"
        # 小队只写公告已读，默认英雄还是徐教授，续局已不再锁定唐王郭。
        before = b.saved(hero="xu", noticeRead=False)
        b.open_gift_letter()
        b.saved(noticeRead=True, revision=before["revision"] + 1, hero="xu")
        expect(a.find("#panel .roster")).to_have_attribute("data-hero", "xu")
        expect(a.find(LEAD)).to_have_text("继续本局")
        expect(a.find(NOTE)).not_to_contain_text("已出招")
        a.click(LEAD)
        expect(a.find("#hero-skill")).to_have_attribute("data-hero", "xu")
        expect(a.find("#launch")).to_be_hidden()
        assert checkpoint(a) == current
    print("另页换局后写入活动信已读，小队同步新进度的操作和守灯人")


def same_level(browser: Browser, url: str) -> None:
    with pair(browser, url) as (a, b):
        a.page.evaluate(play.FRAMES)
        a.click(START)
        a.click("#launch")
        a.leave()
        switch_prompt(a, 0)
        b.page.reload(wait_until="networkidle")
        b.page.evaluate(play.FRAMES)
        b.click(START)
        b.click("[data-act=speed]")
        b.advance(5)
        b.leave()
        current = checkpoint(b)
        assert current and current["tick"] > 0 and current["speed"] == 2
        a.page.bring_to_front()
        # 没有小队变动触发重画，按确认时仍要发现旧断点已变。
        a.click(FRESH)
        expect(a.find("#panel")).to_be_hidden()
        expect(a.find(START)).to_be_visible()
        assert checkpoint(a) == current
        switch_prompt(a, 0)
        a.click(FRESH)
        a.ready()
        assert checkpoint(a) == current
        a.click("#launch")
        assert checkpoint(a)["tick"] == 0
        a.click("[data-act=pause]")
        a.click("[data-act=retry]")
        a.ready()
        assert checkpoint(a) is None
    print("同关进度变化时拒绝过期确认，重新选关后开波才替换，暂停重试仅清理自己的断点")


def main() -> None:
    if not __debug__:
        raise SystemExit("请开启 Python 断言")
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=play.DIST, help="普通 Web 构建目录")
    dist = parser.parse_args().dist.resolve()
    with patch.object(play, "DIST", dist), play.serve_build() as url, sync_playwright() as driver:
        with driver.chromium.launch(headless=True, args=["--disable-background-networking", "--mute-audio"]) as browser:
            print(f"Chromium {browser.version}，回环站空游客，双页实操，战斗使用受控帧")
            stale_hero(browser, url)
            change_active_hero(browser, url)
            leader_resume(browser, url)
            delayed_notice(browser, url)
            swap_during_prompt(browser, url)
            same_level_different_guard(browser, url)
            replaced_guard_panel(browser, url)
            same_level(browser, url)
            cross_level(browser, url)
            stale_camp(browser, url, "", START)
            stale_camp(browser, url, ".home [data-act=levels]", play.FIRST)
            stale_camp(browser, url, HEROES, LEAD)
            stale_pause(browser, url)


if __name__ == "__main__":
    main()
