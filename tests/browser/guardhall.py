"""从营地进入小队，实点出战、传记和成长四页。使用隔离的普通 Web 构建，不启动服务器。"""

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from play import DIST, ROOT, Meadow
from playwright.sync_api import Browser, Route, expect, sync_playwright
from startup import MIME, bundle

ORIGIN = "http://127.0.0.1/"
SIZES = [(1366, 768), (844, 390), (390, 844), (320, 320), (568, 320), (320, 568),
         (480, 320), (540, 540), (768, 1024), (1024, 768), (2560, 1080)]
DOOR = ".home [data-act=heroes]"
GROWTH = "#panel .hall-growth"
BACK = "#panel .close[data-act=close]"
BOOK = "#panel [data-act=hero-story]"
EQUIP = "#panel [data-act=leader-equip]"
TAB = "#panel .noble-tabs [data-act={}]"
PICK = "#panel .pick-leader[data-hero={}]"

# 只有手册和等级表可纵向滚动。固定操作始终可点，滚动区内只检查完整可见的触点。
LAYOUT = """panel => {
    const issues = []
    const rect = el => el.getBoundingClientRect()
    const inside = (r, box) => r.top >= box.top-1 && r.bottom <= box.bottom+1 &&
        r.left >= box.left-1 && r.right <= box.right+1
    const screen = {left:0, top:0, right:innerWidth, bottom:innerHeight}
    for (const el of [panel, panel.querySelector('.guardhall')]) {
        if (!inside(screen, rect(el)) || !inside(rect(el), screen)) issues.push('没有铺满视口')
    }
    for (const el of panel.querySelectorAll(
        '.guardhall,.hall-head,.hall-book,.roster-choices,.hall-stage,.dossier,.noble-content,.noble-tabs,.rank-list,.frame-grid'
    )) {
        if (el.scrollWidth > el.clientWidth+1) issues.push([el.className, '横向裁切', el.scrollWidth, el.clientWidth])
        if (!el.matches('.dossier,.noble-content,.rank-list') && el.scrollHeight > el.clientHeight+1)
            issues.push([el.className, '纵向裁切', el.scrollHeight, el.clientHeight])
    }
    const art = panel.querySelector('.standee')
    const book = rect(panel.querySelector('.hall-book'))
    if (art && (!inside(rect(art), screen) || (rect(art).right > book.left+1 && rect(art).bottom > book.top+1)))
        issues.push('立绘与书页重叠或超出屏幕')
    const names = [...panel.querySelectorAll('.pick-leader > span:last-child')].map(rect)
    if (names.some((name,i) => i && name.left < names[i-1].right)) issues.push('相邻英雄名互相遮挡')
    const controls = []
    for (const b of panel.querySelectorAll('button,input')) {
        const r = rect(b)
        const label = b.dataset.act || b.id
        if (Math.min(r.height,r.width) < 43.9) issues.push([label,'触点不足',r.width,r.height])
        const scroller = b.closest('.noble-content,.dossier')
        if (scroller && !inside(r, rect(scroller))) continue
        if (!inside(r,screen)) issues.push([label,'屏外'])
        if (!b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))) issues.push([label,'中心被挡'])
        for (const [other,s] of controls) {
            if (Math.min(r.right,s.right) - Math.max(r.left,s.left) > 1 &&
                Math.min(r.bottom,s.bottom) - Math.max(r.top,s.top) > 1) issues.push([label,other,'相交'])
        }
        controls.push([label,r])
    }
    return issues
}"""


def read_to_gift(game: Meadow):
    dossier = game.find(".dossier")
    dossier.press("End")
    expect(game.find(".gift-hint")).to_be_in_viewport(ratio=1)
    game.page.wait_for_function("""() => {
        const p = document.querySelector('.dossier')
        return p.scrollHeight - p.clientHeight - p.scrollTop <= 1
    }""")
    return dossier.evaluate("p => p.scrollTop")


