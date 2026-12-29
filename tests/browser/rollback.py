"""真实旧包回退和离线续玩。例：python -B tests/browser/rollback.py outputs/v0.3.0/Web dist"""

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from offline import PRIMARY, START, cache_names, check_bundle, serve
from play import FRAMES, ROOT, Meadow
from playwright.sync_api import BrowserContext, Page, expect, sync_playwright

OUTPUT = ROOT / "test-results" / "rollback"
PROFILE = "project10086.profile"
RUN = "project10086.run"


def prepare(folder: Path, old: Path, new: Path) -> tuple[str, str]:
    # 保留原始 0.3.0 入口，另用当前工作线程封装回退版。两个版本都从普通 Web 构建复制。
    scripts = []
    for source, raw, package in ((old, "legacy", "one"), (new, "candidate", "two")):
        if not (source / "index.html").is_file() or (source / "sw.js").exists():
            raise ValueError(f"需要未封装离线工作线程的 Web 构建目录：{source}")
        copy = shutil.copytree(source, folder / raw, symlinks=True)
        script, = (copy / "assets").glob("index-*.js")
        scripts.append(f"./assets/{script.name}")
        subprocess.run(["node", "tools/offline.mjs", copy, folder / package, package], cwd=ROOT, check=True)
    if scripts[0] == scripts[1]:
        raise ValueError("旧版与新版不能是同一份脚本")
    return scripts[0], scripts[1]


def storage(page: Page) -> dict[str, str]:
    return page.evaluate("({...localStorage})")


def open_build(context: BrowserContext, url: str, script: str, *, cached: bool) -> Page:
    page = context.new_page()
    response = page.goto(url, wait_until="networkidle")
    assert response and response.ok and response.from_service_worker == cached
    expect(page.locator(START)).to_be_visible()
    expect(page.locator('script[src^="./assets/"]')).to_have_attribute("src", script)
    return page


def legacy_progress(page: Page) -> dict:
    assert not page.evaluate("navigator.serviceWorker.getRegistration()")
    assert not cache_names(page) and not storage(page)
    game = Meadow(page, False)
    game.camp()
    # 沿用正式首关的鼠标操作和受控帧，不向游戏注入进度。通关后重新加载会恢复原生帧。
    page.evaluate(FRAMES)
    game.perfect()
    expect(game.find(".camp-stars")).to_contain_text("3/30")
    saved = storage(page)
    profile = json.loads(saved[PROFILE])
    assert profile["stars"] == {"meadow": 3} and profile["taught"] and RUN not in saved
    assert profile["settings"] == {"music": False, "sfx": False, "musicVolume": 0.5, "sfxVolume": 0.5}
    page.close()
    print("未注册工作线程的旧版从空档三星通关，声音设置和教学进度已落盘")
    return profile


def play_mill(page: Page, *, resume: bool) -> dict[str, str]:
    game = Meadow(page, False)
    expect(game.find(".camp-stars")).to_contain_text("3/30")
    expect(game.find(START)).to_contain_text("继续第 1 波" if resume else "继续守护")
    game.click("[data-act=settings]")
    expect(game.find("[data-act=toggle-music]")).to_have_attribute("aria-pressed", "false")
    expect(game.find("[data-act=toggle-sfx]")).to_have_attribute("aria-pressed", "true" if resume else "false")
    for channel in ("music", "sfx"):
        expect(game.find(f"#{channel}-volume")).to_have_value("50")
    game.click(".middle")
    page.evaluate(FRAMES)
    game.click(START)
    expect(game.find("#location")).to_have_text("风车麦丘")
    if not resume:
        expect(game.find("#cash")).to_have_text("210")
        game.click("[data-kind=quill]")
        game.site(2)
        game.click("[data-act=speed]")
        game.click("#launch")
    expect(game.find('[data-site="2"]')).to_have_attribute("aria-label", "3 号棘羽矢 1 级")
    expect(game.find("#cash")).to_have_text("90")
    expect(game.find("#speed")).to_have_text("2×")
    expect(game.find("#launch")).to_be_hidden()
    game.advance(4)
    if resume:
        page.screenshot(path=OUTPUT / "offline-resume.png", animations="disabled")
    game.leave()
    expect(game.find(START)).to_contain_text("继续第 1 波")
    saved = storage(page)
    run = json.loads(saved[RUN])
    assert run["levelId"] == "mill" and run["speed"] == 2 and run["tick"] > 0
    return saved


