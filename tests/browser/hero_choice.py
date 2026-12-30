"""在隔离的 Web 构建上选择守灯英雄，用免费首礼、成长和月卡换取第一款星露框。"""

import argparse
import sys
from datetime import datetime, timezone
from pathlib import Path

from festival import CHECK
from guardhall import BACK, BOOK, DOOR, EQUIP, GROWTH, LAYOUT, ORIGIN, PICK, SIZES, TAB
from nobility import CLAIM, CONFIRM, DAWN, Camp
from play import DIST, ROOT
from playwright.sync_api import Browser, Route, expect, sync_playwright
from startup import MIME, bundle

OUT = ROOT / "test-results" / "rc0100" / "lodge"


def exercise(game: Camp, out: Path, size: str):
    page, find = game.page, game.find
    panel = find("#panel")

    def choose(selector):
        if game.touch:
            game.click(selector)
        else:
            find(selector).press("Enter")
        expect(panel).not_to_have_attribute("aria-busy", "true")

    def inspect(scene):
        page.evaluate("document.fonts.ready")
        errors = panel.evaluate(LAYOUT) if find(".guardhall").count() else page.evaluate(CHECK, True)
        if find(".roster").count():
            assert panel.evaluate("""p => {
                const rect = key => p.querySelector(key).getBoundingClientRect()
                const tag = rect('.guard-banner')
                const book = rect('.hall-book')
                return tag.left >= 0 && tag.right <= innerWidth &&
                    (tag.right <= book.left || tag.bottom <= book.top)
            }"""), (size, scene, "英雄状态牌被裁切或遮挡")
        page.screenshot(path=out / f"{size}-{scene}.png", scale="css", animations="disabled")
        assert not errors, (size, scene, errors)

    choose(DOOR)
    for key, role, primary, ultimate, level, target in (
        ("guo", "击退", "物理", "物理", "晴风草甸", "第 3 波，飞耳狐"),
        ("wei", "减速", "魔法", "纯减速", "风车麦丘", "第 2 波，灰籽团"),
        ("xu", "增伤", "魔法", "魔法", "丹枫瀑布", "第 9 波，暮冠兽"),
        ("king", "狙击", "物理", "物理", "蓝伞夜径", "第 3 波，露珠医"),
    ):
        choose(PICK.format(key))
        expect(find(PICK.format(key))).to_be_focused()
        expect(find(PICK.format(key))).to_have_accessible_description(role)
        expect(find(".guard-banner b")).to_have_text(
            "出战中" if key == "guo" else "未招募" if key == "king" else "待出战"
        )
        expect(find(".field-tip")).to_contain_text(level)
        expect(find(".field-tip")).to_contain_text(target)
        expect(find(".move-type")).to_have_count(2)
        for move, damage in enumerate((primary, ultimate)):
            mark = find(".move-type").nth(move)
            expect(mark).to_contain_text(damage)
            expect(mark).to_contain_text("地空")
        inspect(key)
    assert not game.saved(), "查看招式或关卡改变了小队"
    choose(BOOK)
    expect(find(".story-prose")).to_be_focused()
    choose(".story-page .squad-primary")
    expect(find(".story-prose")).to_have_accessible_name("少了一颗金蛋")
    page.keyboard.press("Escape")
    expect(find(BOOK)).to_be_focused()
    choose(".roster [data-act=festival]")
    expect(find(".gilded")).to_contain_text("每发 8 点")
    inspect("m14")
    choose(".skill-switch [data-pose=awm]")
    expect(find(".gilded")).to_contain_text("单发 160 点")
    inspect("awm")
    choose(".poster [data-act=first-gift]")
    expect(find(".gift-unlock")).to_contain_text("松叶名片框")
    inspect("gift")
    page.keyboard.press("Escape")
    expect(find(".skill-switch [data-pose=awm]")).to_have_attribute("aria-pressed", "true")
    expect(find(".poster [data-act=first-gift]")).to_be_focused()
    assert not game.saved(), "取消首礼后仍发了奖励"
    choose(".poster [data-act=first-gift]")
    choose(CONFIRM)
    game.saved(firstGift=True, hero="guo", points=6, dew=1)
    inspect("joined")
    choose(".poster [data-act=king-equip]")
    expect(find(".guard-banner b")).to_have_text("出战中")
    game.saved(hero="king")
    choose(PICK.format("xu"))
    choose(EQUIP)
    game.saved(hero="xu")
    expect(find(".roster [data-act=leader-play]")).to_be_focused()
    expect(find(".guard-progress [data-won=true]")).to_have_count(0)
    inspect("equipped")
    choose(GROWTH)
    expect(find(".frame-goal")).to_contain_text("晨曦名片框")
    expect(find(".frame-goal")).to_contain_text("还差 5 星露")
    inspect("growth")
    choose('[data-act=noble-pay][data-amount="128"]')
    expect(find(".gift-unlock")).to_contain_text("蜜金名片框")
    inspect("level-gift")
    choose(CONFIRM)
    game.saved(points=134, dew=5)
    choose(TAB.format("noble-card"))
    expect(find(".frame-goal")).to_contain_text("还差 1 星露")
    choose("[data-act=card-open]")
    choose(CLAIM)
    game.saved(dew=6)
    expect(find(".frame-goal")).to_contain_text("可用 6 星露兑换")
    inspect("ready")
    choose(".frame-goal")
    expect(find(DAWN)).to_be_enabled()
    inspect("frames")
    choose(DAWN)
    expect(find("[data-balance-after]")).to_have_text("兑换后剩余 0 星露")
    inspect("purchase")
    page.keyboard.press("Escape")
    expect(find(DAWN)).to_be_focused()
    game.saved(dew=6, frame="plain")
    choose(DAWN)
    choose("[data-act=frame-confirm]")
    game.saved(dew=0, frame="dawn", owned=["dawn"])
    expect(find(DAWN)).to_have_attribute("aria-pressed", "true")
    expect(find("[data-frame-count]")).to_contain_text("4 / 8")
    choose(TAB.format("nobles"))
    expect(find(".frame-goal")).to_contain_text("极光名片框")
    expect(find(".frame-goal")).to_contain_text("还差 15 星露")
    choose(BACK)
    expect(find(GROWTH)).to_be_focused()
    choose(BACK)
    expect(find(DOOR)).to_be_focused()


