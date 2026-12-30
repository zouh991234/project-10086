"""森林图鉴。python -B tests/browser/fieldbook.py --dist <本机构建目录>"""

import argparse
import json
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import Browser, Page, Route, expect, sync_playwright

from campaign import check_lineup_text
from first_run import check_controls, tower_data
from play import DIST, ROOT

ORIGIN = "http://fieldbook.test"
OUT = ROOT / "test-results" / "rc0100" / "book" / "shots"
GUIDE = ".home [data-act=guide]"
BOOK = "#panel .fieldbook"
PAPER = BOOK + " .paper"
BACK = BOOK + " [data-act=fb-back]"
CLOSE = BOOK + " [data-act=close]"
TABS = BOOK + " [data-act=fb-tab]"
HIVE = BOOK + " [data-act=fb-hive]"
TIMING = BOOK + " [data-act=fb-timing]"
PICK = BOOK + " [data-act=fb-filter]"
PLACE = BOOK + " .fb-habitat"
SIZES = ((1366, 768), (390, 844), (844, 390), (320, 320), (320, 568), (568, 320),
         (375, 667), (768, 1024), (760, 530), (550, 320))


def guest(version: int) -> tuple[dict, str]:
    # 仅在独立上下文放入合成断点，反复查阅后逐字核对。
    run = dict(version=version, levelId="meadow", seed=10086, speed=2, tick=20,
               record=[dict(tick=0, command=dict(op="launch")), dict(tick=20, command=dict(op="pause"))])
    if version >= 4:
        run["guardian"] = "guo"
    raw = json.dumps(run)
    profile = dict(version=2, taught=True, stars={},
                   settings=dict(music=False, sfx=False, musicVolume=0.55, sfxVolume=0.75))
    items = [{"name": "project10086.profile", "value": json.dumps(profile)},
             {"name": "project10086.run", "value": raw}]
    return {"cookies": [], "origins": [{"origin": ORIGIN, "localStorage": items}]}, raw


def entry(section: str, value: str) -> str:
    return f'{BOOK} [data-act=fb-entry][data-section="{section}"][data-id="{value}"]'


def tab(section: str) -> str:
    return f'{TABS}[data-tab="{section}"]'


def check_shape(page: Page) -> None:
    expect(page.locator("#panel-title")).to_have_count(1)
    expect(page.locator("#panel-title")).to_have_text("森林图鉴")
    check_controls(page, ".fieldbook .fb-top button")
    issues = page.locator(BOOK).evaluate("""root => {
        const all = s => Array.from(root.querySelectorAll(s))
        const bad = []
        const paper = root.querySelector('.paper')
        const box = paper.getBoundingClientRect()
        const home = root.getBoundingClientRect()
        if (Math.abs(home.width - innerWidth) > 1 || Math.abs(home.height - innerHeight) > 1)
            bad.push(['unfilled',home.width,home.height])
        for (const el of [root,paper,...all('.fb-caption,.fb-notes,.fb-top,button,select,table,.catalog p,.fb-face')]) {
            if (el.scrollWidth > el.clientWidth + 1)
                bad.push([el.className,el.scrollWidth,el.clientWidth])
        }
        for (const button of all('button,select')) {
            const r = button.getBoundingClientRect()
            if (r.width < 43.99 || r.height < 43.99 || r.left < -1 || r.right > innerWidth+1)
                bad.push([button.dataset.act,button.innerText.slice(0,15),r.width,r.height,r.left])
            if (r.top >= box.top+1 && r.bottom <= box.bottom-1) {
                const hit = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2)
                if (!button.contains(hit)) bad.push(['covered',button.innerText.slice(0,15)])
            }
        }
        const face = paper.querySelector('.fb-face')
        if (getComputedStyle(face).position === 'sticky' && face.scrollHeight > paper.clientHeight+2)
            bad.push(['left page taller than viewport',face.scrollHeight,paper.clientHeight])
        return bad
    }""")
    assert not issues, (page.viewport_size, issues)