def exercise(game: Meadow, out: Path, size: str):
    page, find, click = game.page, game.find, game.click
    panel = find("#panel")

    def saved():
        expect(panel).not_to_have_attribute("aria-busy", "true")
        return page.evaluate("JSON.parse(localStorage.getItem('project10086.camp'))") or {}

    def check(label: str, scene="heroes"):
        expect(panel).to_have_attribute("data-page", scene)
        expect(panel).not_to_have_attribute("aria-busy", "true")
        problems = panel.evaluate(LAYOUT)
        page.screenshot(path=out / f"{size}-{label}.png", scale="css", animations="disabled")
        assert not problems, (size, label, problems)

    def growth(tab: str):
        click(TAB.format(tab))
        expect(find(TAB.format(tab))).to_have_attribute("aria-pressed", "true")
        expect(find("#panel .nobles")).to_have_attribute("data-tab", tab)

    def back_to_king():
        expect(find(".roster")).to_have_attribute("data-hero", "king")
        expect(find(PICK.format("king"))).to_have_attribute("aria-pressed", "true")
        expect(find(GROWTH)).to_be_focused()
        expect(find(PICK.format("xu"))).to_have_attribute("aria-label", "徐教授，出战中")

    expect(find(".home [data-act=nobles]")).to_have_count(0)
    click(DOOR)
    expect(find(".roster")).to_have_attribute("data-hero", "guo")
    expect(find(".pick-leader")).to_have_count(4)
    expect(find(".guard-progress li")).to_have_count(10)
    expect(find(".guard-progress [data-won=true]")).to_have_count(0)
    expect(find(GROWTH)).to_contain_text("V0")
    expect(find(GROWTH)).to_contain_text("星露 0")
    expect(find(GROWTH + " .unread")).to_have_count(0)
    expect(find(BOOK)).to_have_count(0)
    page.wait_for_load_state("networkidle")
    check("guo")
    find(".dossier").press("End")
    expect(find(".guard-progress li").last).to_be_in_viewport(ratio=1)
    for hero, attack, special in (("guo", "蛋壳弹", "金蛋弹退"), ("wei", "咸鱼拍", "摸鱼时间"),
                                  ("xu", "粉笔头", "粉笔划重点")):
        click(PICK.format(hero))
        expect(find(".dossier")).to_contain_text(attack)
        expect(find(".dossier")).to_contain_text(special)
        rules = find(".guard-rules")
        expect(rules).not_to_have_attribute("open", "")
        click(".guard-rules summary")
        expect(rules).to_contain_text("双生菇")
        expect(rules).to_contain_text("英雄暂停普攻和大招")
        click(".guard-rules summary")
        expect(find(".dossier")).to_contain_text("冷却 24 秒")
    assert not saved(), "仅查看英雄写入了小队档案"
    click(EQUIP)
    expect(find(".squad-note[data-equipped]")).to_have_text("徐教授将守在终点")
    expect(find("#panel [data-act=leader-play]")).to_have_text("开始守护")
    before = saved()
    assert before["hero"] == "xu"
    check("equipped")
    click(PICK.format("king"))
    expect(find(".squad-note[data-equipped]")).to_have_count(0)
    expect(find(EQUIP)).to_have_count(0)
    expect(find(".roster [data-act=festival]")).to_have_text("看首礼")
    expect(find(".dossier")).to_contain_text("M14 步枪")
    expect(find(".dossier")).to_contain_text("全场单发 160")
    expect(find(".dossier")).to_contain_text("实际扣除")
    check("king")
    click(BOOK)
    expect(find(".hero-story")).to_have_attribute("data-page", "0")
    page.keyboard.press("Escape")
    expect(find(BOOK)).to_be_focused()
    assert saved() == before

    scroll = read_to_gift(game)
    click(GROWTH)
    expect(find(".rank-list .here")).to_contain_text("V0")
    expect(find(".noble-tabs button")).to_have_count(4)
    check("rank", "nobles")
    growth("noble-card")
    click("#panel [data-act=card-open]")
    expect(find(TAB.format("noble-card") + " .unread")).to_have_count(1)
    expect(find("#panel [data-act=card-claim]")).to_be_in_viewport(ratio=1)
    check("card", "nobles")
    click(BACK)
    back_to_king()
    assert abs(find(".dossier").evaluate("p => p.scrollTop") - scroll) <= 1, "返回后丢失手册阅读位置"
    expect(find(GROWTH + " .unread")).to_have_count(1)
    click(GROWTH)
    growth("noble-card")
    click("#panel [data-act=card-claim]")
    expect(find(".dew b")).to_have_text("1")
    expect(find(TAB.format("noble-card") + " .unread")).to_have_count(0)
    growth("noble-code")
    before = saved()
    find("#noble-code").fill("YADENG-V1")
    click("#panel [data-act=code-apply]")
    expect(find("#panel [role=status]")).to_have_text("兑换码无效")
    assert saved() == before
    check("code", "nobles")
    find("#noble-code").fill("YADENG-V10")
    find("#noble-code").press("Enter")
    expect(find("#panel-title")).to_contain_text("贵族 V10")
    expect(find(".rank-list .here")).to_contain_text("V10")
    assert not saved()["firstGift"]
    growth("noble-frames")
    expect(find(".frame-card")).to_have_count(8)
    check("frames", "nobles")
    dawn = ".frame-card[data-frame=dawn]"
    click(dawn)
    expect(find(".buy")).to_be_visible()
    assert saved()["dew"] == 11
    click(".buy [data-act=noble-frames]")
    assert saved()["dew"] == 11
    click(dawn)
    click(".buy [data-act=frame-confirm]")
    expect(find(dawn)).to_have_attribute("aria-pressed", "true")
    assert saved()["dew"] == 5
    page.keyboard.press("Escape")
    back_to_king()
    expect(find(GROWTH)).to_contain_text("V10")
    expect(find(GROWTH)).to_contain_text("星露 5")
    expect(find(GROWTH + " .unread")).to_have_count(0)
    check("return")
    click(BACK)
    expect(panel).to_be_hidden()
    expect(find(DOOR)).to_be_focused()
    expect(find(DOOR)).to_have_attribute("data-hero", "xu")
    expect(find(".player-card")).to_have_attribute("data-frame", "dawn")


