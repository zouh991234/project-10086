"""本地普通构建的森林邮局与名片回归。python -B tests/browser/letters.py --dist dist [--sizes 320x320]"""

import argparse
import json
import re
import sys
from pathlib import Path

from play import DIST, ROOT, Meadow
from playwright.sync_api import Browser, Locator, Route, expect, sync_playwright
from startup import MIME, bundle
from story import COPY, HIT

ORIGIN = "http://127.0.0.1/"
DOOR = ".home [data-act=bulletin]"
DOT = DOOR + " .unread"
SCENE = '#panel[data-page="letters"] > .letters'
LIST = ".letters .mail-list"
ROW = LIST + " [data-act=letter-open]"
BODY = ".letters .letter-text"
BACK = ".letters [data-act=letter-back]"
EXIT = ".letters [data-act=close]"
RETRY = ".letters [data-act=letter-retry]"
BOOK = '.bulletin [data-act=hero-story][data-hero=king]'
POSTER = ".bulletin [data-act=festival]"
GIFT = "star-crown"
CARD = ".home [data-act=account]"
SHEET = "#panel .account-sheet"
SIZES = [(1366, 768), (390, 844), (844, 390), (320, 568), (568, 320), (480, 320),
         (320, 320), (768, 1024), (1024, 768), (2560, 1080)]

# 旧版游客小队的纯合成样例。只有活动公告看过，没有领首礼。
LEGACY = {
    "version": 1, "revision": 1, "hero": "guo", "firstGift": False, "points": 0, "redeemed": False,
    "dew": 0, "frame": "plain", "owned": [], "wins": {"guo": [], "xu": [], "wei": [], "king": []},
    "card": None, "lastDay": 0, "lastWin": None, "noticeRead": True,
}

LAYOUT = """async root => {
    await document.fonts.ready
    for (const img of root.querySelectorAll('img')) await img.decode()
    const errors = []
    const rect = el => el.getBoundingClientRect()
    const scene = rect(root)
    if ([scene.left, scene.top, scene.right-innerWidth, scene.bottom-innerHeight].some(e => Math.abs(e)>1))
        errors.push('未铺满视口')
    const box = root.querySelector('.mail-list, .letter-text')
    const sheet = root.querySelector('.mail-sheet')
    if (rect(sheet).top < rect(root.querySelector('.mail-return')).bottom-1) errors.push('返回键与信纸重叠')
    if (sheet.scrollHeight > sheet.clientHeight+1) errors.push('信纸纵向溢出')
    for (const el of [sheet, box, ...root.querySelectorAll('button, .mail-subject, h2, h3, h4, p')]) {
        if (el.scrollWidth > el.clientWidth+1) errors.push(['横向溢出', el.className, el.scrollWidth, el.clientWidth])
    }
    const nav = root.querySelector('.mail-actions')
    if (nav && rect(box).bottom > rect(nav).top+1) errors.push('操作挡住正文')
    for (const control of root.querySelectorAll('button')) {
        if (!control.getClientRects().length) continue
        if (Math.min(rect(control).width, rect(control).height) < 43.9)
            errors.push(['触点过小', control.dataset.act])
    }
    if (box.matches('article')) {
        const style = getComputedStyle(box)
        if (parseFloat(style.fontSize)<14 || box.clientHeight < 2*parseFloat(style.lineHeight))
            errors.push('正文过小或不足两行')
    }
    return errors
}"""


def row(key: str) -> str:
    return f'{ROW}[data-letter="{key}"]'


def hit(control: Locator) -> None:
    control.scroll_into_view_if_needed()
    issue = control.evaluate(HIT)
    assert not issue, (control, issue)


