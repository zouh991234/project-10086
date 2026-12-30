"""实点魔王郭传记、免费首礼与名片。python -B tests/browser/story.py --dist dist [--sizes 390x844]"""

import argparse
import json
import sys
from pathlib import Path

from festival import DEVICES
from nobility import BULLETIN, CLOSE, CONFIRM, GIFT_LETTER, HEROES, LETTER_BACK, Camp
from play import DIST, ROOT
from playwright.sync_api import Browser, Route, expect, sync_playwright
from startup import MIME, bundle

ORIGIN = "http://127.0.0.1/"
KING = "#panel [data-act=leader-pick][data-hero=king]"
BOOK = "#panel [data-act=hero-story]"
PREV = "#panel .story-prev"
NEXT = "#panel .story-page .squad-primary"
PAGES = [
    ("歪着戴才像我", "paper-crown", "黑板擦秃了一角。", "花心里藏着一颗星。"),
    ("少了一颗金蛋", "king", "栗栗和最后一盏灯还在桥那边。", "四个毛球齐刷刷地捂住耳朵。"),
    ("第二声枪响", "king-awm", "摸鱼伟的网兜。", "也有个软地方。"),
]

# 正文、读屏标签、图片替代文字和输入提示都面向玩家。不要扫描脚本或内部类名。
COPY = r"""host => {
    const words = [host.innerText]
    for (const el of host.querySelectorAll('[aria-label],[alt],[title],[placeholder]')) {
        for (const key of ['aria-label','alt','title','placeholder']) words.push(el.getAttribute(key))
    }
    return words.join(' ').match(/模拟|测试|试玩|调试|开发版|内测|公测|原型|演示版|\b(?:mock|demo|todo)\b/gi) || []
}"""

HIT = """button => {
    const b = button.getBoundingClientRect()
    const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)
    if (!button.contains(top)) return '中心被挡'
    if (b.left < -0.5 || b.top < -0.5 || b.right > innerWidth+0.5 || b.bottom > innerHeight+0.5) return '屏外'
    const minimum = 44
    if (Math.min(b.width,b.height) < minimum-0.1) return '触点不足 ' + [b.width,b.height].map(Math.round).join('x')
}"""

# 按浏览器实际断行核对左右边界。必要时滚到最后一行，正文和翻页区不能互相遮住。
READ = """(prose, end) => {
    const p = prose.getBoundingClientRect()
    const nav = prose.nextElementSibling.getBoundingClientRect()
    const errors = []
    if (p.bottom > nav.top+1 || p.height < 2*parseFloat(getComputedStyle(prose).lineHeight)) errors.push('正文区域不足')
    if (prose.scrollWidth > prose.clientWidth+1) errors.push('正文横向溢出')
    const lines = []
    for (const child of prose.children) {
        if (parseFloat(getComputedStyle(child).fontSize) < 13.99) errors.push('正文字号过小')
        const range = document.createRange()
        range.selectNodeContents(child)
        lines.push(...range.getClientRects())
    }
    if (lines.some(r => r.left < p.left-1 || r.right > p.right+1)) errors.push('文本被横向裁切')
    const row = end ? lines.at(-1) : lines[0]
    if (row.top < p.top-1 || row.bottom > p.bottom+1 ||
        !prose.contains(document.elementFromPoint(row.x+row.width/2,row.y+row.height/2))) {
        const bounds = [row.top, row.bottom, p.top, p.bottom, prose.scrollTop].map(Math.round)
        errors.push([end ? '末行不可读' : '首行不可读', '文字上下沿、阅读区上下沿、滚动量', ...bounds])
    }
    return errors
}"""


