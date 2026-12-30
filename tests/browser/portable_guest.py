"""便携版离线游客回归。python -B tests/browser/portable_guest.py [dist-portable]"""

import argparse
import shutil
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import unquote

from playwright.sync_api import Browser, Route, WebSocketRoute, expect, sync_playwright

import fieldbook
import letters
from campaign import FRAMES, STAGE, stage
from hero_skills import BUTTON, START, HeroGame
from play import ROOT

OUT = ROOT / "test-results" / "portable-guest"
TRIAL = letters.ROW + '[data-letter^="trial-"]'
THIRD = '#targets [data-site="2"]'


class PortableGame(HeroGame):
    def stored(self, name: str) -> dict | None:
        # 只在打开副本前读断点。两份游戏可能共用浏览器的 file: 存储。
        return self.page.evaluate(r"""name => {
            const pattern = /^portable\.[0-9a-f]{16}\.project10086\.([a-zA-Z]+)$/
            const keys = Object.keys(localStorage).filter(key => pattern.exec(key)?.[1] === name)
            if (keys.length > 1) throw Error('同一类便携存档出现多份')
            return keys.length ? JSON.parse(localStorage.getItem(keys[0])) : null
        }""", name)


def exercise(game: PortableGame, label: str) -> None:
    page, find, click = game.page, game.find, game.click

    def shot(name: str) -> None:
        page.screenshot(path=OUT / f"{label}-{name}.png", scale="css", animations="disabled")

    expect(find(START)).to_have_text("开始守护")
    expect(find('meta[name="game-api"]')).to_have_count(0)
    expect(find(".home .player-name b")).to_have_text("游客")
    assert game.stored("run") is None
    shot("camp")
    click(".home [data-act=account]")
    expect(find(".account-description")).to_contain_text("本机离线版")
    expect(find("[data-act=login], [data-act=register], [data-act=sync]")).to_have_count(0)
    click(".account-sheet [data-act=privacy]")
    privacy = find(".privacy-text")
    expect(privacy).to_contain_text("同一浏览器")
    expect(privacy).to_contain_text("原目录")
    expect(privacy).not_to_contain_text("隐私请求")
    expect(privacy).not_to_contain_text("自愿注册")
    shot("privacy")
    click(".primary[data-act=privacy-back]")
    click(".account-sheet [data-act=close]")

    click(letters.DOOR)
    expect(find("#panel-title")).to_have_text("森林邮局")
    expect(find(TRIAL)).to_have_attribute("data-read", "false")
    click(TRIAL)
    expect(find(letters.BODY)).to_contain_text("10 关、87 波")
    expect(find(letters.BODY)).to_contain_text("保存在这台设备上")
    issues = find(letters.SCENE).evaluate(letters.LAYOUT)
    assert not issues, issues
    shot("letter")
    click(letters.BACK)
    expect(find(TRIAL)).to_have_attribute("data-read", "true")
    click(letters.EXIT)

    click(fieldbook.GUIDE)
    expect(find(fieldbook.BOOK + " .fb-top")).to_have_css("display", "grid")
    click(fieldbook.tab("stages"))
    expect(find(".fb-station")).to_have_count(10)
    click(fieldbook.entry("stages", "hive"))
    click(fieldbook.HIVE)
    expect(find("#fb-subject")).to_contain_text("蜂蜜回廊")
    for second in (10, 20):
        click(f'{fieldbook.TIMING}[data-choice="{second}"]')
        find(".fb-hive-map img").evaluate("img => img.decode()")
        fieldbook.check_shape(page)
        fieldbook.check_hive(page, second)
        shot(f"hive-{second}")
    click(fieldbook.BACK)
    click(fieldbook.CLOSE)

    # 营地、邮局和图鉴均用原生帧。只在实战前接管帧时间，操作仍走鼠标或触屏。
    click(".home [data-act=levels]")
    expect(find(STAGE)).to_have_count(10)
    page.evaluate(FRAMES)
    click(stage(0))
    game.field("guo")
    build = {"op": "build", "site": 2, "kind": "pod"}
    upgrade = {"op": "upgrade", "site": 2}
    game.command(build)
    game.command(upgrade)
    expect(find(THIRD)).to_have_attribute("aria-label", "3 号豆荚连射 2 级")
    expect(find("#cash")).to_have_text("10")
    click("#speed")
    expect(find("#speed")).to_have_text("2×")
    game.command({"op": "launch"})
    game.until(10)  # 以 30 Hz 计时，双倍速下 1/3 秒推进 20 个战斗步。
    game.skill("egg", True, "出招")
    click(BUTTON)
    game.skill("egg", False, "24s")
    game.until(25)
    game.skill("egg", False, "23s")
    shot("battle")
    game.leave()
    expect(find(START)).to_contain_text("继续第 1 波")
    saved = game.stored("run")
    assert saved and saved["speed"] == 2 and game.checkpoint(5, [(20, "guo")]) == 50
    assert saved["record"] == [
        {"tick": 0, "command": build},
        {"tick": 0, "command": upgrade},
        {"tick": 0, "command": {"op": "launch"}},
        {"tick": 20, "command": {"op": "hero", "hero": "guo"}},
        {"tick": 50, "command": {"op": "pause"}},
    ], saved["record"]

    page.reload(wait_until="networkidle")
    expect(find(START)).to_contain_text("继续第 1 波")
    click(letters.DOOR)
    expect(find(TRIAL)).to_have_attribute("data-read", "true")
    click(letters.EXIT)
    assert game.stored("run") == saved
    page.evaluate(FRAMES)
    click(START)
    game.field("guo")
    expect(find(THIRD)).to_have_attribute("aria-label", "3 号豆荚连射 2 级")
    expect(find("#speed")).to_have_text("2×")
    expect(find("#launch")).to_be_hidden()
    game.skill("egg", False, "23s")
    assert game.stored("run") == saved
    game.until(15)
    game.skill("egg", False, "22s")
    shot("resume")
    game.leave()
    continued = game.stored("run")
    assert continued and continued["seed"] == saved["seed"] and continued["speed"] == 2
    assert game.checkpoint(5, [(20, "guo")]) == 80
    assert continued["record"] == [
        *saved["record"],
        {"tick": 50, "command": {"op": "resume"}},
        {"tick": 80, "command": {"op": "pause"}},
    ], continued["record"]