def bottom(body: Locator) -> None:
    expect(body).to_be_focused()
    if body.evaluate("box => box.scrollHeight > box.clientHeight + 1"):
        body.press("End")
        body.page.wait_for_function("""() => {
            const box = document.querySelector('.letters .letter-text')
            return box.scrollTop + box.clientHeight >= box.scrollHeight-1
        }""")
    assert body.locator("footer").evaluate("""footer => {
        const b = footer.getBoundingClientRect(), p = footer.parentElement.getBoundingClientRect()
        return b.top >= p.top-1 && b.bottom <= p.bottom+1 &&
            footer.contains(document.elementFromPoint(b.x+b.width/2, b.y+b.height/2))
    }"""), "署名未完整进入正文区"


def swipe(box: Locator) -> None:
    """只在 Chromium 的短屏上用原生触摸事件验证手指滚动，再以键盘核对末行。"""
    rect = box.bounding_box()
    assert rect
    cdp = box.page.context.new_cdp_session(box.page)
    try:
        for i in range(6):
            cdp.send("Input.dispatchTouchEvent", {
                "type": "touchMove" if i else "touchStart",
                "touchPoints": [{"x": rect["x"] + rect["width"] / 2,
                                 "y": rect["y"] + rect["height"] * (0.85 - i * 0.14)}],
            })
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        box.page.wait_for_function("document.querySelector('.letters .letter-text').scrollTop > 0")
    finally:
        cdp.detach()