def switch(server, version: str, page: Page, observer: Page, url: str, saved: dict[str, str]) -> None:
    # 切换同一个试玩目录，保留现有页直到候选工作线程就绪。作用域外的页面只观察激活。
    before = cache_names(page)
    assert len(before) == 1
    server.version = version
    response = page.reload(wait_until="networkidle")
    assert response and response.from_service_worker
    page.evaluate("async () => { window.registration = await navigator.serviceWorker.ready }")
    page.wait_for_function("window.registration.waiting?.state === 'installed'")
    after = cache_names(page)
    assert before < after and len(after) == 2
    assert storage(page) == saved
    # 先取得这次安装的工作线程，避免轮换中的旧 active 被误认作回退后的版本。
    observer.evaluate("""async url => {
        window.candidate = (await navigator.serviceWorker.getRegistration(url)).waiting
    }""", url)
    assert observer.evaluate("window.candidate?.state === 'installed'")
    page.close()
    observer.wait_for_function("window.candidate.state === 'activated'")
    remaining = cache_names(observer)
    assert remaining == after - before, (before, after, remaining)


def replay_legacy(page: Page, saved: dict[str, str]) -> dict[str, str]:
    assert storage(page) == saved
    game = Meadow(page, False)
    expect(game.find(START)).to_have_text("继续守护")
    game.click("[data-act=settings]")
    expect(game.find("#music-volume")).to_have_value("50")
    game.click("[data-act=toggle-sfx]")
    expect(game.find("[data-act=toggle-sfx]")).to_have_attribute("aria-pressed", "true")
    game.click(".middle")
    # 退回旧版后实际开局并回营，即使旧版重写档案也不能动新版的续玩栏。
    page.evaluate(FRAMES)
    game.select(3)
    game.click("[data-kind=pod]")
    game.site(2)
    expect(game.find("#cash")).to_have_text("90")
    game.click("#launch")
    game.advance(4)
    game.leave()
    expect(game.find(START)).to_have_text("继续守护")
    updated = storage(page)
    expected = json.loads(saved[PROFILE])
    expected["settings"]["sfx"] = True
    assert json.loads(updated[PROFILE]) == expected
    assert updated[RUN] == saved[RUN]
    print("回退包进入旧游戏并改动音效，重玩首关未改动新版续玩记录")
    return updated


def verify(folder: Path, old: str, new: str) -> None:
    with serve(folder) as (server, origin), sync_playwright() as driver:
        url = origin + PRIMARY
        errors = []

        def launch():
            context = driver.chromium.launch_persistent_context(folder / "profile", headless=True)
            context.set_default_timeout(15000)
            context.on("weberror", lambda error: errors.append(str(error.error)))
            return context

        with launch() as context:
            print(f"Chromium {context.browser.version}，旧版 {old}，新版 {new}")
            server.version = "legacy"
            profile = legacy_progress(open_build(context, url, old, cached=False))
            server.version = "two"
            page = open_build(context, url, new, cached=False)
            check_bundle(page, url, folder / "two")
            assert json.loads(storage(page)[PROFILE]) == profile
            saved = play_mill(page, resume=False)
            assert json.loads(saved[PROFILE]) == profile
            observer = context.new_page()
            observer.goto(origin + "/", wait_until="networkidle")
            assert observer.evaluate("navigator.serviceWorker.controller === null")
            switch(server, "one", page, observer, url, saved)
            page = open_build(context, url, old, cached=True)
            check_bundle(page, url, folder / "one")
            updated = replay_legacy(page, saved)
            switch(server, "two", page, observer, url, updated)

        # 不复用页面、浏览器进程或网络。临时浏览器资料仅在本次验收中保留。
        server.fault = "offline"
        with launch() as context:
            context.set_offline(True)
            page = open_build(context, url, new, cached=True)
            assert storage(page) == updated
            final = play_mill(page, resume=True)
            assert final[PROFILE] == updated[PROFILE]
            previous, resumed = json.loads(saved[RUN]), json.loads(final[RUN])
            assert resumed["record"][:len(previous["record"])] == previous["record"]
            assert resumed["tick"] > previous["tick"]
            print(f"重新升级后关闭浏览器，断网重启续玩，战斗从 {previous['tick']} 步推进到 {resumed['tick']} 步")
        assert not errors, errors


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("old", type=Path, help="0.3.0 静态 Web 构建")
    parser.add_argument("new", type=Path, help="0.4.0 静态 Web 构建")
    args = parser.parse_args()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=OUTPUT) as work:
        os.environ["TEMP"] = os.environ["TMP"] = work
        folder = Path(work)
        old, new = prepare(folder, args.old.resolve(), args.new.resolve())
        verify(folder, old, new)


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    main()