class Reader(Camp):
    def click(self, selector: str) -> None:
        button = self.find(selector)
        button.scroll_into_view_if_needed()
        issue = button.evaluate(HIT)
        assert not issue, (selector, issue)
        super().click(selector)

    def copy(self, host="#panel"):
        expect(self.find(host)).to_be_visible()
        words = self.find(host).evaluate(COPY)
        assert not words, (host, words)

    def swipe(self, prose):
        # 先以浏览器原生触摸事件从下向上滑，确认手指能滚动正文，再用 End 核对末行。
        box = prose.bounding_box()
        assert box
        cdp = self.page.context.new_cdp_session(self.page)
        try:
            for i in range(6):
                cdp.send("Input.dispatchTouchEvent", {
                    "type": "touchStart" if not i else "touchMove",
                    "touchPoints": [{"x": box["x"] + box["width"]/2, "y": box["y"] + box["height"]*(0.85-i*0.14)}],
                })
            cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            self.page.wait_for_function("document.querySelector('.story-prose').scrollTop > 0")
        finally:
            cdp.detach()

    def read(self, index: int, picture: Path | None = None):
        title, art, first, last = PAGES[index]
        sheet = self.find(".hero-story[data-hero=king]")
        expect(sheet).to_have_attribute("data-page", str(index))
        expect(self.find("#panel-title")).to_contain_text("纸冠上的星")
        expect(sheet.locator("nav span")).to_have_text(f"{index + 1} / 3")
        expect(sheet.locator("h3")).to_have_text(title)
        expect(self.find(PREV)).to_have_text("上页" if index else "返回")
        expect(self.find(NEXT)).to_have_text("读完" if index == 2 else "下页")
        paragraphs = sheet.locator(".story-prose p").all_inner_texts()
        assert len(paragraphs) == 2 and paragraphs[0].endswith(first) and paragraphs[1].endswith(last)
        image = sheet.locator(".story-plate img")
        expect(image).to_have_attribute("src", f"./art/{art}.webp")
        assert image.evaluate("""async img => {
            await img.decode()
            await document.fonts.ready
            return img.naturalWidth > 0 && img.naturalHeight > 0 && img.clientWidth && img.clientHeight && !!img.alt
        }""")
        self.copy()
        for control in (PREV, NEXT, CLOSE):
            issue = self.find(control).evaluate(HIT)
            assert not issue, (control, issue)
        prose = sheet.locator(".story-prose")
        expect(prose).to_be_focused()
        issues = prose.evaluate(READ, False)
        if picture:
            self.page.screenshot(path=picture, scale="css", animations="disabled")
        assert not issues, (title, issues)
        if prose.evaluate("p => p.scrollHeight > p.clientHeight+1"):
            if picture and self.touch and self.page.context.browser.browser_type.name == "chromium":
                self.swipe(prose)
            prose.press("End")
            self.page.wait_for_function("""() => {
                const p = document.querySelector('.story-prose')
                return p.scrollHeight - p.clientHeight - p.scrollTop <= 1
            }""")
            if picture:
                self.page.screenshot(path=picture.with_stem(picture.stem + "-end"), scale="css", animations="disabled")
        issues = prose.evaluate(READ, True)
        assert not issues, (title, issues)

    def free_offer(self, label: str):
        self.copy()
        expect(self.find(".gift-cost")).to_contain_text("无需付款")
        expect(self.find(".gift-cost strong")).to_have_text("¥0.00")
        expect(self.find(CONFIRM)).to_have_text(label)


def exercise(game: Reader, out: Path, size: str):
    page, click, find = game.page, game.click, game.find
    game.copy(".home")
    expect(find(".home [data-act=festival]")).to_have_text("免费英雄")
    assert not game.saved()
    click(HEROES)
    expect(find(BOOK)).to_have_count(0)
    click(KING)
    game.copy()
    expect(find(KING)).to_have_attribute("aria-label", "魔王郭，未招募")
    expect(find(".roster .hero-tag")).to_have_text("金色英雄")
    expect(find("#panel [data-act=leader-equip]")).to_have_count(0)
    click(BOOK)
    for index in range(3):
        if index:
            click(NEXT)
        game.read(index, out / f"{size}-page-{index+1}.png")
        if index == 1:
            click(PREV)
            game.read(0)
            click(NEXT)
            expect(find(".hero-story")).to_have_attribute("data-page", "1")
    click(NEXT)
    expect(find(KING)).to_have_attribute("aria-pressed", "true")
    expect(find(BOOK)).to_be_focused()
    click(BOOK)
    click(NEXT)
    page.keyboard.press("Escape")
    expect(find(KING)).to_have_attribute("aria-pressed", "true")
    expect(find(BOOK)).to_be_focused()
    click(CLOSE)
    expect(find(HEROES)).to_be_focused()
    assert not game.saved()

    game.open_gift_letter()
    game.copy()
    before = game.saved(noticeRead=True, firstGift=False, points=0, dew=0, revision=1)
    click(BOOK)
    game.read(0)
    click(PREV)
    expect(find(".bulletin .story-button")).to_be_focused()
    click(LETTER_BACK)
    expect(find(GIFT_LETTER)).to_be_focused()
    expect(find(GIFT_LETTER)).to_have_attribute("data-read", "true")
    click(GIFT_LETTER)
    expect(find(".bulletin .letter-text")).to_be_focused()
    click(".bulletin [data-act=festival]")
    game.copy()
    expect(find(".royal-reward button")).to_have_text("免费招募")
    click("#panel [data-act=first-gift]")
    game.free_offer("确认入队")
    click("#panel [data-act=charge-cancel]")
    expect(find("#panel [data-act=first-gift]")).to_be_visible()
    assert game.saved() == before
    click("#panel [data-act=first-gift]")
    click(CONFIRM)
    expect(find(".coronated")).to_be_visible()
    game.copy()
    claimed = game.saved(firstGift=True, hero="guo", points=6, dew=1)
    assert claimed["revision"] == before["revision"] + 1
    click("#panel [data-act=king-equip]")
    equipped = game.saved(hero="king", firstGift=True, points=6, dew=1, noticeRead=True)
    assert equipped["revision"] == claimed["revision"] + 1
    expect(find(KING)).to_have_attribute("aria-label", "魔王郭，出战中")
    click(BOOK)
    game.read(0)
    click(CLOSE)
    expect(find(BOOK)).to_be_focused()
    expect(find("#panel [data-act=leader-play]")).to_be_visible()
    click(CLOSE)
    expect(find(BULLETIN)).to_be_focused()
    page.reload(wait_until="networkidle")
    expect(find(HEROES)).to_have_attribute("data-hero", "king")
    expect(find(".home [data-act=festival]")).to_have_text("星冠降临")
    expect(find(BULLETIN + " .unread")).to_be_visible()
    click(HEROES)
    click(BOOK)
    game.read(0)
    page.keyboard.press("Escape")
    expect(find(KING)).to_have_attribute("aria-label", "魔王郭，出战中")
    expect(find(BOOK)).to_be_focused()
    game.leave_squad(1, 1)
    assert game.saved() == equipped

    game.panel()
    game.copy()
    expect(find(".rank-current h3")).to_have_text("成长值 6")
    click('#panel [data-act=noble-pay][data-amount="6"]')
    game.free_offer("免费领取")
    expect(find(".royal-prompt h3")).to_contain_text("贵族礼包")
    click(CONFIRM)
    game.saved(firstGift=True, hero="king", points=12, dew=1)
    game.copy()
    expect(find(".rank-current h3")).to_have_text("成长值 12")
    for tab in ("noble-card", "noble-frames", "noble-code"):
        click(f".noble-tabs [data-act={tab}]")
        game.copy()
        expect(find(f".noble-tabs [data-act={tab}]")).to_have_attribute("aria-pressed", "true")
    game.leave_growth(1, 1)
    expect(find(".home .player-card")).to_contain_text("我的名片")
    click(".home [data-act=account]")
    game.copy()
    expect(find(".account-name")).to_have_text("游客")
    click("#panel [data-act=privacy]")
    game.copy()
    expect(find(".privacy-text")).to_contain_text("不收集支付信息")
    click("#panel .middle[data-act=privacy-back]")
    expect(find(".account-name")).to_have_text("游客")