def exercise(game: Meadow, version: str, guest: bool, folder: Path, size: str) -> None:
    page, find, click = game.page, game.find, game.click
    current, trial = f"version-{version}", f"trial-{version}"
    history = {"version-0.9.0": "蜂蜜回廊", "version-0.8.0": "守住最后一段路",
               "version-0.7.2": "棘羽矢替下爆栗炮"}
    history.pop(current, None)
    keys = [current, GIFT, trial, *history]

    def check(name: str) -> None:
        expect(find(SCENE)).to_be_visible()
        expect(find("#panel > *")).to_have_count(1)
        expect(find("#panel-title")).to_have_count(1)
        issues = find(SCENE).evaluate(LAYOUT)
        assert not issues, (size, name, issues)
        assert not find(SCENE).evaluate(COPY), (size, name, "含非玩家文案")
        hit(find(BACK if name != "list" else EXIT))
        page.screenshot(path=folder / f"{size}-{name}.png", scale="css", animations="disabled")

    expect(find(DOT)).to_be_visible()
    if game.touch:
        click(DOOR)
    else:
        find(DOOR).press("Enter")
    check("list")
    expect(find(row(current))).to_be_focused()
    assert find(ROW).evaluate_all("rows => rows.map(row => row.dataset.letter)") == keys
    assert not re.search(r"\d+\.\d+\.\d+", find(SCENE).inner_text())
    expect(find(ROW + '[data-read="false"]')).to_have_count(len(keys))
    expect(find(".mail-count")).to_have_text(f"{len(keys)} 封未读")
    expect(find(EXIT)).to_have_text("回营地")
    assert not page.evaluate("localStorage.getItem('project10086.camp') || localStorage.getItem('project10086.notices')")

    page.keyboard.press("ArrowDown")
    expect(find(row(GIFT))).to_be_focused()
    page.keyboard.press("ArrowUp")
    page.keyboard.press("End")
    expect(find(row(keys[-1]))).to_be_focused()
    page.keyboard.press("Home")
    expect(find(row(current))).to_be_focused()
    page.keyboard.press("Enter")
    check("update")
    expect(find(".mail-edition")).to_have_text(f"本期 {version}")
    expect(find(BODY + " h4").first).to_have_text("蓝伞夜径 · 第 3 波前补豆荚连射")
    expect(find(BODY)).to_contain_text("露珠医会飞")
    expect(find(BODY)).to_contain_text("「地空」")
    expect(find(BODY)).to_contain_text("森林图鉴")
    bottom(find(BODY))
    page.keyboard.press("Escape")
    expect(find(row(current))).to_be_focused()
    expect(find(row(current))).to_have_attribute("data-read", "true")
    expect(find(ROW + '[data-read="true"]')).to_have_count(1)
    expect(find(row(GIFT))).to_have_attribute("data-read", "false")
    page.keyboard.press("Escape")
    expect(find(DOOR)).to_be_focused()
    expect(find(DOT)).to_be_visible()

    click(DOOR)
    hit(find(row(GIFT)))
    click(row(GIFT))
    check("activity")
    expect(find(BODY)).to_contain_text("首充 6 元礼 · 本期免费领取")
    expect(find(BODY)).to_contain_text("无需付款")
    for selector in (BOOK, POSTER):
        hit(find(selector))
    if size == "320x320" and page.context.browser.browser_type.name == "chromium":
        swipe(find(BODY))
        find(BODY).focus()
    bottom(find(BODY))
    top = find(BODY).evaluate("el => el.scrollTop")
    for selector, overlay in [(BOOK, ".hero-story"), (POSTER, ".poster")]:
        click(selector)
        expect(find(overlay)).to_be_visible()
        expect(find(SCENE)).to_have_count(0)
        if selector == POSTER:
            expect(find(".poster [data-act=first-gift]")).to_have_text("免费招募")
        page.keyboard.press("Escape")
        expect(find(selector)).to_be_focused()
        assert abs(find(BODY).evaluate("el => el.scrollTop") - top) <= 1, "返回后正文跳动"
    click(BACK)
    expect(find(row(GIFT))).to_be_focused()
    expect(find(row(GIFT))).to_have_attribute("data-read", "true")

    for key in [trial, *history]:
        button = find(row(key))
        hit(button)
        before = find(LIST).evaluate("el => el.scrollTop")
        if key == trial:
            button.press("Space")
        else:
            click(row(key))
        check(key)
        if key == trial:
            expect(find(".mail-edition")).to_have_text(f"本期 {version}")
            expect(find(BODY)).to_contain_text("10 关、87 波")
            expect(find(BODY)).to_contain_text("刷新或关闭页面后会清空" if guest else "保存在这台设备上")
        else:
            expect(find(".mail-edition")).to_have_text(f"往期 {key.removeprefix('version-')}")
            expect(find(BODY)).to_contain_text(history[key])
        bottom(find(BODY))
        click(BACK)
        expect(button).to_be_focused()
        expect(button).to_have_attribute("data-read", "true")
        assert abs(find(LIST).evaluate("el => el.scrollTop") - before) <= 1, "返回后列表跳动"
    expect(find(".mail-count")).to_have_text("全部已读")
    click(EXIT)
    expect(find(DOOR)).to_be_focused()
    expect(find(DOT)).to_have_count(0)
    if not guest:
        notices = page.evaluate("JSON.parse(localStorage.getItem('project10086.notices'))")
        assert sorted(notices["read"]) == sorted(key for key in keys if key != GIFT)
        old = page.evaluate("JSON.parse(localStorage.getItem('project10086.camp'))")
        assert old["noticeRead"] and not old["firstGift"] and old["points"] == 0
    if size == "1366x768":
        # 海报的公告直达活动正文。回到列表后再退出，还要回到原来的海报按钮。
        click(".home [data-act=festival]")
        click(".poster .event-letter")
        expect(find(".letters.bulletin")).to_be_visible()
        expect(find(BODY)).to_be_focused()
        click(BACK)
        expect(find(row(GIFT))).to_be_focused()
        expect(find(EXIT)).to_have_text("回海报")
        click(EXIT)
        expect(find(".poster .event-letter")).to_be_focused()
        page.keyboard.press("Escape")
    page.reload(wait_until="networkidle")
    expect(find(DOOR)).to_be_visible()
    expect(find(DOT)).to_have_count(1 if guest else 0)
    click(DOOR)
    expect(find(ROW + '[data-read="true"]')).to_have_count(0 if guest else len(keys))
    click(EXIT)


