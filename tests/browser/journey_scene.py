"""传入已构建的 Web 根目录，离线检查逐关预览、转屏、挑战推荐和直达战场。"""

import argparse
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import Page, Route, expect, sync_playwright

from journey import CHAPTER, LAYOUT, SIZES, seed

ORIGIN = "https://journey.test/"
SCREENS = [*SIZES, (480, 320), (519, 320), (575, 715), (320, 1000), (2560, 1080)]
GUIDE_LAYOUT = """
() => {
  const errors = []
  const box = el => el.getBoundingClientRect()
  const board = box(document.querySelector('.stage-guide'))
  const text = document.querySelector('.guide-readout')
  if (text.scrollWidth > text.clientWidth + 1 || box(text).bottom > board.bottom || box(text).top < board.top)
    errors.push('路牌文案溢出')
  for (const turn of document.querySelectorAll('.stage-guide button')) {
    const r = box(turn)
    if (r.width < 44 || r.height < 44 || !turn.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))
      errors.push(['预览键触点', turn.ariaLabel])
  }
  for (const el of document.querySelectorAll('.waypoint, .waypoint strong, .station .stars, .trials-link, .close')) {
    const r = box(el)
    if (Math.min(board.right, r.right) - Math.max(board.left, r.left) > 1 &&
        Math.min(board.bottom, r.bottom) - Math.max(board.top, r.top) > 1)
      errors.push(['路牌遮挡', el.className, el.closest('.waypoint')?.dataset.index])
  }
  return errors
}
"""


def check_preview(page: Page) -> None:
    board = page.locator(".guide-readout")
    page.set_viewport_size({"width": 320, "height": 568})
    expect(board).to_contain_text("3 号台建豆荚连射")
    expect(page.locator(".waypoint:disabled")).to_have_count(9)
    # 从草甸向前翻可看章末地形，不能顺势打开锁住的关。
    page.locator('[data-turn="-1"]').tap()
    expect(board).to_contain_text("过第 9 关解锁")
    expect(board).to_contain_text("月冠蛾王 飞行 物抗 20%")
    expect(board.locator("polyline")).to_have_count(3)
    expect(board.locator(".incoming")).to_have_count(1)
    page.locator('[data-turn="-1"]').press("Enter")
    expect(board).to_contain_text("露珠医 飞行 魔抗 30%")
    expect(board.locator(".incoming")).to_have_count(2)
    expect(page.locator(".waypoint.inspecting")).to_have_attribute("data-index", "8")
    page.locator('[data-turn="1"]').press("Space")
    expect(board).to_contain_text("星灯古树")
    page.locator('[data-turn="1"]').tap()
    expect(board).to_contain_text("晴风草甸")
    expect(page.locator(".waypoint.current")).to_have_attribute("data-index", "0")
    expect(page.locator(".waypoint:disabled")).to_have_count(9)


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
        board = page.locator(".guide-readout")
        expect(board).to_contain_text(f"第 {expected + 1} 关")
        if passed == 5:
            expect(board).to_contain_text("第 3 波 · 露珠医 飞行 魔抗 30%")
            expect(board).to_contain_text("豆荚连射")
        if passed == len(CHAPTER["stages"]):
            expect(board).to_contain_text("差 1 星")
        for width, height in SCREENS:
            page.set_viewport_size({"width": width, "height": height})
            page.wait_for_function("""width => {
              const image = document.querySelector('.journey-paint img')
              return image.complete && image.naturalWidth === width
            }""", arg=941 if width * 11 <= height * 10 else 1672, polling=30)
            failures = page.evaluate(LAYOUT) + page.evaluate(GUIDE_LAYOUT)
            assert not failures, (passed, width, height, failures)
            assert page.evaluate("""() => {
              const scene = document.querySelector('.chapter-map').getBoundingClientRect()
              const image = document.querySelector('.journey-paint img')
              const rect = image.getBoundingClientRect()
              return scene.width === innerWidth && scene.height === innerHeight &&
                Math.abs(rect.width / rect.height - image.naturalWidth / image.naturalHeight) < .002
            }"""), (passed, width, height)
        expect(current).to_be_focused()
        if not passed:
            check_preview(page)
        if passed:
            page.set_viewport_size({"width": 320, "height": 320})
            page.locator(".trials-link").tap()
            action = page.locator(".trial [data-act=medal-play]").first
            expect(action).to_be_focused()
            expect(action).to_be_in_viewport(ratio=0.99)
            if passed > 1:
                page.locator(".trial-jump").tap()
                recommended = page.locator(".trial.recommended [data-act=medal-play]")
                expect(recommended).to_have_attribute("data-track", "quill-row")
                expect(recommended).to_be_focused()
                expect(recommended).to_be_in_viewport(ratio=0.99)
            page.keyboard.press("Escape")
            expect(page.locator(".trials-link")).to_be_focused()
        page.locator(".chapter-map .close[data-act=close]").tap()
        expect(page.locator(".home [data-act=levels]")).to_be_visible()
    page.set_viewport_size({"width": 390, "height": 844})
    page.locator(".home [data-act=levels]").tap()
    page.locator('.waypoint[data-index="5"] strong').tap()
    expect(page.locator("#location")).to_have_text("蓝伞夜径")
    expect(page.locator("#medal-watch")).to_be_hidden()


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