def visit(browser: Browser, files: dict[str, bytes], out: Path, width: int, height: int):
    size, touch = f"{width}x{height}", width < 1000
    errors = []

    def serve(route: Route):
        request = route.request
        name = request.url.removeprefix(ORIGIN).split("?", 1)[0] or "index.html"
        if request.url.startswith(ORIGIN) and request.method == "GET" and name in files:
            return route.fulfill(body=files[name], content_type=MIME[Path(name).suffix])
        errors.append("非预期请求")
        route.abort()

    with browser.new_context(
        viewport={"width": width, "height": height}, has_touch=touch, reduced_motion="reduce",
        is_mobile=touch and browser.browser_type.name != "firefox", service_workers="block",
    ) as context:
        context.route("**/*", serve)
        page = context.new_page()
        page.on("pageerror", lambda _: errors.append("脚本异常"))
        page.set_default_timeout(4500)
        try:
            page.goto(ORIGIN, wait_until="networkidle")
            exercise(Reader(page, touch), out, size)
            assert not errors, errors
        except Exception:
            page.screenshot(path=out / f"{size}-failure.png", scale="css", animations="disabled")
            raise


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    parser.add_argument("--sizes", nargs="*")
    parser.add_argument("--engine", choices=["chromium", "webkit", "firefox"], default="chromium")
    args = parser.parse_args()
    targets = [(w, h) for w, h in DEVICES if not args.sizes or f"{w}x{h}" in args.sizes]
    if not __debug__ or not targets or (args.sizes and len(targets) != len(set(args.sizes))):
        parser.error("请开启 Python 断言并使用预设视口尺寸")
    assets, info = bundle(args.dist.resolve())
    output = ROOT / "test-results" / "story" / args.dist.resolve().name / args.engine
    output.mkdir(parents=True, exist_ok=True)
    failures = []
    with sync_playwright() as driver, getattr(driver, args.engine).launch(headless=True) as browser:
        print(args.engine, browser.version, info["sha256"][:16])
        for w, h in targets:
            try:
                visit(browser, assets, output, w, h)
                print(f"{w}x{h} 三页传记、返回、免费首礼、出战重载、贵族与隐私文案通过")
            except Exception as error:
                failures.append([f"{w}x{h}", type(error).__name__, str(error)[:360]])
                print(failures[-1])
    (output / "issues.json").write_text(json.dumps(failures, ensure_ascii=False, indent=2), encoding="utf8")
    if failures:
        raise SystemExit(f"{len(failures)} / {len(targets)} 个视口未通过")
