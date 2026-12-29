"""账号版离线升级。python -B tests/browser/account_update.py outputs/v0.5.3/Web dist --previous-tracking [--server 旧版account.mjs]"""

import argparse
import os
import queue
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import traceback
from contextlib import contextmanager
from pathlib import Path

from account_switch import CLOSE, RESUME, SETTINGS, START, cleared, sound
from accounts import AccountGame, prepare
from play import FRAMES, ROOT
from playwright.sync_api import BrowserContext, Page, expect, sync_playwright

SANDBOX = ROOT / "test-results" / "upgrade-sandbox"
HOST = Path(__file__).with_suffix(".mjs")
META = '<meta name="game-api" content="./api/v1/" />'
FLAGS = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def pack(source: Path, folder: Path, version: str) -> str:
    # 先在独立副本启用同源账号，再生成含最终入口摘要的离线清单。
    if (source / "sw.js").exists() or (source / "index.html").is_symlink():
        raise ValueError("请传入普通 Web 产物")
    raw = folder / (version + "-web")
    raw.mkdir()
    for item in source.iterdir():
        if item.is_symlink():
            raise ValueError("请传入无链接的 Web 产物")
        if item.name in ("art", "assets"):
            shutil.copytree(item, raw / item.name, symlinks=True)
        elif item.name == "index.html":
            html = item.read_text(encoding="utf-8")
            if "game-api" in html or "offline.js" in html or html.count("</head>") != 1:
                raise ValueError("入口应为未封装的普通 Web")
            (raw / item.name).write_text(html.replace("</head>", META + "</head>"), encoding="utf-8", newline="")
        elif item.suffix in (".svg", ".png"):
            shutil.copyfile(item, raw / item.name)
        else:
            raise ValueError("构建目录有额外文件")
    subprocess.run(
        ["node", "tools/offline.mjs", raw, folder / version, version], cwd=ROOT,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=FLAGS, check=True, timeout=30,
    )
    script, = (raw / "assets").glob("index-*.js")
    return "./assets/" + script.name


@contextmanager
def site(folder: Path, server: Path):
    with subprocess.Popen(
        ["node", HOST, server], cwd=folder, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL, text=True, encoding="utf-8", creationflags=FLAGS,
    ) as process:
        try:
            assert process.stdout
            lines = queue.Queue()
            threading.Thread(target=lambda: lines.put(process.stdout.readline()), daemon=True).start()
            url = lines.get(timeout=15).strip()
            if not re.fullmatch(r"http://127\.0\.0\.1:[1-9]\d{0,4}/play/", url):
                raise RuntimeError("临时回环站未启动")
            yield url
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait(timeout=5)


def check_bundle(page: Page, script: str):
    expect(page.locator('meta[name="game-api"]')).to_have_attribute("content", "./api/v1/")
    expect(page.locator('script[src^="./assets/"]')).to_have_attribute("src", script)
    # 受控帧仅用于战斗，工作线程状态按浏览器真实时间等待。
    page.wait_for_function("""async script => {
        const r = await navigator.serviceWorker.getRegistration();
        if (!r || r.active?.state !== 'activated' || !navigator.serviceWorker.controller) return false;
        const names = await caches.keys();
        if (names.length !== 1) return false;
        const keys = await (await caches.open(names[0])).keys();
        return keys.some(k => k.url === new URL(script, location.href).href) &&
               !keys.some(k => k.url.includes('/api/'));
    }""", arg=script, polling=100)


def snapshot(page: Page) -> list[int]:
    # 玩家编号、声音设置和续局原文留在页面内，只比较快照摘要。
    return page.evaluate("""async () => {
        const id = localStorage.getItem('project10086.current');
        const prefix = 'project10086.player.' + id + '.';
        const profile = localStorage.getItem(prefix + 'profile');
        const run = localStorage.getItem(prefix + 'run');
        const saved = JSON.parse(run);
        if (!id || !profile || !saved || saved.levelId !== 'meadow' || saved.speed !== 2 ||
            !(saved.tick > 0) || localStorage.getItem('project10086.run')) throw Error();
        const bytes = new TextEncoder().encode(JSON.stringify([id, profile, run]));
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
    }""")


def start_run(game: AccountGame):
    game.click(SETTINGS)
    game.click("#music-volume")
    game.click("#sfx-volume")
    game.click("[data-act=toggle-music]")
    game.click(CLOSE)
    sound(game, personal=True)
    game.click(START)
    game.ready()
    game.purchase(2, 90, 80, build="pod")
    game.click("[data-act=speed]")
    game.click("#launch")
    game.advance(3)
    game.leave()
    expect(game.find(START)).to_contain_text(RESUME)


