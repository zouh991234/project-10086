"""营地背景的预载边界、加载中转屏和回营。python -B tests/browser/camp_load.py [--dist dist] [--engine chromium]"""

import argparse
import sys
from pathlib import Path
from unittest.mock import patch

import play
from nobility import BULLETIN, GIFT_LETTER, LETTER_BACK, Camp
from playwright.sync_api import Browser, Page, Route, expect, sync_playwright

WIDE = (844, 390)
TALL = (390, 844)
START = ".home [data-act=start]"

# 在玩家第一次能看见主按钮时取样，避免等旧背景显示后再换图也能通过。
FIRST_CAMP = """
(() => {
  function sample() {
    const error = document.querySelector('#ui .loading[role=alert]')
    if (error) {
      window.firstCamp = {error: error.innerText}
      return
    }
    const start = document.querySelector('.home [data-act=start]:enabled')
    if (start?.getClientRects().length && +getComputedStyle(start.closest('.home')).opacity > 0) {
      const cover = getComputedStyle(document.querySelector('#cover')).backgroundImage
      const loaded = performance.getEntriesByType('resource')
        .some(entry => entry.responseEnd && entry.decodedBodySize && cover === 'url("' + entry.name + '")')
      window.firstCamp = {cover, loaded}
      return
    }
    requestAnimationFrame(sample)
  }
  requestAnimationFrame(sample)
})()
"""


def rotate(page: Page, size: tuple[int, int]) -> None:
    # 让浏览器派发真实的 resize 后再放行旧方向响应。
    page.evaluate("window.addEventListener('resize', () => window.turned = true, {once: true})")
    page.set_viewport_size({"width": size[0], "height": size[1]})
    page.wait_for_function("window.turned === true")
    page.evaluate("window.turned = false")


def check(browser: Browser, url: str, size: tuple[int, int], expected: str, mode: str) -> None:
    backgrounds = {f"{url}art/{name}.webp": name for name in ("haven", "portrait")}
    held: list[Route] = []
    requests: list[str] = []
    errors: list[str] = []
    slow = mode in ("原地重取", "继续等图")
    delayed = slow or mode in ("迟到", "失效", "重试")
    original = "haven" if size == WIDE else "portrait"

    def local_only(route: Route) -> None:
        request = route.request
        if request.method != "GET" or not request.url.startswith(url):
            errors.append("出现非本机构建请求")
            return route.abort()
        address, _, query = request.url.partition("?")
        name = backgrounds.get(address)
        if name and query and (mode != "原地重取" or query != "retry=1"):
            errors.append(f"意外背景参数 {query}")
        if name:
            requests.append(name)
            if delayed and name == original and not held:
                held.append(route)
                return
        route.continue_()

    with browser.new_context(
        viewport={"width": size[0], "height": size[1]}, service_workers="block", reduced_motion="reduce",
    ) as context:
        context.set_default_timeout(7500)
        context.route("**/*", local_only)
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script(FIRST_CAMP)
        page.goto(url, wait_until="domcontentloaded")
        if slow:
            retry = page.locator("[data-act=retry-art]")
            expect(retry).to_be_hidden()
            expect(retry).to_be_visible(timeout=11000)
            assert held and requests == [original], "网络慢时不应自动重发"
            assert page.evaluate("performance.getEntriesByType('navigation').length") == 1
            page.evaluate("window.sameCamp = true")
            if mode == "继续等图":
                held[0].continue_()
            else:
                retry.click()
                expect(page.locator(START)).to_be_visible()
                held[0].abort()
            expect(retry).to_have_count(0)
            assert page.evaluate("window.sameCamp") is True, "应仅补齐图片，不刷新整个页面"
        elif delayed:
            assert held and requests == [original], f"未能暂停原方向背景，请求了 {requests}"
            expect(page.locator("#ui .loading[role=status]")).to_be_visible()
            if mode != "重试":
                rotate(page, TALL if size == WIDE else WIDE)
            if mode == "迟到":
                held[0].continue_()
            else:
                held[0].fulfill(status=503, body="", headers={"Cache-Control": "no-store"})
            if mode == "重试":
                expect(page.locator("#ui [role=alert]")).to_contain_text(f"无法载入插画 {original}")
                page.locator("[data-act=reload]").click()
                expect(page.locator(START)).to_be_visible()

        first = page.wait_for_function("window.firstCamp").json_value()
        assert not first.get("error"), first.get("error")
        suffix = "?retry=1" if mode == "原地重取" else ""
        assert first["cover"] == f'url("{url}art/{expected}.webp{suffix}")' and first["loaded"], (
            f"主按钮出现时应已载入 {expected}，实测 {first}"
        )
        expect(page.locator(START)).to_be_visible()
        page.wait_for_load_state("load")
        wanted = [original, expected] if delayed and mode != "继续等图" else [expected]
        assert requests == wanted, f"实际背景请求 {requests}"

        if mode == "原地重取":
            rotate(page, TALL)
            expect(page.locator("#cover")).to_have_css("background-image", f'url("{url}art/portrait.webp")')
            rotate(page, WIDE)
            expect(page.locator("#cover")).to_have_css("background-image", f'url("{url}art/haven.webp?retry=1")')
        if mode == "回营":
            game = play.Meadow(page, False)
            rotate(page, TALL)
            expect(page.locator("#cover")).to_have_css("background-image", f'url("{url}art/portrait.webp")')
            page.wait_for_function(
                "url => performance.getEntriesByName(url).some(e => e.decodedBodySize > 0)",
                arg=f"{url}art/portrait.webp",
            )
            game.click(START)
            expect(page.locator("#location")).to_have_text("晴风草甸")
            rotate(page, WIDE)
            game.leave()
            expect(page.locator(START)).to_be_visible()
            expect(page.locator("#cover")).to_have_css("background-image", f'url("{url}art/haven.webp")')
        assert not errors, errors