def edge_cases(game: Meadow, version: str) -> None:
    """在隔离游客上下文中，以旧版小队档与写入失败检查红点、正文和返回。"""
    page, find, click = game.page, game.find, game.click
    current = row(f"version-{version}")
    page.evaluate("""legacy => {
        localStorage.removeItem('project10086.notices')
        localStorage.setItem('project10086.camp', JSON.stringify(legacy))
    }""", LEGACY)
    page.reload(wait_until="networkidle")
    click(DOOR)
    expect(find(row(GIFT))).to_have_attribute("data-read", "true")
    expect(find(ROW + '[data-read="true"]')).to_have_count(1)
    if page.evaluate("!!navigator.locks"):
        # 保持与宿主相同的队列，读完立即回列表并移动到另一行，再让写入完成。
        page.evaluate("""() => new Promise(ready => {
            navigator.locks.request('project10086.camp', () => new Promise(release => {
                window.releaseMail = release
                ready()
            }))
        })""")
        try:
            click(current)
            click(BACK)
            expect(find(current)).to_have_attribute("data-read", "false")
            page.keyboard.press("ArrowDown")
            expect(find(row(GIFT))).to_be_focused()
        finally:
            page.evaluate("() => { window.releaseMail(); delete window.releaseMail }")
        expect(find(current)).to_have_attribute("data-read", "true")
        expect(find(row(GIFT))).to_be_focused()
    trial = row(f"trial-{version}")
    page.evaluate("""() => {
        const write = Storage.prototype.setItem
        window.restoreMailWrite = () => {
            Storage.prototype.setItem = write
            delete window.restoreMailWrite
        }
        Storage.prototype.setItem = () => { throw new DOMException('测试写入失败', 'QuotaExceededError') }
    }""")
    click(trial)
    expect(find(".read-only-letter")).to_have_text("本次已读状态未保存")
    hit(find(RETRY))
    assert not find(SCENE).evaluate(LAYOUT)
    expect(find(BODY)).to_contain_text("10 关、87 波")
    bottom(find(BODY))
    click(BACK)
    expect(find(trial)).to_have_attribute("data-read", "false")
    expect(find(trial)).to_be_focused()
    click(trial)
    expect(find(RETRY)).to_be_visible()
    click(RETRY)
    expect(find(RETRY)).to_have_attribute("aria-disabled", "false")
    expect(find(".read-only-letter")).to_have_text("本次已读状态未保存")
    page.evaluate("window.restoreMailWrite()")
    body = find(BODY).element_handle()
    find(RETRY).press("Enter")
    expect(find(RETRY)).to_be_hidden()
    expect(find(BODY)).to_be_focused()
    assert body and body.evaluate("article => article.isConnected")
    click(BACK)
    expect(find(trial)).to_have_attribute("data-read", "true")
    expect(find(trial)).to_be_focused()
    click(EXIT)
    expect(find(DOT)).to_be_visible()
    assert page.evaluate("JSON.parse(localStorage.getItem('project10086.camp'))") == LEGACY


