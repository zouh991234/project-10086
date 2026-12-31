"""构建 Web 后运行 python -B tests/browser/build_preview.py，检查建塔前连线和触控购买。"""

import argparse
import sys
from pathlib import Path
from urllib.parse import urlsplit

from play import DIST, FRAMES, ROOT, Meadow
from playwright.sync_api import Browser, Route, expect, sync_playwright

OUTPUT = ROOT / "test-results" / "preview-links"
URL = "http://build-preview.test/"
PROFILE = """
localStorage.setItem('project10086.profile', JSON.stringify({
  version: 2, taught: true,
  stars: {meadow:1, mill:1, brook:1, hive:1, falls:1, nocturne:1, grotto:1},
  settings: {music:false, sfx:false, musicVolume:.55, sfxVolume:.75}
}))
"""

# 从塔位按钮的屏幕中心向目标采样。避开两端的塔身，允许中间有蜜晶、星光或虚线间隔。
LINK_PIXELS = """
kind => {
  const canvas = document.querySelector('#world')
  const {width, height} = canvas
  const rect = canvas.getBoundingClientRect()
  const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data
  const center = i => {
    const r = document.querySelector('[data-site="' + i + '"]').getBoundingClientRect()
    return [(r.x + r.width / 2 - rect.x) * width / rect.width,
            (r.y + r.height / 2 - rect.y) * height / rect.height]
  }
  const [x, y] = center(4)
  const hits = (target, rgb) => {
    const [tx, ty] = center(target)
    let count = 0
    for (let i = 20; i < 80; i++) {
      const px = Math.floor(x + (tx - x) * i / 100)
      const py = Math.floor(y + (ty - y) * i / 100)
      const offset = (py * width + px) * 4
      if (rgb.every((v, j) => Math.abs(pixels[offset + j] - v) < 14)) count++
    }
    return count
  }
  const colors = kind === 'fan' ? {加速: hits(2, [168,255,235])}
                                : {点亮: hits(3, [255,245,130]), 余光: hits(0, [255,190,241])}
  return Object.values(colors).every(n => n >= 5) && colors
}
"""


def check(game: Meadow, kind: str, short: bool, label: str) -> None:
    page, find = game.page, game.find
    prefix = f"{label}-{kind}" + ("-short" if short else "")
    if kind == "fan":
        index, level, gold = 6, "晶芽石窟", 270
        setup = [(2, "volt", "电萤枝", 150)] if short else [(2, "pod", "豆荚连射", 90)]
        name, price, benefit = "风车苔", 140, "新增加速 1 座"
    else:
        index, level, gold = 7, "月莲环池", 335
        setup = [(3, "pod", "豆荚连射", 90), (0, "pod", "豆荚连射", 90)]
        name, price, benefit = "逐光盏", 155, "点亮 2 座 · 余光 1 座"

    page.goto(URL, wait_until="networkidle")
    game.click(".home [data-act=levels]")
    game.click(f'[data-act=stage][data-index="{index}"]')
    expect(find("#location")).to_have_text(level)
    expect(find("#cash")).to_have_text(str(gold))
    for site, tower, title, cost in setup:
        game.site(site)
        game.click(f"[data-kind={tower}]")
        gold -= cost
        expect(find("#cash")).to_have_text(str(gold))
        expect(find(f'[data-site="{site}"]')).to_have_attribute("aria-label", f"{site + 1} 号{title} 1 级")

    def state(step: str = "", bought: bool = False) -> None:
        expect(find("#charge")).to_have_text("0")
        expect(find("#cash")).to_have_text(str(gold - price if bought else gold))
        expected = f"5 号{name} 1 级" if bought else "5 号空塔位"
        expect(find('[data-site="4"]')).to_have_attribute("aria-label", expected)
        if step:
            page.screenshot(path=OUTPUT / f"{prefix}-{step}.png", timeout=20000)

    game.site(4)
    tip = find("#tip")
    expect(tip).to_contain_text("选一种塔")
    expect(find("#build-picker")).to_be_visible()
    expect(find("#build-picker .build-card")).to_have_count(3)
    state("before")
    selector = f"[data-act=tower][data-kind={kind}]"
    card = find(selector)
    expect(card.locator(".price")).to_have_text(str(price))
    if short:
        expect(card).to_have_attribute("aria-disabled", "true")
    else:
        expect(card).to_be_enabled()
    if game.touch:
        cdp = page.context.new_cdp_session(page)
        box = card.bounding_box()
        assert box
        point = {"x": box["x"] + box["width"] / 2, "y": box["y"] + box["height"] / 2}
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [point]})
        page.wait_for_timeout(400)  # 超过 340 毫秒，使用原生时钟。
    else:
        card.hover()

    expect(tip).to_be_visible()
    expect(tip).to_be_in_viewport(ratio=1)
    expect(tip).to_contain_text(benefit)
    expect(tip).to_contain_text(f"{price} 金")
    expect(tip).not_to_contain_text("差")
    # 竖屏的金线有一段在蜜晶后面，等移动的星光离开剩余线段再取证。
    pixels = page.wait_for_function(LINK_PIXELS, arg=kind, polling=60, timeout=2000).json_value()
    state("preview")

    if game.touch:
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        state("release")
        expect(tip).to_contain_text("选一种塔")
        # 另做一次快速拖离，不靠长按超时取消购买。
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [point]})
        moved = {"x": point["x"], "y": point["y"] - 100}
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [moved]})
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        cdp.detach()
        state()  # 快速拖离后立即短点，截图等待可能掩盖浏览器误吞下一次短点的问题。
        expect(tip).to_contain_text("选一种塔")
    else:
        # 鼠标悬停即可看效果，照着“长按”提示操作也不能在抬手时扣钱。
        if not short:
            page.mouse.down()
            page.wait_for_timeout(410)
            page.mouse.up()
            expect(find("#build-picker")).to_be_visible()
            state("held")
        page.mouse.move(1, 1)
        expect(tip).to_contain_text("选一种塔")
        state("leave")

    if short:
        game.try_unaffordable(selector, price)
        expect(card.locator(".price")).to_have_text(str(price))
    else:
        game.click(selector)
        expect(find("#build-picker")).to_be_hidden()
    state("tap", bought=not short)
    print(f"{prefix} 连线采样 {pixels}，预览 {gold} 金，短点后 {find('#cash').inner_text()} 金")