def read_during_refresh(game: Meadow, peer: Meadow):
    # 甲页读到未招募英雄册页底部。乙页首次拆信，甲页未读数变化后再检查阅读位置。
    find, page = game.find, game.page
    mail = ".home [data-act=bulletin]"
    unread = find(mail).get_attribute("aria-label")
    assert unread and "未读" in unread
    game.click(PICK.format("king"))
    top = read_to_gift(game)
    assert top > 0, "小屏应有可滚动的英雄册页"
    expect(find(".dossier")).to_be_focused()
    peer.page.bring_to_front()
    peer.click(BACK)
    peer.click(mail)
    letter = '.mail-list [data-act=letter-open][data-letter="star-crown"]'
    expect(peer.find(letter)).to_have_attribute("data-read", "false")
    peer.click(letter)
    page.bring_to_front()
    expect(find(mail)).not_to_have_attribute("aria-label", unread)
    expect(find(PICK.format("king"))).to_have_attribute("aria-pressed", "true")
    expect(find(".dossier")).to_be_focused()
    assert abs(find(".dossier").evaluate("p => p.scrollTop") - top) <= 1, "别页拆信后册页跳回顶部"

    # 乙页招募时保留甲页传记焦点，再换人时焦点跟随已变成「开始守护」的主按钮。
    find(BOOK).focus()
    peer.page.bring_to_front()
    peer.click(".bulletin [data-act=festival]")
    peer.click(".poster [data-act=first-gift]")
    peer.click("#panel [data-act=charge-confirm]")
    expect(peer.find(".coronated")).to_be_visible()
    page.bring_to_front()
    expect(find(EQUIP)).to_have_text("出战")
    expect(find(BOOK)).to_be_focused()
    find(EQUIP).focus()
    peer.page.bring_to_front()
    peer.click(".coronated [data-act=king-equip]")
    page.bring_to_front()
    expect(find(PICK.format("king"))).to_have_attribute("aria-label", "魔王郭，出战中")
    expect(find("#panel [data-act=leader-play]")).to_be_focused()
    expect(find(".squad-note[data-equipped]")).to_have_count(0)


