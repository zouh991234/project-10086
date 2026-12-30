"""试玩站入口和图鉴回归。python -B tests/browser/site_bundle.py [dist-site]"""

import argparse
import re
import sys
from pathlib import Path

from playwright.sync_api import Browser, Route, WebSocketRoute, expect, sync_playwright

import fieldbook
import guardhall
from campaign import FRAMES
from hero_skills import START, HeroGame
from play import ROOT
from startup import MIME, bundle

BASE = "https://site.test/play/"
OUT = ROOT / "test-results" / "site-bundle"
RUN = "localStorage.getItem('project10086.run')"


def exercise(game: HeroGame, size: tuple[int, int]) -> None:
    page, find, click = game.page, game.find, game.click
    expect(find(".home .player-name b")).to_have_text("游客")
    expect(find(START)).to_have_text("开始守护")
    assert page.evaluate(RUN) is None
    page.evaluate(FRAMES)
    click(START)
    game.field("guo")
    game.command({"op": "build", "site": 2, "kind": "pod"})
    click("#speed")
    game.command({"op": "launch"})
    game.until(10)
    game.leave()
    assert game.checkpoint(4, []) == 20
    saved = page.evaluate(RUN)

    # 重载后用原生帧查阅小兽、月冠蛾王所在波次和蜂蜜回廊两种点灯时机。
    page.reload(wait_until="networkidle")
    expect(find(START)).to_contain_text("继续第 1 波")
    fieldbook.exercise(page, game.touch, size, OUT, capture=True)
    assert page.evaluate(RUN) == saved, "查阅图鉴改写了断点"
    lodge = BASE + "art/lodge.webp"
    with page.expect_response(lodge) as image:
        click(guardhall.DOOR)
    assert image.value.ok
    expect(find(".guardhall.roster")).to_have_css("background-image", f'url("{lodge}")')
    expect(find(".pick-leader")).to_have_count(4)
    issues = find("#panel").evaluate(guardhall.LAYOUT)
    assert not issues, issues
    page.screenshot(path=OUT / ("%dx%d-lodge.png" % size), scale="css", animations="disabled")
    click(guardhall.BACK)
    expect(find(START)).to_contain_text("继续第 1 波")
    page.evaluate(FRAMES)
    click(START)
    game.field("guo")
    expect(find("#speed")).to_have_text("2×")
    expect(find("#launch")).to_be_hidden()
    expect(find('[data-site="2"]')).to_have_attribute("aria-label", "3 号豆荚连射 1 级")
    assert page.evaluate(RUN) == saved, "树屋返回或续玩改写了断点"


def visit(browser: Browser, files: dict[str, bytes], touch: bool) -> None:
    size = (390, 844) if touch else (1366, 768)
    errors: list[str] = []
    requested: set[str] = set()

    def serve(route: Route) -> None:
        req = route.request
        name = req.url.removeprefix(BASE).split("?", 1)[0] or "index.html"
        if req.url.startswith(BASE) and req.method == "GET" and name in files:
            requested.add(name)
            route.fulfill(body=files[name], content_type=MIME[Path(name).suffix])
        else:
            errors.append("404 " + (name if req.url.startswith(BASE) else "站点目录外请求"))
            route.fulfill(status=404, body="Not Found")

    def reject_socket(socket: WebSocketRoute) -> None:
        errors.append("出现 WebSocket 请求")
        socket.close()

    with browser.new_context(
        viewport=dict(width=size[0], height=size[1]), has_touch=touch, is_mobile=touch,
        device_scale_factor=2 if touch else 1, reduced_motion="reduce", offline=True, service_workers="block",
    ) as context:
        context.route("**/*", serve)
        context.route_web_socket("**/*", reject_socket)
        context.on("weberror", lambda event: errors.append(str(event.error)))
        page = context.new_page()
        page.set_default_timeout(8000)
        try:
            page.goto(BASE, wait_until="networkidle")
            assert all(name in requested for name in files if name.startswith("assets/"))
            assert "art/lodge.webp" not in requested
            exercise(HeroGame(page, touch), size)
            assert not errors, errors
            print(f"{size} 图鉴、月冠蛾王、回廊 10/20 秒、树屋与原局续玩通过")
        except Exception:
            if errors:
                print(errors, file=sys.stderr)
            page.screenshot(path=OUT / ("%dx%d-failure.png" % size), scale="css", animations="disabled")
            raise


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=Path, nargs="?", default=ROOT / "dist-site")
    args = parser.parse_args()
    if not __debug__:
        parser.error("请开启 Python 断言")
    # bundle 仅收入口、图标、脚本、样式和 art 下的 WebP，不读账号配置或站点封装。
    files, info = bundle(args.dist.resolve())
    assets = {name for name in files if name.startswith("assets/")}
    assert len(assets) == 2, assets
    for ext in ("js", "css"):
        assert any(re.fullmatch(rf"assets/index-[\w-]+\.{ext}", name) for name in assets), assets
    assert "sprig.svg" in files and "art/lodge.webp" in files
    assert sum(name.startswith("art/") for name in files) == 51
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw, pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
        print(f"Chromium {browser.version}，本机断网拦截，入口 JS/CSS 各一份，51 张 WebP，{info['sha256'][:16]}")
        for touch in (False, True):
            visit(browser, files, touch)
