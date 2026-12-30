"""本地换版的标题、透明字标、离线安装清单与续玩。三个输入均为已封装的静态离线包。"""

import argparse
import hashlib
import json
import shutil
import tempfile
from pathlib import Path

from playwright.sync_api import Page, expect, sync_playwright

from offline import PRIMARY, START, check_bundle, serve
from play import Meadow, ROOT
from rollback import open_build, storage, switch

TITLE = "保卫郭郭"
FORMER = "芽灯小队"
RUN = "project10086.run"
SIZES = [(1366, 768), (844, 390), (568, 320), (390, 844), (320, 568), (412, 412)]


def check_name(page: Page, folder: Path, title: str) -> None:
    expect(page).to_have_title(title)
    expect(page.get_by_role("main", name=title, exact=True)).to_be_visible()
    logo = page.locator(".home h1 img")
    expect(logo).to_be_visible()
    expect(logo).to_have_attribute("alt", title)
    # 文字来自页面，像素来自浏览器解码的成图。检查同名文件在升级和回退时是否还命中旧缓存。
    actual = logo.evaluate("""async image => {
        await image.decode()
        const bytes = await (await fetch(image.currentSrc)).arrayBuffer()
        const hash = await crypto.subtle.digest('SHA-256', bytes)
        return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
    }""")
    assert actual == hashlib.sha256((folder / "art/title.webp").read_bytes()).hexdigest()


def camp(page: Page, output: Path, w: int, h: int) -> None:
    page.set_viewport_size({"width": w, "height": h})
    theme = "haven" if w * 11 >= h * 10 else "portrait"
    page.wait_for_function("name => document.querySelector('#cover').style.backgroundImage.includes(name)", arg=theme)
    page.evaluate("() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")
    logo = page.locator(".home h1 img")
    expect(logo).to_be_in_viewport(ratio=1)
    assert logo.evaluate("""img => {
        const box = img.getBoundingClientRect()
        if (box.left < -0.5 || box.right > innerWidth + 0.5 || box.top < -0.5 || box.bottom > innerHeight + 0.5)
            return false
        if (box.width < 120 || Math.abs(box.width / box.height - img.naturalWidth / img.naturalHeight) > 0.03)
            return false
        for (const el of document.querySelectorAll('.home button, #pilot-reg')) {
            const r = el.getBoundingClientRect()
            if (r.width && r.height && r.left < box.right && box.left < r.right &&
                    r.top < box.bottom && box.top < r.bottom) return false
        }
        return true
    }"""), (w, h, logo.bounding_box())
    page.locator(START).click(trial=True)
    # 站点页脚属于渠道配置，界面证据不保存渠道识别信息。
    page.screenshot(path=output / f"camp-{w}x{h}.png", animations="disabled", mask=[page.locator("#pilot-reg")])


def verify(work: Path, output: Path, titles: dict[str, str]) -> None:
    with serve(work) as (server, origin), sync_playwright() as driver, driver.chromium.launch(
        headless=True, args=["--mute-audio"]
    ) as browser, browser.new_context(reduced_motion="reduce", has_touch=True) as context:
        context.set_default_timeout(15000)
        errors = []
        context.on("weberror", lambda e: errors.append(str(e.error)))
        url = origin + PRIMARY
        print("Chromium", browser.version, "本机回环、空白游客，手机尺寸为模拟视口")
        # 路径固定在临时回环站，账号服务单独由 account_update.py 验证。
        observer = context.new_page()
        observer.goto(origin + "/", wait_until="networkidle")
        saved = None
        previous = None
        for i, version in enumerate(("one", "two", "recovery", "two")):
            folder = work / version
            script, = (folder / "assets").glob("index-*.js")
            if previous is not None:
                switch(server, version, previous, observer, url, saved)
            page = open_build(context, url, f"./assets/{script.name}", cached=i > 0)
            app = check_bundle(page, url, folder)
            assert app["name"] == app["short_name"] == titles[version]
            check_name(page, folder, titles[version])
            if saved is not None:
                assert storage(page) == saved
                expect(page.locator(START)).to_contain_text("继续第 1 波")
            if i == 1:
                for w, h in SIZES:
                    camp(page, output, w, h)
            if i == 3:
                context.set_offline(True)
                response = page.reload(wait_until="networkidle")
                assert response and response.from_service_worker
                expect(page.locator(START)).to_be_visible()
                check_name(page, folder, TITLE)
                assert storage(page) == saved
            game = Meadow(page, True)
            before = json.loads(saved[RUN]) if saved else None
            game.click(START)
            if not i:
                game.site(2)
                game.click("[data-kind=pod]")
                game.click("#launch")
            expect(game.find('[data-site="2"]')).to_have_attribute("aria-label", "3 号豆荚连射 1 级")
            expect(game.find("#launch")).to_be_hidden()
            page.wait_for_timeout(280)
            game.leave()
            expect(game.find(START)).to_contain_text("继续第 1 波")
            saved = storage(page)
            run = json.loads(saved[RUN])
            assert run["levelId"] == "meadow" and run["version"] == 1
            if before:
                assert run["tick"] > before["tick"]
                assert run["record"][:len(before["record"])] == before["record"]
            print(version, titles[version], "草甸 v1", run["tick"], "步", "已离线" if i == 3 else "")
            previous = page
        assert not errors, errors


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("previous", "current", "recovery"):
        parser.add_argument(key, type=Path)
    parser.add_argument("--output", type=Path, default=ROOT / "test-results" / "display-name")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.output) as tmp:
        folder = Path(tmp)
        for path, name in ((args.previous, "one"), (args.current, "two"), (args.recovery, "recovery")):
            assert (path / "sw.js").is_file() and not any(f.is_symlink() for f in path.rglob("*"))
            shutil.copytree(path, folder / name)
        recovery = json.loads((folder / "recovery/manifest.webmanifest").read_text(encoding="utf8"))
        assert recovery["name"] in (TITLE, FORMER)
        verify(folder, args.output, {"one": FORMER, "two": TITLE, "recovery": recovery["name"]})


if __name__ == "__main__":
    main()