def legacy_towers(page: Page) -> None:
    specs, lineups = tower_data()
    rows = page.locator(".guide .catalog")
    expect(rows).to_have_count(len(specs))
    for kind, spec in specs.items():
        row = rows.filter(has_text=spec["name"])
        costs = [r["cost"] for r in spec["ranks"]]
        expect(row.locator(".tower-costs")).to_have_text(
            f"建造 {costs[0]} · 升二级 {costs[1]} · 升三级 {costs[2]}")
        assert row.locator(".tower-costs > span, .tower-stats > span").evaluate_all("""items =>
            items.length >= 3 && items.every(el => el.getClientRects().length === 1 &&
                el.parentElement.scrollWidth <= el.parentElement.clientWidth + 1)"""), kind
        line = row.locator(".tower-stats:not(:has(span)), .tower-stats + p")
        expect(line).to_have_count(1)
        assert line.evaluate("""el => {
            const r = document.createRange()
            r.selectNodeContents(el)
            return r.getClientRects().length === 1 && el.scrollWidth <= el.clientWidth + 1
        }"""), kind
        stages = row.locator(".tower-stages")
        stages.scroll_into_view_if_needed()
        numbers = "、".join(str(i) for i, lineup in enumerate(lineups, 1) if kind in lineup)
        check_lineup_text(stages, "出战关卡" + numbers)


def check_hive(page: Page, second: int) -> None:
    # 按缩略图实际内容框量锚点，避免整页看似没越界，标注却跑到了另一段路上。
    lead = (828, 676) if second == 10 else (1408, 289)
    issues = page.locator(PAPER).evaluate("""(paper, turtle) => {
        const bad = []
        const box = paper.getBoundingClientRect()
        const image = paper.querySelector('.fb-hive-map img').getBoundingClientRect()
        const check = (selector,x,y) => {
            const r = paper.querySelector(selector).getBoundingClientRect()
            if (!r.width || !r.height ||
                Math.abs(r.x+r.width/2 - (image.x+image.width*x/1672)) > 1 ||
                Math.abs(r.y+r.height/2 - (image.y+image.height*y/941)) > 1) bad.push([selector,'坐标'])
        }
        check('[data-gun="5"]',1223,500)
        check('[data-gun="9"]',844,367)
        check('.fb-hive-turtle',...turtle)
        for (const gun of paper.querySelectorAll('.fb-hive-gun')) {
            const box=gun.getBoundingClientRect(), badge=gun.querySelector('b').getBoundingClientRect()
            const x=box.x+box.width/2, y=box.y+box.height/2
            if (badge.left<=x && x<=badge.right && badge.top<=y && y<=badge.bottom)
                bad.push([gun.dataset.gun,'编号挡住炮台'])
        }
        for (const el of paper.querySelectorAll('.fb-hive-map,.fb-hive-result,[data-act=fb-timing]')) {
            const r = el.getBoundingClientRect()
            if (r.top < box.top-1 || r.bottom > box.bottom+1 || r.left < box.left-1 ||
                r.right > box.right+1) bad.push([el.className,'图、结果与时机应同屏',r.top,r.bottom])
        }
        return bad
    }""", list(lead))
    assert not issues, (page.viewport_size, second, issues)
    result = page.locator(".fb-hive-result")
    expect(result).to_have_attribute("data-second", str(second))
    early = second == 10
    expect(result).to_contain_text("失守 · 0 灯" if early else "满灯三星 · 10 灯")
    expect(result).to_contain_text("下方直道" if early else "右上弯道")
    expect(result).to_contain_text("5 号 10 发 · 9 号 2 发" if early else "5 号 10 发 · 9 号 10 发")
    expect(page.locator(".fb-hive-why")).to_contain_text("9 号炮有 0 只" if early else "9 号炮有 4 只")
    expect(page.locator(f"{TIMING}[aria-pressed=true]")).to_have_attribute("data-choice", str(second))