def cross_tab(game: Meadow, version: str) -> None:
    """同一隔离游客档。另一页拆信、领首礼，原页不可重新打开或移动焦点。"""
    page, find, click = game.page, game.find, game.click
    current = row(f"version-{version}")
    page.evaluate("""() => {
        localStorage.removeItem('project10086.camp')
        localStorage.removeItem('project10086.notices')
    }""")
    page.reload(wait_until="networkidle")
    click(DOOR)
    page.keyboard.press("End")
    last = find(ROW).last
    expect(last).to_be_focused()
    before = find(LIST).evaluate("list => list.scrollTop")
    unread = find(ROW).count()
    other = page.context.new_page()
    other.set_default_timeout(5000)
    try:
        other.goto(ORIGIN, wait_until="networkidle")
        peer = Meadow(other, game.touch)
        peer.click(DOOR)
        peer.click(current)
        page.bring_to_front()
        expect(find(current)).to_have_attribute("data-read", "true")
        expect(find(".mail-count")).to_have_text(f"{unread-1} 封未读")
        expect(last).to_be_focused()
        assert abs(find(LIST).evaluate("list => list.scrollTop") - before) <= 1
        # 本页保存失败后，另一页先读完同一封。提示应自行收起，原正文和阅读位置保留。
        trial = row(f"trial-{version}")
        page.evaluate("""() => {
            const write = Storage.prototype.setItem
            Storage.prototype.setItem = function(name, value) {
                if (name !== 'project10086.notices') return write.call(this, name, value)
                Storage.prototype.setItem = write
                throw new DOMException('已读暂时无法保存', 'QuotaExceededError')
            }
        }""")
        click(trial)
        expect(find(RETRY)).to_be_visible()
        original = find(BODY).element_handle()
        find(RETRY).focus()
        other.bring_to_front()
        peer.click(BACK)
        peer.click(trial)
        page.bring_to_front()
        expect(find(RETRY)).to_be_hidden()
        expect(find(BODY)).to_be_focused()
        assert original and original.evaluate("body => body.isConnected")
        click(BACK)
        expect(find(trial)).to_have_attribute("data-read", "true")
        click(row(GIFT))
        bottom(find(BODY))
        find(POSTER).focus()
        action = find(POSTER).element_handle()
        offset = find(BODY).evaluate("body => body.scrollTop")
        page.wait_for_function("JSON.parse(localStorage.getItem('project10086.camp'))?.noticeRead")
        other.bring_to_front()
        peer.click(BACK)
        peer.click(EXIT)
        peer.click(".home [data-act=festival]")
        peer.click(".poster [data-act=first-gift]")
        peer.click("#panel [data-act=charge-confirm]")
        expect(peer.find(".coronated")).to_be_visible()
        page.bring_to_front()
        expect(find(POSTER)).to_have_text("回看活动")
        expect(find(POSTER)).to_be_focused()
        assert action and action.evaluate("button => button.isConnected")
        assert abs(find(BODY).evaluate("body => body.scrollTop") - offset) <= 1
        assert page.evaluate("JSON.parse(localStorage.getItem('project10086.camp')).revision") == 2
    finally:
        other.close()


def card_layout(game: Meadow, folder: Path, name: str) -> None:
    sheet = game.find(SHEET)
    expect(sheet).to_be_visible()
    assert not sheet.evaluate(COPY), name
    issues = sheet.evaluate("""sheet => {
        const errors = []
        const paper = sheet.querySelector('.paper')
        const rect = node => node.getBoundingClientRect()
        const close = sheet.querySelector('.close'), heading = sheet.querySelector('h2')
        if (rect(close).left < rect(heading).right || rect(heading).top < -1 ||
            rect(close).right > innerWidth+1 || rect(sheet).bottom > innerHeight+1)
            errors.push('标题或关闭键越界')
        if (paper.scrollWidth > paper.clientWidth+1) errors.push('内页横向溢出')
        for (const el of sheet.querySelectorAll('button,input:not([type=checkbox]),label.consent,.consent label')) {
            if (Math.min(rect(el).height, rect(el).width) < 43.9) errors.push(['触点不足', el.className])
            if (rect(el).left < rect(sheet).left-6 || rect(el).right > rect(sheet).right+6)
                errors.push(['横向越界', el.className])
        }
        return errors
    }""")
    assert not issues, (name, issues)
    game.page.screenshot(path=folder / f"{name}.png", scale="css", animations="disabled")