def held_turn(browser: Browser, url: str) -> None:
    # 横图和它的第一次重试都挂住。竖屏仍可进营地，转回后不能显示空底。
    original = url + "art/haven.webp"
    replacement = original + "?retry=1"
    held: list[Route] = []
    with browser.new_context(
        viewport={"width": WIDE[0], "height": WIDE[1]}, service_workers="block", reduced_motion="reduce",
    ) as context:
        context.set_default_timeout(7500)
        context.route(original + "*", lambda route: held.append(route))
        page = context.new_page()
        page.goto(url, wait_until="domcontentloaded")
        retry = page.locator("[data-act=retry-art]")
        expect(retry).to_be_visible(timeout=11000)
        with page.expect_request(replacement):
            retry.click()
        rotate(page, TALL)
        expect(page.locator(START)).to_be_visible()
        portrait = f'url("{url}art/portrait.webp")'
        expect(page.locator("#cover")).to_have_css("background-image", portrait)
        rotate(page, WIDE)
        page.evaluate("() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")
        expect(page.locator("#cover")).to_have_css("background-image", portrait)
        assert [r.request.url for r in held] == [original, replacement]
        held[1].continue_()
        expect(page.locator("#cover")).to_have_css("background-image", f'url("{replacement}")')
        held[0].abort()
        expect(page.locator(START)).to_be_enabled()
        print("通过 旧图和重取同时挂起，转回横屏保留竖屏原画，重取完成后恢复横图")


def failed_camp_with_peer(browser: Browser, url: str) -> None:
    # 甲页的必需图失败后，乙页只写小队信息。甲页不能未经补图就跳过错误页。
    with browser.new_context(viewport={"width": 844, "height": 390}, service_workers="block") as ctx:
        failed = ctx.new_page()
        failed.route(url + "art/haven.webp", lambda route: route.fulfill(
            status=503, body="", headers={"Cache-Control": "no-store"},
        ))
        failed.goto(url, wait_until="domcontentloaded")
        reload = failed.locator("[data-act=reload]")
        expect(reload).to_be_visible()
        failed.evaluate("""() => addEventListener('storage', event => {
          if (event.key === 'project10086.camp') window.otherCampWrite = true
        })""")
        with ctx.new_page() as peer:
            peer.goto(url, wait_until="domcontentloaded")
            game = Camp(peer, False)
            game.open_gift_letter()
            game.saved(noticeRead=True, revision=1, firstGift=False, points=0, dew=0)
            game.click(LETTER_BACK)
            expect(game.find(GIFT_LETTER)).to_be_focused()
            expect(game.find(GIFT_LETTER)).to_have_attribute("data-read", "true")
            failed.wait_for_function("window.otherCampWrite", polling=25)
            expect(failed.locator("#ui [role=alert]")).to_contain_text("无法载入插画 haven")
            expect(reload).to_be_visible()
            expect(failed.locator(START)).to_have_count(0)
        failed.unroute(url + "art/haven.webp")
        reload.click()
        expect(failed.locator(START)).to_be_visible()
        expect(failed.locator('#cover')).to_have_css("background-image", f'url("{url}art/haven.webp")')
        expect(failed.locator(BULLETIN + " .unread")).to_be_visible()
        failed.locator(BULLETIN).click()
        expect(failed.locator(GIFT_LETTER)).to_have_attribute("data-read", "true")
        expect(failed.locator(".mail-list [data-read=true]")).to_have_count(1)
        print("通过 营地插画失败时另一页读公告，保留重新加载按钮，补图后可进入")


def run(browser: Browser, url: str) -> None:
    cases = [
        ((1000, 1100), "haven", "边界"),
        ((999, 1100), "portrait", "边界"),
        ((1001, 1100), "haven", "边界"),
        ((1000, 1099), "haven", "边界"),
        ((1000, 1101), "portrait", "边界"),
        (WIDE, "portrait", "迟到"),
        (TALL, "haven", "迟到"),
        (WIDE, "portrait", "失效"),
        (TALL, "haven", "失效"),
        (WIDE, "haven", "重试"),
        (WIDE, "haven", "回营"),
        (WIDE, "haven", "原地重取"),
        (TALL, "portrait", "继续等图"),
    ]
    failed = 0
    for size, expected, mode in cases:
        label = f"{size[0]}×{size[1]} {mode} → {expected}"
        try:
            check(browser, url, size, expected, mode)
        except AssertionError as error:
            failed += 1
            print("失败", label, error)
        else:
            print("通过", label)
    if failed:
        raise AssertionError(f"{failed}/{len(cases)} 项营地背景检查失败")
    failed_camp_with_peer(browser, url)
    held_turn(browser, url)


def main() -> None:
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
        sys.stderr.reconfigure(encoding="utf-8")
    if not __debug__:
        raise SystemExit("请开启 Python 断言")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=play.DIST, help="普通 Web 构建目录")
    parser.add_argument("--engine", choices=("chromium", "firefox", "webkit"), default="chromium")
    args = parser.parse_args()
    dist = args.dist.resolve()
    with patch.object(play, "DIST", dist), play.serve_build() as url, sync_playwright() as driver:
        options = {"args": ["--disable-background-networking", "--mute-audio"]} if args.engine == "chromium" else {}
        with getattr(driver, args.engine).launch(headless=True, **options) as browser:
            print(f"{args.engine} {browser.version}，本机隔离游客，原生帧")
            run(browser, url)


if __name__ == "__main__":
    main()