def exercise(page: Page, touch: bool, size: tuple[int, int], output: Path, capture: bool) -> None:
    w, h = size
    page.set_viewport_size({"width": w, "height": h})
    find = page.locator

    def press(selector: str) -> None:
        control = find(selector)
        expect(control).to_have_count(1)
        if touch:
            control.tap()
        else:
            control.click()

    def inspect(name: str) -> None:
        check_shape(page)
        if capture:
            page.screenshot(path=output / f"{w}x{h}-{name}.png", animations="disabled", timeout=15000)

    def restore(selector: str, scroll: int | float, keyboard: bool = False) -> None:
        if keyboard:
            page.keyboard.press("Escape")
        else:
            press(BACK)
        expect(find(selector)).to_be_focused()
        expect(find(selector)).to_be_in_viewport()
        actual = find(PAPER).evaluate("p=>p.scrollTop")
        assert abs(actual - scroll) < 2, (size, f"返回 {selector}", scroll, actual)

    if touch:
        press(GUIDE)
    else:
        find(GUIDE).focus()
        page.keyboard.press("Enter")
    expect(find(BOOK)).to_be_visible()
    expect(find(tab("how"))).to_be_focused()
    expect(find(PAPER)).to_contain_text("用萤火")
    expect(find(".catalog").filter(has_text="点蜜晶，换金币和新塔位")).to_contain_text("点名小兽会停下清障")
    expect(find("#fb-subject")).to_have_text("先试豆荚连射")
    expect(find(".fb-suggestion")).to_have_count(3)
    expect(find(entry("towers", "quill"))).to_contain_text("打不到飞行目标")
    expect(find(entry("towers", "pod"))).to_contain_text("扣血 16")
    expect(find(entry("towers", "volt"))).to_contain_text("扣血 22")
    expect(find(entry("towers", "volt"))).to_contain_text("魔抗挡 10 点")
    inspect("how")
    press(entry("hits", "medic"))
    expect(find(PLACE)).to_have_value("nocturne")
    expect(find(entry("towers", "volt"))).to_contain_text("扣血 22")
    expect(find(entry("towers", "quill"))).not_to_contain_text("扣血")
    inspect("medic")
    find(PLACE).select_option("grotto")
    expect(find(PLACE)).to_be_focused()
    expect(find(entry("towers", "fan"))).to_contain_text("只给邻塔加速")
    expect(find(entry("towers", "quill"))).to_have_count(0)
    find(PLACE).select_option("")
    expect(find(entry("towers", "quill"))).to_have_count(1)
    press(BACK)
    expect(find(entry("hits", "medic"))).to_be_focused()
    press(f'{PICK}[data-choice="sanctum"]')
    expect(find("#fb-subject")).to_have_text("先试逐光盏")
    press(entry("stages", "sanctum"))
    expect(find("[data-act=fb-wave][aria-pressed=true]")).to_have_text("10")
    expect(find(entry("enemies", "moth"))).to_contain_text("爆栗炮打不到")
    press(entry("enemies", "moth"))
    press(entry("hits", "moth"))
    expect(find(PLACE)).to_have_value("sanctum")
    expect(find(entry("towers", "nut"))).to_contain_text("打不到飞行目标")
    expect(find(entry("heroes", "king"))).to_contain_text("扣血 128")
    press(BACK)
    press(BACK)
    press(BACK)
    expect(find(entry("stages", "sanctum"))).to_be_focused()
    expect(find(f"{PICK}[aria-pressed=true]")).to_have_attribute("data-choice", "sanctum")
    if not touch:
        find(tab("how")).focus()
        page.keyboard.press("ArrowRight")
        expect(find(tab("towers"))).to_be_focused()
    else:
        press(tab("towers"))
    inspect("towers")
    if size in ((1366, 768), (320, 568), (375, 667)):
        legacy_towers(page)
    press(f'{PICK}[data-choice="对空"]')
    expect(find(".guide .catalog")).to_have_count(4)
    expect(find(entry("towers", "nut"))).to_have_count(0)
    press(entry("towers", "prism"))
    expect(find(PAPER)).to_contain_text("余光")
    press(entry("how", "relay"))
    expect(find(".fb-relay-map img")).to_be_visible()
    expect(find(PAPER)).to_contain_text("9 号豆荚再亮 4 秒")
    expect(find(PAPER)).to_contain_text("17 发")
    inspect("relay")
    press(BACK)
    expect(find(entry("how", "relay"))).to_be_focused()
    press(BACK)
    expect(find(entry("towers", "prism"))).to_be_focused()
    expect(find(f"{PICK}[aria-pressed=true]")).to_have_text("对空")
    press(f'{PICK}[data-choice="全部"]')
    wax = entry("towers", "wax")
    # 将入口放在中间，记录跨页前的真正滚动位置。
    find(wax).evaluate("el=>el.scrollIntoView({block:'center'})")
    origin = find(PAPER).evaluate("p=>p.scrollTop")
    if not touch:
        find(wax).focus()
        page.keyboard.press("Enter")
    else:
        press(wax)
    expect(find(".fb-ranks")).to_contain_text("每秒灼伤")
    inspect("wax")
    snail = entry("enemies", "snail")
    find(snail).evaluate("el=>el.scrollIntoView({block:'center'})")
    scrolled = find(PAPER).evaluate("p=>p.scrollTop")
    press(snail)
    expect(find(PAPER)).to_contain_text("护甲")
    inspect("snail")
    press(entry("hits", "snail"))
    expect(find(entry("towers", "wax"))).to_contain_text("甲挡 7")
    press("[data-act=fb-grade][data-choice='3']")
    expect(find(entry("towers", "wax"))).to_contain_text("扣血 21")
    inspect("first-hit")
    press(BACK)
    expect(find(entry("hits", "snail"))).to_be_focused()
    restore(snail, scrolled, not touch)
    restore(wax, origin, not touch)
    press(tab("enemies"))
    expect(find(".guide .catalog")).to_have_count(12)
    inspect("enemies")
    press(f'{PICK}[data-choice="飞行"]')
    expect(find(".guide .catalog")).to_have_count(2)
    expect(find(entry("enemies", "fox"))).to_have_count(0)
    expect(find(entry("enemies", "medic"))).to_contain_text("魔抗 30%")
    inspect("fliers")
    press(entry("enemies", "moth"))
    expect(find(PAPER)).to_contain_text("满灯也会落败")
    press(entry("stages", "sanctum"))
    expect(find("[data-act=fb-wave][aria-pressed=true]")).to_have_text("10")
    expect(find(".fb-wave-title")).to_contain_text("月冠蛾王现身")
    finale = json.loads((ROOT / "data/levels/10-sanctum.json").read_text(encoding="utf-8-sig"))
    count = sum(group["count"] for group in finale["waves"][-1]["groups"])
    expect(find(".fb-wave-title")).to_contain_text(f"编队 {count} 只")
    expect(find(entry("enemies", "bud"))).to_contain_text("召来 4 只")
    inspect("finale")
    press("[data-act=fb-wave][data-choice='1']")
    expect(find(".fb-wave-title")).to_contain_text("树根上的访客")
    expect(find(entry("enemies", "bud"))).to_have_count(0)
    if not touch:
        page.keyboard.press("End")
        expect(find("[data-act=fb-wave][data-choice='10']")).to_be_focused()
        press(entry("enemies", "bud"))
        page.keyboard.press("Escape")
        expect(find(entry("enemies", "bud"))).to_be_focused()
        expect(find("[data-act=fb-wave][aria-pressed=true]")).to_have_text("10")
    press(BACK)
    expect(find(entry("stages", "sanctum"))).to_be_focused()
    if size == (390, 844):
        page.set_viewport_size(dict(width=h, height=w))
        press(BACK)
        expect(find(entry("enemies", "moth"))).to_be_focused()
        expect(find(entry("enemies", "moth"))).to_be_in_viewport()
        check_shape(page)
        page.set_viewport_size(dict(width=w, height=h))
    press(tab("stages"))
    expect(find(".fb-station")).to_have_count(10)
    inspect("stages")
    hive = entry("stages", "hive")
    find(hive).evaluate("el=>el.scrollIntoView({block:'center'})")
    stages_top = find(PAPER).evaluate("p=>p.scrollTop")
    press(hive)
    press("[data-act=fb-wave][data-choice='7']")
    find(HIVE).evaluate("el=>el.scrollIntoView({block:'center'})")
    lesson_top = find(PAPER).evaluate("p=>p.scrollTop")
    press(HIVE)
    expect(find(HIVE)).to_have_attribute("aria-expanded", "true")
    expect(find(".fb-hive-result")).to_contain_text("670 金")
    expect(find(".fb-hive-lesson")).to_contain_text("不扣资源")
    expect(find(".fb-hive-turtle")).to_have_count(0)
    expect(find(f"{TIMING}[aria-pressed=true]")).to_have_count(0)
    inspect("hive-question")
    if touch:
        press(f"{TIMING}[data-choice='10']")
    else:
        page.keyboard.press("Tab")
        expect(find(f"{TIMING}[data-choice='10']")).to_be_focused()
        page.keyboard.press("Enter")
    check_hive(page, 10)
    inspect("hive-10")
    if touch:
        press(f"{TIMING}[data-choice='20']")
    else:
        page.keyboard.press("ArrowRight")
    check_hive(page, 20)
    inspect("hive-20")
    expect(find(f"{TIMING}[data-choice='20']")).to_be_focused()
    press(entry("towers", "nut"))
    press(BACK)
    expect(find(entry("towers", "nut"))).to_be_focused()
    expect(find(".fb-hive-result")).to_have_attribute("data-second", "20")
    press(f"{TIMING}[data-choice='10']")
    check_hive(page, 10)
    press(HIVE)
    expect(find(HIVE)).to_be_focused()
    expect(find(HIVE)).to_have_attribute("aria-expanded", "false")
    expect(find("[data-act=fb-wave][aria-pressed=true]")).to_have_text("7")
    assert abs(find(PAPER).evaluate("p=>p.scrollTop") - lesson_top) < 2
    press(HIVE)
    press("[data-act=fb-wave][data-choice='8']")
    expect(find("[data-act=fb-wave][aria-pressed=true]")).to_be_focused()
    expect(find("[data-act=fb-wave][aria-pressed=true]")).to_have_text("8")
    expect(find(HIVE)).to_have_attribute("aria-expanded", "false")
    restore(hive, stages_top, not touch)
    press(entry("stages", "meadow"))
    expect(find(HIVE)).to_have_count(0)
    expect(find(entry("enemies", "puff"))).to_contain_text("本关推荐豆荚连射")
    expect(find(".fb-links button")).to_have_count(3)
    press(tab("heroes"))
    expect(find(".fb-hero")).to_have_count(4)
    inspect("heroes")
    press(entry("heroes", "king"))
    expect(find(PAPER)).to_contain_text("160 是理论单发")
    expect(find(PAPER)).to_contain_text("削盾 80、扣血 80")
    inspect("king")
    press(entry("enemies", "crab"))
    press(entry("hits", "crab"))
    expect(find(entry("heroes", "king"))).to_contain_text("削盾 80")
    expect(find(entry("heroes", "king"))).to_contain_text("扣血 80")
    press(tab("how"))
    press(entry("how", "armor"))
    expect(find(PAPER)).to_contain_text("物抗挡物理，魔抗挡魔法")
    expect(find(PAPER)).to_contain_text("仅地塔打不到")
    expect(find(PAPER)).to_contain_text("续玩旧局")
    inspect("armor")
    press(BACK)
    if touch:
        press(CLOSE)
    else:
        page.keyboard.press("Escape")
    expect(find(BOOK)).not_to_be_visible()
    expect(find(GUIDE)).to_be_focused()


