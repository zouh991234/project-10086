"""图鉴首开、连续断网、关闭后的迟到结果与原断点。全部请求由本地构建应答。"""

import argparse
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import Browser, Route, expect, sync_playwright

from fieldbook import BOOK, GUIDE, ORIGIN, entry, guest, tab
from play import DIST

RETRY = "#panel [data-act=guide]"
LOADING = "#panel .book-loading"


def exercise(browser: Browser, root: Path, ext: str, mode: str, version: int = 4) -> None:
    state, raw = guest(version)
    with browser.new_context(
        viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True,
        storage_state=state, service_workers="block", reduced_motion="reduce",
    ) as context:
        pending: list[Route] = []
        errors = []
        seen = []
        block = True

        def respond(route: Route) -> None:
            request = route.request
            name = urlsplit(request.url).path.lstrip("/") or "index.html"
            path = (root / name).resolve()
            if (request.method != "GET" or not request.url.startswith(ORIGIN + "/")
                    or not path.is_relative_to(root) or not path.is_file()):
                errors.append(f"意外请求 {name}")
                return route.abort()
            seen.append(name)
            if block and name.startswith("assets/fieldbook-") and name.endswith("." + ext):
                pending.append(route)
                return
            route.fulfill(path=path)

        context.route("**/*", respond)
        page = context.new_page()
        page.set_default_timeout(6000)
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.add_init_script("""
          window.AudioContext = window.webkitAudioContext = undefined
          window.rejected = 0
          addEventListener('unhandledrejection', () => window.rejected++)
        """)
        page.goto(ORIGIN + "/", wait_until="networkidle")
        expect(page.locator(".home [data-act=start]")).to_contain_text("继续第 1 波")
        assert not any(key.startswith("assets/fieldbook-") for key in seen)
        find = page.locator
        for index in range(2 if mode == "retry" else 1):
            with page.expect_request(lambda req: "assets/fieldbook-" in req.url and
                                     urlsplit(req.url).path.endswith("." + ext)):
                find(GUIDE if not index else RETRY).tap()
            expect(find(LOADING)).to_be_visible()
            assert len(pending) == 1
            if mode == "slow":
                retry_slow = find(LOADING + " [data-act=retry-book]")
                expect(retry_slow).to_be_hidden()
                expect(retry_slow).to_be_visible(timeout=11000)
                block = False
                retry_slow.tap()
                expect(find(BOOK + " .fb-top")).to_have_css("display", "grid")
                assert seen.count(urlsplit(pending[0].request.url).path.lstrip("/")) == 2
                # 原请求在新书已打开后失败，必须留在当前页，不得退回重试页。
                pending.pop().abort()
                break
            if mode != "retry":
                find(LOADING + " [data-act=close]").tap()
                expect(find(GUIDE)).to_be_focused()
                find(".home [data-act=bulletin]").tap()
                expect(find(".mail-list")).to_be_visible()
            route = pending.pop()
            if mode == "late-success":
                route.fulfill(path=root / urlsplit(route.request.url).path.lstrip("/"))
            elif index:
                route.fulfill(status=503, body="", headers={"Cache-Control": "no-store"})
            else:
                route.abort()
            if mode == "retry":
                expect(find(RETRY)).to_be_visible()
                expect(find(BOOK)).to_have_count(0)
            else:
                page.wait_for_load_state("networkidle")
                expect(find(".mail-list")).to_be_visible()
                find(".letters [data-act=close]").tap()
                expect(find(".home [data-act=bulletin]")).to_be_focused()
        block = False
        if mode != "slow":
            find(RETRY if mode == "retry" else GUIDE).tap()
        expect(find(BOOK + " .fb-top")).to_have_css("display", "grid")
        find(tab("enemies")).tap()
        find(entry("enemies", "moth")).tap()
        find(entry("stages", "sanctum")).tap()
        expect(find("[data-act=fb-wave][aria-pressed=true]")).to_have_text("10")
        assert seen.count("index.html") == 1, "重试不应重载游戏"
        assert page.evaluate("localStorage.getItem('project10086.run')") == raw
        assert not page.evaluate("window.rejected") and not errors, errors
        assert not pending
        print(ext, mode, f"第十波可查，v{version} 断点未改")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    args = parser.parse_args()
    with sync_playwright() as driver, driver.chromium.launch(headless=True, args=["--mute-audio"]) as chromium:
        print("Chromium", chromium.version)
        for suffix in ("js", "css"):
            for scenario in ("retry", "late-success", "late-failure", "slow"):
                exercise(chromium, args.dist.resolve(strict=True), suffix, scenario)
            exercise(chromium, args.dist.resolve(strict=True), suffix, "retry", 5)