def local_card(game: Meadow, folder: Path, size: str, guest: bool) -> None:
    page, find, click = game.page, game.find, game.click
    click(CARD)
    card_layout(game, folder, f"{size}-card")
    expect(find(".account-name")).to_have_text("游客")
    expect(find(".account-description")).to_contain_text("刷新或关闭页面后会清空" if guest else "只存本机")
    expect(find("#panel [data-act=login], #panel [data-act=register]")).to_have_count(0)
    hit(find(".account-links [data-act=noble-frames]"))
    click(".account-privacy [data-act=privacy]")
    expect(find(".privacy-text")).to_be_visible()
    expect(find(".account-sheet .paper")).to_be_focused()
    page.keyboard.press("Escape")
    expect(find(".account-privacy [data-act=privacy]")).to_be_focused()
    page.keyboard.press("Escape")
    expect(find(CARD)).to_be_focused()


def account_navigation(game: Meadow, folder: Path, size: str, version: str) -> None:
    """隔离的宿主只提供合成名片和只读回复。不能注册、登录、同步写入或删除任何账号。"""
    page, find, click = game.page, game.find, game.click
    page.add_init_script("""(() => {
        window.calls = []
        window.yadengAccount = { request: async action => {
            window.calls.push(action)
            const user = {id: 'forest-post', name: 'ForestPost_123456789'}
            const replies = {
                session: {user}, readSave: {revision: 0, save: null},
                getPrivacy: {request: {id: 'letter', kind: 'access', createdAt: 0, status: 'open'}}
            }
            if (!Object.hasOwn(replies, action)) throw Error('只允许读取合成名片')
            return {status: 200, data: replies[action]}
        }}
    })()""")
    page.reload(wait_until="networkidle")
    click(CARD)
    card_layout(game, folder, f"{size}-visitor")
    expect(find(".account-description")).to_contain_text("手动合并")
    click("#panel [data-act=login]")
    card_layout(game, folder, f"{size}-login")
    click("form button[type=submit]")
    expect(find("#account-notice")).to_have_text("请输入口令")
    expect(find("#account-notice")).to_be_in_viewport()
    page.keyboard.press("Escape")
    expect(find("#panel [data-act=login]")).to_be_focused()
    click("#panel [data-act=register]")
    card_layout(game, folder, f"{size}-register")
    name = find("#player-name")
    name.fill("ForestPost")
    click("form [data-act=privacy]")
    page.keyboard.press("Escape")
    consent = find("input[name=consent]")
    expect(consent).to_be_focused()
    expect(consent).not_to_be_checked()
    expect(name).to_have_value("ForestPost")
    consent.check()
    click("form [data-act=privacy]")
    click(".middle[data-act=privacy-back]")
    expect(consent).to_be_checked()
    expect(name).to_have_value("ForestPost")
    page.keyboard.press("Escape")
    expect(find("#panel [data-act=register]")).to_be_focused()
    page.keyboard.press("Escape")
    click(DOOR)
    click(row(f"trial-{version}"))
    expect(find(BODY)).to_contain_text("同步星级和普通奖章")
    expect(find(BODY)).to_contain_text("新炫彩先存本机")
    assert page.evaluate("window.calls") == []
    page.evaluate("""camp => {
        localStorage.setItem('project10086.current', 'forest-post')
        localStorage.setItem('project10086.player.forest-post.camp', JSON.stringify({...camp, dew: 123456}))
    }""", LEGACY)
    page.reload(wait_until="networkidle")
    click(CARD)
    expect(find("#account-notice")).to_have_text("已同步")
    expect(find(".account-name")).to_have_text("ForestPost_123456789")
    expect(find(".account-links [data-dew]")).to_have_text("123456")
    card_layout(game, folder, f"{size}-signed-in")
    for action in ("adopt", "password", "delete", "contact"):
        trigger = f".account-home [data-act={action}]"
        hit(find(trigger))
        click(trigger)
        if action == "contact":
            click(".request-view [data-act=withdraw]")
            page.keyboard.press("Escape")
            expect(find(".request-view [data-act=withdraw]")).to_be_focused()
        elif action == "delete":
            expect(find("[name=confirmDelete]")).not_to_be_checked()
            card_layout(game, folder, f"{size}-delete")
        elif action == "adopt":
            expect(find(".account-body")).to_contain_text("合并后无法拆分")
        if action == "adopt":
            page.touchscreen.tap(2, 2) if game.touch else page.mouse.click(2, 2)
        else:
            page.keyboard.press("Escape")
        expect(find(trigger)).to_be_focused()
    assert page.evaluate("window.calls") == ["session", "readSave", "getPrivacy"]
    page.keyboard.press("Escape")
    expect(find(CARD)).to_be_focused()