def second_page(game: Meadow):
    # 第二页只改名片框时，保留刚换人的确认。第二页再换英雄，刷新出战勾并保留当前浏览对象。
    click, find = game.click, game.find
    click(DOOR)
    click(PICK.format("wei"))
    click(EQUIP)
    note = find(".squad-note[data-equipped]")
    expect(note).to_have_text("摸鱼伟将守在终点")
    find(GROWTH).focus()
    other = game.page.context.new_page()
    try:
        other.goto(ORIGIN, wait_until="networkidle")
        peer = Meadow(other, game.touch)
        peer.click(DOOR)
        peer.click(GROWTH)
        peer.click(TAB.format("noble-frames"))
        peer.click(".frame-card[data-frame=plain]")
        game.page.bring_to_front()
        expect(find(".home .player-card")).to_have_attribute("data-frame", "plain")
        expect(note).to_have_text("摸鱼伟将守在终点")
        expect(find(GROWTH)).to_be_focused()
        find(PICK.format("guo")).focus()
        other.bring_to_front()
        peer.click(BACK)
        peer.click(PICK.format("xu"))
        peer.click(EQUIP)
        game.page.bring_to_front()
        expect(find(PICK.format("xu"))).to_have_attribute("aria-label", "徐教授，出战中")
        expect(find(PICK.format("wei"))).to_have_attribute("aria-pressed", "true")
        expect(find(PICK.format("guo"))).to_be_focused()
        expect(find(EQUIP)).to_have_text("出战")
        expect(note).to_have_count(0)
        if game.touch:
            read_during_refresh(game, peer)
    finally:
        other.close()


def visit(browser: Browser, files: dict[str, bytes], out: Path, width: int, height: int):
    size = f"{width}x{height}"
    touch = width < 1000
    errors, requests = [], set()

    def serve(route: Route):
        request = route.request
        name = request.url.removeprefix(ORIGIN).split("?", 1)[0] or "index.html"
        if request.url.startswith(ORIGIN) and request.method == "GET" and name in files:
            requests.add(name)
            return route.fulfill(body=files[name], content_type=MIME[Path(name).suffix])
        errors.append("非预期资源请求 " + (name if request.url.startswith(ORIGIN) else "站外"))
        route.abort()

    with browser.new_context(
        viewport={"width": width, "height": height}, has_touch=touch, reduced_motion="reduce",
        is_mobile=touch and browser.browser_type.name != "firefox", service_workers="block",
        device_scale_factor=2 if touch else 1,
    ) as context:
        context.route("**/*", serve)
        context.add_init_script("Object.defineProperty(window, 'AudioContext', {value: undefined})")
        page = context.new_page()
        page.clock.set_fixed_time(datetime(2026, 12, 30, 4, tzinfo=timezone.utc))
        context.on("weberror", lambda _: errors.append("脚本异常"))
        context.set_default_timeout(5000)
        try:
            page.goto(ORIGIN, wait_until="networkidle")
            expect(page.locator(DOOR)).to_be_visible()
            assert "art/lodge.webp" not in requests, "营地提前请求了树屋"
            game = Meadow(page, touch)
            exercise(game, out, size)
            if (width, height) in ((1366, 768), (320, 320)):
                second_page(game)
            missing = {"art/lodge.webp", "art/guardians.webp"} - requests
            assert not missing, (missing, errors)
            assert not errors, errors
        except Exception:
            page.screenshot(path=out / f"{size}-failure.png", scale="css", animations="disabled")
            raise


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    parser.add_argument("--engine", choices=("chromium", "webkit", "firefox"), default="chromium")
    parser.add_argument("--sizes", nargs="+")
    args = parser.parse_args()
    targets = [(w, h) for w, h in SIZES if not args.sizes or f"{w}x{h}" in args.sizes]
    if not __debug__ or not targets or (args.sizes and len(targets) != len(set(args.sizes))):
        parser.error("请开启 Python 断言并使用预设视口尺寸")
    assets, info = bundle(args.dist.resolve())
    output = ROOT / "test-results" / "rc090" / "guardhall" / args.engine
    output.mkdir(parents=True, exist_ok=True)
    failures = []
    flags = ["--mute-audio", "--disable-background-networking"] if args.engine == "chromium" else []
    with sync_playwright() as driver, getattr(driver, args.engine).launch(headless=True, args=flags) as engine:
        print(args.engine, engine.version, info["sha256"][:16])
        for w, h in targets:
            try:
                visit(engine, assets, output, w, h)
                print(f"{w}x{h} 小队、传记、成长四页及返回通过")
            except Exception as error:
                failures.append([f"{w}x{h}", type(error).__name__, str(error)[:440]])
                print(failures[-1])
    (output / "issues.json").write_text(json.dumps(failures, ensure_ascii=False, indent=2), encoding="utf-8")
    if failures:
        raise SystemExit(f"{len(failures)} / {len(targets)} 个视口未通过")
