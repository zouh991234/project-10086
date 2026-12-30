"""普通 Web 营地回归。python -B tests/browser/camp_home.py --dist dist [--sizes 320x320] [--out test-results/camp]"""

import argparse
import json
import sys
from pathlib import Path

from journey import CHAPTER
from play import DIST, ROOT, Meadow
from playwright.sync_api import Browser, Page, Route, expect, sync_playwright
from startup import MIME, bundle

ORIGIN = "http://camp.test"
DEFAULT_OUT = ROOT / "test-results" / "rc090" / "camp-home"
DESKTOP = [(1366, 768), (1024, 600), (1280, 720), (1920, 1080), (2560, 1080)]
MOBILE = [
    (390, 844), (844, 390), (320, 568), (568, 320), (320, 320), (412, 412),
    (480, 320), (530, 315), (550, 320), (551, 320), (360, 462), (320, 480),
    (320, 351), (320, 352), (320, 353), (540, 594), (768, 1024), (1024, 768),
]
PAGES = [
    ("levels", ".chapter-map", CHAPTER["name"]),
    ("heroes", ".guardhall", "守灯小队"),
    ("guide", ".fieldbook", "森林图鉴"),
    ("bulletin", ".letters", "森林邮局"),
]

# 图集画在 .pic 内的 i 上，成就则直接用 img。只量按钮或只查资源请求都查不出图标被压扁。
LAYOUT = r"""async (home, full) => {
    await document.fonts.ready
    await Promise.all([...home.querySelectorAll('img')].map(img => img.decode()))
    const issues = []
    const rect = el => el.getBoundingClientRect()
    const coords = r => [r.x, r.y, r.width, r.height].map(n => Math.round(n * 10) / 10)
    const visible = el => el.checkVisibility({checkVisibilityCSS:true, checkOpacity:true})
    const inside = r => r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth+0.5 && r.bottom <= innerHeight+0.5
    const boxes = []
    function check(el, name) {
        const r = rect(el)
        if (!visible(el) || !r.width || !r.height || !inside(r)) issues.push([name, '不可见或越界', coords(r)])
        for (const [other, s] of boxes) {
            if (Math.min(r.right,s.right)-Math.max(r.left,s.left) > 0.5 &&
                Math.min(r.bottom,s.bottom)-Math.max(r.top,s.top) > 0.5)
                issues.push([name, coords(r), '重叠', other, coords(s)])
        }
        boxes.push([name,r])
        return r
    }
    const logo = home.querySelector('h1 img')
    check(logo, '保卫郭郭')
    const icons = {levels:'选关', heroes:'小队', guide:'图鉴', medals:'成就', festival:'免费英雄'}
    const required = ['account','bulletin','settings','start', ...Object.keys(icons)]
    const buttons = [...home.querySelectorAll('button')]
    for (const name of required)
        if (buttons.filter(b => b.dataset.act === name).length !== 1) issues.push([name, '入口缺失或重复'])
    const sheets = new Set()
    let primary = 0, secondary = 0
    for (const button of buttons) {
        const act = button.dataset.act
        const name = icons[act] || button.ariaLabel || button.innerText
        const r = check(button, name)
        const hit = document.elementFromPoint(r.x+r.width/2, r.y+r.height/2)
        if (button.disabled || !button.contains(hit))
            issues.push([name, '无法点中', coords(r), hit?.closest('button')?.dataset.act || hit?.tagName])
        if (act === 'start') {
            primary = r.width
            const text = button.querySelector('span')
            const t = rect(text)
            if (!visible(text) || t.left < r.left-1 || t.right > r.right+1 || t.top < r.top-1 || t.bottom > r.bottom+1 ||
                r.height < 43.9 || button.innerText.trim() !== (full ? '再战首领' : '开始守护'))
                issues.push(['主按钮文字或触点异常', button.innerText, coords(r), coords(t)])
        }
        if (!icons[act]) continue
        secondary = Math.max(secondary,r.width)
        const label = button.querySelector(':scope > span:not(.pic)')
        const pic = button.querySelector(':scope > .pic')
        const paint = pic?.matches('img') ? pic : pic?.querySelector('i')
        if (!label || !visible(label) || !rect(label).height || label.innerText.trim() !== name || !inside(rect(label)))
            issues.push([name, '文字缺失或越界'])
        if (!paint) { issues.push([name, '没有图标']); continue }
        const p = rect(pic), ink = rect(paint)
        // 裁片可以探出木牌。量屏幕内、图标容器内且未被下方文字牌盖住的部分。
        const w = Math.min(innerWidth,p.right,ink.right)-Math.max(0,p.left,ink.left)
        const h = Math.min(innerHeight,p.bottom,ink.bottom,label ? rect(label).top : innerHeight)-Math.max(0,p.top,ink.top)
        if (!visible(pic) || !visible(paint) || Math.min(w,h) < 8)
            issues.push([name, '图标可见面积不足', coords(p), coords(ink), [w,h]])
        if (paint !== pic) {
            const url = getComputedStyle(paint).backgroundImage.match(/^url\("(.+)"\)$/)?.[1]
            if (url) sheets.add(url)
            else issues.push([name, '图集背景丢失'])
        }
    }
    if (primary <= secondary) issues.push(['主按钮未突出', primary, secondary])
    await Promise.all([...sheets].map(async url => {
        const image = new Image()
        image.src = url
        await image.decode()
    }))
    return {issues, width: Math.round(primary)}
}"""