def visit(browser: Browser, files: dict[str, bytes], out: Path, size: tuple[int, int], version: str, guest: bool):
    w, h = size
    touch = w < 1000
    errors, requests = [], set()

    def serve(route: Route) -> None:
        request = route.request
        name = request.url.removeprefix(ORIGIN).split("?", 1)[0] or "index.html"
        if request.url.startswith(ORIGIN) and request.method == "GET" and name in files:
            requests.add(name)
            route.fulfill(body=files[name], content_type=MIME[Path(name).suffix])
        else:
            errors.append("非预期资源请求")
            route.abort()

    with browser.new_context(
        viewport={"width": w, "height": h}, has_touch=touch, reduced_motion="reduce",
        is_mobile=touch and browser.browser_type.name != "firefox", service_workers="block",
        device_scale_factor=2 if touch else 1,
    ) as context:
        context.route("**/*", serve)
        context.add_init_script("Object.defineProperty(window, 'AudioContext', {value: undefined})")
        page = context.new_page()
        page.on("pageerror", lambda _: errors.append("脚本异常"))
        page.set_default_timeout(5000)
        try:
            page.goto(ORIGIN, wait_until="networkidle")
            expect(page.locator(DOOR)).to_be_visible()
            assert requests.isdisjoint({"art/paper-crown.webp", "art/king-awm.webp", "art/coronation.webp",
                                        "art/journey.webp", "art/journey-tall.webp"})
            game = Meadow(page, touch)
            exercise(game, version, guest, out, f"{w}x{h}")
            local_card(game, out, f"{w}x{h}", guest)
            if not guest:
                if size in ((1366, 768), (320, 320)):
                    cross_tab(game, version)
                edge_cases(game, version)
                account_navigation(game, out, f"{w}x{h}", version)
            assert not errors, errors
        except Exception:
            page.screenshot(path=out / f"{w}x{h}-failure.png", scale="css", animations="disabled")
            raise


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    parser.add_argument("--guest", action="store_true", help="核对临时访客包的重载清空行为")
    parser.add_argument("--engine", choices=("chromium", "webkit", "firefox"), default="chromium")
    parser.add_argument("--sizes", nargs="+")
    args = parser.parse_args()
    targets = [size for size in SIZES if not args.sizes or "%dx%d" % size in args.sizes]
    if not __debug__ or not targets or (args.sizes and len(targets) != len(set(args.sizes))):
        parser.error("请开启 Python 断言并使用预设视口尺寸")
    package = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    data, info = bundle(args.dist.resolve())
    folder = ROOT / "test-results" / "rc0100" / "post" / ("guest" if args.guest else "local") / args.engine
    folder.mkdir(parents=True, exist_ok=True)
    failures = []
    flags = ["--mute-audio"] if args.engine == "chromium" else []
    with sync_playwright() as driver, getattr(driver, args.engine).launch(headless=True, args=flags) as engine:
        print(args.engine, engine.version, package["version"], info["sha256"][:16])
        for width, height in targets:
            try:
                visit(engine, data, folder, (width, height), package["version"], args.guest)
                print(f"{width}x{height} 森林邮局通过")
            except Exception as error:
                failures.append([f"{width}x{height}", type(error).__name__, str(error)[:420]])
                print(failures[-1])
    (folder / "issues.json").write_text(json.dumps(failures, ensure_ascii=False, indent=2), encoding="utf-8")
    if failures:
        raise SystemExit(f"{len(failures)} / {len(targets)} 个视口未通过")