def resume(game: AccountGame, name: str, saved: list[int]):
    expect(game.find("#panel")).to_be_hidden()
    expect(game.find(".player-name b")).to_have_text(name)
    expect(game.find(START)).to_contain_text(RESUME)
    assert snapshot(game.page) == saved
    sound(game, personal=True)
    game.click(START)
    expect(game.find("#wave")).to_have_text("第 1 / 10 波")
    expect(game.find("#speed")).to_have_text("2×")
    expect(game.find('[data-site="2"]')).to_have_attribute("aria-label", "3 号豆荚连射 2 级")
    expect(game.find("#launch")).to_be_hidden()
    expect(game.find("#cash")).to_have_text("10")
    game.leave()


def switch_bundle(game, url: str, name: str, before: list[int], old: str, new: str):
    page = game.page
    response = page.reload(wait_until="networkidle")
    assert response and response.from_service_worker
    expect(game.find('script[src^="./assets/"]')).to_have_attribute("src", old)
    expect(game.find(".player-name b")).to_have_text(name)
    assert snapshot(page) == before
    game.click(SETTINGS)
    expect(game.find("#offline-apply")).to_be_visible(timeout=20000)
    # 旧页面主动交给等待中的新包，禁止以关页、强制接管或额外刷新代替。
    with page.expect_response(url + "api/v1/session") as session, page.expect_event("load"):
        game.click("#offline-apply")
    assert session.value.status == 200 and not session.value.from_service_worker
    page.wait_for_load_state("networkidle")
    check_bundle(page, new)


def round_trip(game, folder: Path, url: str, name: str, old: str, new: str, previous_tracking: bool):
    # 旧包会改写主档和续局。调音后重新进关，必须能带回塔、2× 和当前追踪，不写入游客区。
    page = game.page
    game.click(START)
    game.click("[data-act=pause]")
    game.find("#watch-choice").select_option("one-variety")
    game.click(".menu-row [data-act=home]")
    expect(game.find(START)).to_contain_text(RESUME)
    marker = folder / "use-current"
    marker.unlink()
    switch_bundle(game, url, name, snapshot(page), new, old)
    game.click(SETTINGS)
    game.click("[data-act=toggle-sfx]")
    expect(game.find("[data-act=toggle-sfx]")).to_have_attribute("aria-pressed", "false")
    game.click(CLOSE)
    game.click(START)
    expect(game.find("#speed")).to_have_text("2×")
    expect(game.find('[data-site="2"]')).to_have_attribute("aria-label", "3 号豆荚连射 2 级")
    game.advance(4)
    game.leave()
    expect(game.find(START)).to_contain_text(RESUME)
    marker.touch()
    switch_bundle(game, url, name, snapshot(page), old, new)
    game.click(SETTINGS)
    expect(game.find("[data-act=toggle-sfx]")).to_have_attribute("aria-pressed", "false")
    game.click(CLOSE)
    game.click(START)
    expect(game.find("#medal-watch")).to_contain_text("一枝成林")
    expect(game.find("#speed")).to_have_text("2×")
    expect(game.find('[data-site="2"]')).to_have_attribute("aria-label", "3 号豆荚连射 2 级")
    game.leave()
    assert page.evaluate("() => !localStorage.getItem('project10086.watch')")
    print("新包选普通挑战、回退旧包调音续玩、重新升级保留目标与声音设置通过", flush=True)

    # 0.5.3 同关重试会把原目标写进新局。0.5.2 无追踪功能，遗留标记不能套给新局。
    marker.unlink()
    switch_bundle(game, url, name, snapshot(page), new, old)
    game.click(START)
    game.click("[data-act=pause]")
    if previous_tracking:
        expect(game.find("#watch-choice")).to_have_value("one-variety")
    else:
        expect(game.find("#watch-choice")).to_have_count(0)
    game.click(".menu-row [data-act=retry]")
    game.ready()
    game.purchase(0, 90, build="pod")
    game.click("[data-act=speed]")
    game.click("#launch")
    game.advance(6)
    game.site(0)
    game.click("[data-act=sell]")
    game.click("[data-act=sell-now]")
    game.leave()
    marker.touch()
    switch_bundle(game, url, name, snapshot(page), old, new)
    game.click(START)
    expect(game.find("#speed")).to_have_text("2×")
    if previous_tracking:
        expect(game.find("#medal-watch")).to_be_visible()
        expect(game.find("#medal-watch")).to_contain_text("一枝成林")
    else:
        expect(game.find("#medal-watch")).to_be_hidden()
    expect(game.find('[data-site="0"]')).to_have_attribute("aria-label", "1 号空塔位")
    game.click("[data-act=pause]")
    expect(game.find("#watch-choice")).to_have_value("one-variety" if previous_tracking else "")
    game.click(".menu-row [data-act=home]")
    result = "保留同关重试选定的目标" if previous_tracking else "不套用旧局遗留目标"
    print(f"再次回退旧包后同关重开，保留新局且{result}通过", flush=True)