def full_profile() -> dict:
    stars = {stage["id"]: 3 for stage in CHAPTER["stages"]}
    profile = dict(version=2, stars=stars, taught=True,
                   settings=dict(music=False, sfx=False, musicVolume=0.55, sfxVolume=0.75))
    item = {"name": "project10086.profile", "value": json.dumps(profile)}
    return {"cookies": [], "origins": [{"origin": ORIGIN, "localStorage": [item]}]}


def resize(page: Page, w: int, h: int) -> None:
    page.set_viewport_size({"width": w, "height": h})
    theme = "haven" if w * 11 >= h * 10 else "portrait"
    page.wait_for_function("""([w,h,theme]) => innerWidth === w && innerHeight === h &&
        document.querySelector('#cover').style.backgroundImage.includes('/art/'+theme+'.webp')
    """, arg=[w, h, theme])


def round_trip(game: Meadow, errors: list[str]) -> None:
    for act, selector, title in PAGES:
        door = f".home [data-act={act}]"
        game.click(door)
        scene = game.find("#panel[open] " + selector)
        expect(scene.locator("#panel-title")).to_contain_text(title)
        expect(scene).to_be_visible()
        scene.evaluate(r"""async root => {
            const images = [...root.querySelectorAll('img:not([loading=lazy])')]
            const url = getComputedStyle(root).backgroundImage.match(/url\("([^"]+)"\)/)?.[1]
            if (url) {
                const background = new Image()
                background.src = url
                images.push(background)
            }
            await Promise.all(images.map(img => img.decode()))
            await new Promise(done => requestAnimationFrame(done))
        }""")
        assert not errors, f"打开{title}时出现异常"
        game.click(f"#panel {selector} [data-act=close]")
        expect(game.find("#panel")).to_be_hidden()
        expect(game.find(door)).to_be_focused()