def hold_during_change(game: Meadow, step: str):
    # 旧版会在按住期间因萤火增加或波次切换而替换塔卡，松手的 click 误投给新按钮。
    page, find = game.page, game.find
    page.goto(URL, wait_until="networkidle")
    game.click(".home [data-act=start]")
    expect(find('[data-site="2"]')).to_be_attached()
    game.site(2)
    game.click("[data-kind=pod]")
    game.site(8)
    game.click("#launch")
    if step != "live":
        game.advance(2)
    game.site(0)
    expect(find("#tip")).to_contain_text("选一种塔")
    card = find("[data-kind=pod]")
    old = card.element_handle()
    box = card.bounding_box()
    assert old and box
    cdp = page.context.new_cdp_session(page)
    point = {"x": box["x"] + box["width"] / 2, "y": box["y"] + box["height"] / 2}
    try:
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [point]})
        if step == "live":
            expect(find("#charge")).to_have_text("1", timeout=9000)
        elif step == "crystal":
            game.advance(55, until="#charge", minimum=1)
            expect(find("#charge")).to_have_text("1")
        else:
            game.advance(240, until="#launch:not([hidden])")
            expect(find("#launch")).to_be_visible()
        page.wait_for_timeout(390)
        before = int(find("#cash").inner_text())
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        expect(find("#tip")).to_contain_text("选一种塔")
        assert old.evaluate("b => b.isConnected"), "不应因波次或萤火变化而替换按住的卡片"
        after = int(find("#cash").inner_text())
        assert before >= 90 and after >= before, (step, before, after)
        expect(find('[data-site="0"]')).to_have_attribute("aria-label", "1 号空塔位")
        # 下一次真实短点必须能建造，且只消费一座。
        game.click("[data-kind=pod]")
        expect(find('[data-site="0"]')).to_have_attribute("aria-label", "1 号豆荚连射 1 级")
        if step != "live":
            expect(find("#cash")).to_have_text(str(after - 90))
        print(f"{step} 长按期间金币 {before} → {after}，松手保持空台，随后短点建塔成功")
    finally:
        cdp.detach()
        old.dispose()


def run(browser: Browser, dist: Path, width: int, height: int, touch: bool) -> None:
    def serve(route: Route) -> None:
        path = (dist / (urlsplit(route.request.url).path.lstrip("/") or "index.html")).resolve()
        if route.request.url.startswith(URL) and path.is_relative_to(dist) and path.is_file():
            route.fulfill(path=path)
        else:
            route.abort()

    label = f"{width}x{height}-{'touch' if touch else 'mouse'}"
    with browser.new_context(
        viewport={"width": width, "height": height}, device_scale_factor=2 if touch else 1,
        has_touch=touch, is_mobile=touch, service_workers="block",
    ) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(5000)
        page.route("**/*", serve)
        page.add_init_script(PROFILE)
        game = Meadow(page, touch)
        for kind, short in (("fan", False), ("prism", False), ("fan", True)):
            check(game, kind, short, label)
            assert not errors, errors
        if touch and width < height:
            # 第一关使用另一个空白游客页，保留一次原生时钟实测。
            for step in ("live", "crystal", "wave"):
                with browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=2,
                                         has_touch=True, is_mobile=True, service_workers="block") as guest:
                    guest.route("**/*", serve)
                    if step != "live":
                        guest.add_init_script(FRAMES)
                    hold_during_change(Meadow(guest.new_page(), True), step)


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST, help="指定普通 Web 构建目录")
    dist = parser.parse_args().dist.resolve()
    if not (dist / "index.html").is_file():
        raise FileNotFoundError(dist / "index.html")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p, p.chromium.launch(headless=True) as browser:
        print(f"Chromium {browser.version} 无头模式，{dist.name}，合成解锁预览、空档长按，原生时钟与两组受控跨波输入")
        run(browser, dist, 1366, 768, False)
        run(browser, dist, 390, 844, True)
        run(browser, dist, 844, 390, True)