def check_folders(game: PortableGame, index: Path, roots: list[str]) -> None:
    def reject_links(folder, names):
        for name in names:
            item = Path(folder) / name
            assert not item.is_symlink() and item.resolve() == item, "便携目录中不能有链接"
        return []

    page, find, click = game.page, game.find, game.click
    files, folders = ("index.html", "sprig.svg"), ("assets", "art")
    reject_links(index.parent, files + folders)
    with TemporaryDirectory(prefix="游戏 副本-", dir=OUT) as temp:
        copy = Path(temp)
        assert copy.resolve().parent == OUT
        for name in files:
            shutil.copyfile(index.parent / name, copy / name, follow_symlinks=False)
        for name in folders:
            shutil.copytree(index.parent / name, copy / name, symlinks=True, ignore=reject_links)
        roots.append(unquote(copy.as_uri()) + "/")
        # 在同一页依次打开副本、原件。仅从信箱和战场判断当前目录读到的是哪一局。
        for entry, original in ((copy / "index.html", False), (index, True)):
            page.goto(entry.as_uri(), wait_until="networkidle")
            expect(find(START)).to_contain_text("继续第 1 波" if original else "开始守护")
            click(letters.DOOR)
            expect(find(TRIAL)).to_have_attribute("data-read", "true" if original else "false")
            click(letters.EXIT)
            page.evaluate(FRAMES)
            click(START)
            game.field("guo")
            expect(find(THIRD)).to_have_attribute("aria-label", "3 号豆荚连射 2 级" if original else "3 号空塔位")
            expect(find('#targets [data-site="4"]')).to_have_attribute("aria-label", "5 号空塔位")
            if original:
                expect(find("#speed")).to_have_text("2×")
            else:
                expect(find("#cash")).to_have_text("180")
                game.command({"op": "build", "site": 4, "kind": "pod"})
                game.command({"op": "launch"})
                game.until(10)
                game.leave()
                expect(find(START)).to_contain_text("继续第 1 波")


def visit(browser: Browser, index: Path, touch: bool) -> None:
    width, height = (390, 844) if touch else (1366, 768)
    label = f"{width}x{height}"
    roots = [unquote(index.parent.as_uri()) + "/"]
    errors: list[str] = []

    def local_only(route: Route) -> None:
        if route.request.method == "GET" and unquote(route.request.url).startswith(tuple(roots)):
            route.continue_()
        else:
            errors.append("出现便携目录外请求")
            route.abort()

    def reject_socket(socket: WebSocketRoute) -> None:
        errors.append("出现 WebSocket 请求")
        socket.close()

    with browser.new_context(
        viewport=dict(width=width, height=height), has_touch=touch, is_mobile=touch,
        device_scale_factor=2 if touch else 1, offline=True, service_workers="block",
    ) as context:
        context.route("**/*", local_only)
        context.route_web_socket("**/*", reject_socket)
        page = context.new_page()
        page.set_default_timeout(10000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("requestfailed", lambda req: errors.append(f"{req.resource_type} 加载失败 {req.failure}"))
        try:
            page.goto(index.as_uri(), wait_until="networkidle")
            game = PortableGame(page, touch)
            exercise(game, label)
            if not touch:
                check_folders(game, index, roots)
                print("同一浏览器中两个便携目录的来信和塔位独立")
            assert not errors, errors
            print(f"{label} {'模拟触控' if touch else '鼠标'}通过，游客邮局、图鉴、建塔出招、v5 同局 50 → 80 步")
        except Exception:
            if errors:
                print(errors, file=sys.stderr)
            page.screenshot(path=OUT / f"{label}-failure.png", scale="css", animations="disabled")
            raise


if __name__ == "__main__":
    if sys.platform == "win32":
        for stream in (sys.stdout, sys.stderr):
            if not stream.isatty():
                stream.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=Path, nargs="?", default=ROOT / "dist-portable")
    dist = parser.parse_args().dist
    if dist.is_symlink() or (dist / "index.html").is_symlink():
        parser.error("请直接指定便携目录及入口原件")
    index = dist.resolve() / "index.html"
    if not __debug__ or not index.as_uri().startswith("file:///") or not index.is_file():
        parser.error("请开启 Python 断言并指定含 index.html 的本机便携目录")
    assert OUT.resolve() == OUT, "截图和游戏副本应位于项目测试目录"
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw, pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
        print(f"Chromium {browser.version} 无头静音，file:// 直接打开，断网，两个独立游客档")
        for touch in (False, True):
            visit(browser, index, touch)