def visit(browser: Browser, files: dict[str, bytes], width: int, height: int):
    size = f"{width}x{height}"
    touch = width < 1000
    errors = []

    def serve(route: Route):
        req = route.request
        name = req.url.removeprefix(ORIGIN).split("?", 1)[0] or "index.html"
        if req.url.startswith(ORIGIN) and req.method == "GET" and name in files:
            return route.fulfill(body=files[name], content_type=MIME[Path(name).suffix])
        errors.append("构建缺少资源或发起了站外请求")
        route.abort()

    with browser.new_context(
        viewport={"width": width, "height": height}, has_touch=touch, is_mobile=touch,
        reduced_motion="reduce", service_workers="block",
    ) as context:
        context.route("**/*", serve)
        context.add_init_script("Object.defineProperty(window, 'AudioContext', {value: undefined})")
        context.on("weberror", lambda _: errors.append("脚本异常"))
        context.set_default_timeout(4500)
        page = context.new_page()
        page.clock.set_fixed_time(datetime(2026, 12, 30, 4, tzinfo=timezone.utc))
        try:
            page.goto(ORIGIN, wait_until="networkidle")
            exercise(Camp(page, touch), OUT, size)
            assert not errors, (size, errors)
        except Exception:
            page.screenshot(path=OUT / f"{size}-failure.png", scale="css", animations="disabled")
            raise


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    parser.add_argument("--sizes", nargs="+", default=["1366x768", "390x844", "844x390", "320x320", "320x568"])
    args = parser.parse_args()
    targets = [(w, h) for w, h in SIZES if f"{w}x{h}" in args.sizes]
    if not __debug__ or len(targets) != len(set(args.sizes)):
        parser.error("请开启断言并选择有效尺寸")
    OUT.mkdir(parents=True, exist_ok=True)
    files, report = bundle(args.dist)
    print(report)
    with sync_playwright() as playwright:
        with playwright.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
            for width, height in targets:
                visit(browser, files, width, height)
                print(f"{width}x{height} 小队选人、战技、免费首礼和星露换框通过")