def visit(browser: Browser, files: dict[str, bytes], sizes: list[tuple[int, int]],
          touch: bool, full: bool, out: Path | None) -> None:
    errors: list[str] = []

    def serve(route: Route) -> None:
        req = route.request
        name = req.url.removeprefix(ORIGIN + "/").split("?", 1)[0] or "index.html"
        if not req.url.startswith(ORIGIN + "/"):
            errors.append("请求外站资源")
        elif req.method != "GET" or name not in files or name.startswith("assets/art/"):
            errors.append(f"资源缺失或路径错误 {req.method} /{name}")
        else:
            route.fulfill(body=files[name], content_type=MIME[Path(name).suffix])
            return
        route.abort()

    label = "full" if full else "new"
    w, h = sizes[0]
    with browser.new_context(
        viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch,
        device_scale_factor=2 if touch else 1, reduced_motion="reduce", offline=True,
        service_workers="block", storage_state=full_profile() if full else None,
    ) as context:
        context.route("**/*", serve)
        context.add_init_script("window.AudioContext = window.webkitAudioContext = undefined")
        page = context.new_page()
        page.set_default_timeout(5000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("requestfailed", lambda req: errors.append(
            f"{req.failure} {req.url.split('?', 1)[0]}" if req.url.startswith(ORIGIN + "/") else "外站请求失败"
        ))
        game = Meadow(page, touch)
        widths = []
        try:
            page.goto(ORIGIN + "/", wait_until="networkidle")
            expect(page).to_have_title("保卫郭郭")
            home = page.locator(".home")
            expect(home.get_by_role("heading", name="保卫郭郭")).to_be_visible()
            start = home.get_by_role("button", name="再战首领" if full else "开始守护", exact=True)
            stage = "第 10 关 · 星灯古树" if full else "第 1 关 · 晴风草甸"
            expect(start).to_have_attribute("aria-description", f"第一章 · {stage}")
            expect(home.locator("[data-act=ending]")).to_have_count(int(full))
            if full:
                total = len(CHAPTER["stages"]) * 3
                expect(home.locator(".camp-stars")).to_have_text(f"{total}/{total}")
            for w, h in sizes:
                resize(page, w, h)
                result = home.evaluate(LAYOUT, full)
                assert not result["issues"], result["issues"]
                widths.append(result["width"])
                if out:
                    page.screenshot(path=out / f"{label}-{w}x{h}.png", scale="css", animations="disabled")
                if (w, h) == sizes[0] or (w, h) in [(844, 390), (320, 320)]:
                    round_trip(game, errors)
                    after = home.evaluate(LAYOUT, full)
                    assert not after["issues"], after["issues"]
                assert not errors, "资源或脚本异常"
            if len(sizes) > 1 and max(sizes)[0] >= min(sizes)[0] * 2:
                assert max(widths) > min(widths), f"主按钮宽度未随视口调整 {widths}"
        except Exception as exc:
            shot = (out or DEFAULT_OUT) / f"{label}-{w}x{h}-failure.png"
            shot.parent.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=shot, scale="css", animations="disabled")
            raise AssertionError(f"{label} {w}x{h} {errors} {exc}，见 {shot.relative_to(ROOT)}") from exc
        print(label, "模拟触控" if touch else "桌面", len(sizes), "种视口通过，主按钮宽度", min(widths), "至", max(widths))


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    parser.add_argument("--sizes", nargs="+", choices=["%dx%d" % size for size in DESKTOP + MOBILE])
    parser.add_argument("--out", type=Path, nargs="?", const=DEFAULT_OUT, help="保存各尺寸营地截图到 test-results 下")
    args = parser.parse_args()
    if not __debug__:
        parser.error("请开启 Python 断言")
    if args.out:
        args.out = args.out.resolve()
        if not args.out.is_relative_to(ROOT / "test-results"):
            parser.error("--out 必须在仓库 test-results 下")
        args.out.mkdir(parents=True, exist_ok=True)
    data, info = bundle(args.dist.resolve())
    with sync_playwright() as driver, driver.chromium.launch(headless=True, args=["--mute-audio"]) as engine:
        print("Chromium", engine.version, "普通 Web", info["sha256"][:16])
        for full in (False, True):
            for touch, screens in [(False, DESKTOP), (True, MOBILE)]:
                targets = [size for size in screens if not args.sizes or "%dx%d" % size in args.sizes]
                if targets:
                    visit(engine, data, targets, touch, full, args.out)
