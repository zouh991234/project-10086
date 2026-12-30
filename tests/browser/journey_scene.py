"""传入已构建的 Web 根目录，离线检查逐关推荐、转屏和挑战页返回。"""

import argparse
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import Page, Route, expect, sync_playwright

from journey import CHAPTER, LAYOUT, SIZES, seed

ORIGIN = "https://journey.test/"
SCREENS = [*SIZES, (519, 320), (575, 715), (320, 1000), (2560, 1080)]


def check_scene(page: Page) -> None:
    for passed in range(len(CHAPTER["stages"]) + 1):
        seed(page, passed, 2)
        page.locator(".home [data-act=levels]").tap()
        current = page.locator('.level.current[aria-current="step"]')
        # 全章两星后，从最早未满星关开始补星。
        expected = passed if passed < len(CHAPTER["stages"]) else 0
        expect(current).to_have_attribute("data-index", str(expected))
        expect(current).to_be_focused()
        expect(page.locator('[data-region="morning"]')).to_have_count(5)
        expect(page.locator('[data-region="moon"]')).to_have_count(5)
        expect(page.locator(".journey-stars b")).to_have_text(str(2 * passed))
        expect(page.locator(".trials-link")).to_have_count(int(passed > 0))
        for width, height in SCREENS:
            page.set_viewport_size({"width": width, "height": height})
            page.wait_for_function("""width => {
              const image = document.querySelector('.journey-paint img')
              return image.complete && image.naturalWidth === width
            }""", arg=941 if width * 11 <= height * 10 else 1672, polling=30)
            failures = page.evaluate(LAYOUT)
            assert not failures, (passed, width, height, failures)
            assert page.evaluate("""() => {
              const scene = document.querySelector('.chapter-map').getBoundingClientRect()
              const image = document.querySelector('.journey-paint img')
              const rect = image.getBoundingClientRect()
              return scene.width === innerWidth && scene.height === innerHeight &&
                Math.abs(rect.width / rect.height - image.naturalWidth / image.naturalHeight) < .002
            }"""), (passed, width, height)
        expect(current).to_be_focused()
        if passed:
            page.set_viewport_size({"width": 320, "height": 320})
            page.locator(".trials-link").tap()
            action = page.locator(".trial [data-act=medal-play]").first
            expect(action).to_be_focused()
            expect(action).to_be_in_viewport(ratio=0.99)
            page.keyboard.press("Escape")
            expect(page.locator(".trials-link")).to_be_focused()
        page.locator(".chapter-map .close[data-act=close]").tap()
        expect(page.locator(".home [data-act=levels]")).to_be_visible()


def run(build: Path) -> None:
    def serve(route: Route) -> None:
        request = route.request
        path = (build / (urlsplit(request.url).path.lstrip("/") or "index.html")).resolve()
        if request.method == "GET" and request.url.startswith(ORIGIN) and path.is_relative_to(build) and path.is_file():
            route.fulfill(path=path)
        else:
            route.abort()

    with sync_playwright() as driver, driver.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
        with browser.new_context(offline=True, has_touch=True, is_mobile=True,
                                 service_workers="block", reduced_motion="reduce") as context:
            context.route("**/*", serve)
            context.add_init_script("window.AudioContext = window.webkitAudioContext = undefined")
            page = context.new_page()
            page.goto(ORIGIN, wait_until="load")
            check_scene(page)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("build", type=Path)
    run(parser.parse_args().build.resolve(strict=True))
    print(f"从新档到全章两星，每个推荐位置均通过 {len(SCREENS)} 种视口检查")