def verify(context: BrowserContext, folder: Path, url: str, old: str, new: str, previous_tracking: bool):
    errors = []
    context.set_default_timeout(15000)
    context.on("weberror", lambda _: errors.append(True))
    game = prepare(context, url, touch=False)
    page = game.page
    check_bundle(page, old)
    name, password = "qa_" + secrets.token_hex(6), secrets.token_urlsafe(24)
    game.account()
    game.register(name, password)
    game.click(CLOSE)
    start_run(game)
    saved = snapshot(page)
    print("旧版账号建塔、升级、开波、倍速、调音与保存通过", flush=True)

    (folder / "use-current").touch()
    switch_bundle(game, url, name, saved, old, new)
    resume(game, name, saved)
    saved = snapshot(page)
    print("单窗口立即更新、在线会话、原档与二级塔续玩通过", flush=True)

    page.close()
    context.set_offline(True)
    page = context.new_page()
    page.add_init_script(FRAMES)
    # Chromium 的新页面可能仍报告在线，以会话实际断网和首页命中离线包为准。
    with page.expect_event("requestfailed", predicate=lambda req: req.url == url + "api/v1/session") as failed:
        response = page.goto(url, wait_until="networkidle")
    assert response and response.from_service_worker
    assert failed.value.failure == "net::ERR_INTERNET_DISCONNECTED"
    check_bundle(page, new)
    game = AccountGame(page, False)
    expect(game.find(".player-name b")).to_have_text("游客")
    expect(game.find(START)).to_have_text("开始守护")
    sound(game, personal=False)
    assert snapshot(page) == saved
    print("断网新页面使用游客档、原账号本机记录未变通过", flush=True)

    context.set_offline(False)
    with page.expect_response(url + "api/v1/session") as session:
        page.reload(wait_until="networkidle")
    assert session.value.status == 200 and not session.value.from_service_worker
    resume(game, name, saved)
    round_trip(game, folder, url, name, old, new, previous_tracking)
    game.account()
    game.click("#panel [data-act=delete]")
    game.fill("password", password)
    game.consent("confirmDelete", "delete")
    game.submit("delete")
    game.guest()
    game.click(CLOSE)
    cleared(game)
    assert not errors
    print("重新联网恢复原局、声音与 2×，注销并清除本机副本通过", flush=True)


def run(folder: Path, args):
    os.environ["TMP"] = os.environ["TEMP"] = os.environ["TMPDIR"] = str(folder)
    old = pack(args.previous.resolve(), folder, "previous")
    new = pack(args.current.resolve(), folder, "current")
    if old == new or not args.server.is_file():
        raise ValueError("需要两个不同的客户端及已构建的账号单文件")
    with site(folder, args.server.resolve()) as url, sync_playwright() as driver:
        with driver.chromium.launch(headless=True, args=["--disable-background-networking"]) as browser:
            print(f"Chromium {browser.version}，本机回环内存库，桌面受控帧", flush=True)
            with browser.new_context(viewport={"width": 1366, "height": 768}) as context:
                verify(context, folder, url, old, new, args.previous_tracking)


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
        sys.stderr.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("previous", type=Path, help="旧版普通 Web 构建目录")
    parser.add_argument("current", type=Path, help="新版普通 Web 构建目录")
    parser.add_argument("--previous-tracking", action="store_true", help="旧版支持追踪并在同关重试时保留目标（0.5.3 起）")
    parser.add_argument("--server", type=Path, default=ROOT / "dist-server" / "account.mjs")
    args = parser.parse_args()
    if not __debug__ or os.environ.get("DEBUG") or os.environ.get("PWDEBUG"):
        raise SystemExit("请开启 Python 断言并关闭调试日志")
    if SANDBOX.resolve() != SANDBOX or SANDBOX.exists():
        raise SystemExit("临时目录已占用或路径异常，请核对")
    SANDBOX.mkdir(parents=True)
    try:
        with tempfile.TemporaryDirectory(dir=SANDBOX) as work:
            run(Path(work), args)
    except Exception as error:
        # Playwright 的异常原文可能带有表单内容。不输出页面、账号、请求或明文异常。
        frames = [f for f in traceback.extract_tb(error.__traceback__) if f.filename == __file__]
        line = frames[-1].lineno if frames else "?"
        raise SystemExit(f"联动测试失败，account_update.py 第 {line} 行，{type(error).__name__}") from None
    finally:
        SANDBOX.rmdir()