def verify(browser: Browser, dist: Path, out: Path, sizes: list[tuple[int, int]], touch: bool, version: int) -> None:
    state, raw = guest(version)
    errors, requested = [], []

    def serve(route: Route) -> None:
        request = route.request
        path = unquote(urlsplit(request.url).path.lstrip("/")) or "index.html"
        file = (dist / path).resolve()
        if request.method == "GET" and request.url.startswith(ORIGIN + "/") and file.is_relative_to(dist) and file.is_file():
            requested.append(path)
            route.fulfill(path=file)
        else:
            errors.append(f"拦截了非本机构建请求或缺失文件 {path}")
            route.abort()

    with browser.new_context(
        has_touch=touch, is_mobile=touch, device_scale_factor=2 if touch else 1,
        viewport=dict(width=sizes[0][0], height=sizes[0][1]), storage_state=state,
        service_workers="block", reduced_motion="reduce",
    ) as context:
        context.route("**/*", serve)
        page = context.new_page()
        page.set_default_timeout(6000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(ORIGIN + "/", wait_until="networkidle")
        expect(page.locator(".home [data-act=start]")).to_contain_text("继续第 1 波")
        assert page.evaluate("localStorage.getItem('project10086.run')") == raw
        assert "art/visitors.webp" not in requested and "art/branches.webp" not in requested
        assert not any(path.startswith("assets/fieldbook-") for path in requested)
        for size in sizes:
            try:
                exercise(page, touch, size, out, size in ((1366, 768), (390, 844), (844, 390), (320, 320)))
                assert page.evaluate("localStorage.getItem('project10086.run')") == raw
                expect(page.locator(".home [data-act=start]")).to_contain_text("继续第 1 波")
                assert not errors, errors
                print(f"{size[0]}×{size[1]} {'触摸' if touch else '键盘和鼠标'}通过，v{version} 断点未变", flush=True)
            except Exception:
                page.screenshot(path=out / f"{size[0]}x{size[1]}-failure.png", animations="disabled")
                if errors:
                    print(errors, file=sys.stderr)
                raise


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=DIST)
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--size", action="append", help="按宽x高指定，可重复")
    args = parser.parse_args()
    sizes = [tuple(map(int, value.split("x"))) for value in args.size] if args.size else SIZES
    dist = args.dist.resolve()
    if not (dist / "index.html").is_file():
        parser.error("缺少 Web 构建入口")
    args.out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as driver, driver.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
        print(f"Chromium {browser.version} 静音无头，本地构建，隔离游客，禁止外部请求", flush=True)
        for touch in (False, True):
            batch = [size for size in sizes if (size[0] < 1200) == touch]
            if batch:
                verify(browser, dist, args.out, batch, touch, 4 if touch else 1)
        # 旧局走完全部尺寸，新局在首个尺寸复核全链路，证据目录分开。
        current = args.out / "v5"
        current.mkdir(exist_ok=True)
        verify(browser, dist, current, sizes[:1], sizes[0][0] < 1200, 5)


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    main()
