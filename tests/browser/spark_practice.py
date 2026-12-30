"""从空白游客档打到第一次破晶，练习点灯后回到同一局实战。"""

import argparse
import json
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import Browser, Page, expect, sync_playwright

import play
from first_run import check_controls
from spark_input import SparkInput

SIZES = ("1366x768", "1920x1080", "320x568", "568x320", "390x844", "844x390", "320x320", "768x1024")
PAUSE = "[data-act=pause]"
GUIDE = "#panel [data-act=replay-guide]"
FOLLOW = "#panel [data-act=practice-follow]"
SOURCE = "#practice-spark"
BOARD = ".spark-board"
NEIGHBOURS = ((0, 1), (0, 1, 2), (1, 2))


class PracticeDrag(SparkInput):
    """复用实战的指针序列，练习用自己的起点和落点。"""

    def down(self) -> tuple[float, float]:
        x, y = self.center(SOURCE)
        if self.touch:
            self.cdp = self.page.context.new_cdp_session(self.page)
            self.cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        else:
            self.page.mouse.move(x, y)
            self.page.mouse.down()
        self.position = x, y
        self.check("cancel")
        return self.position

    def check(self, state: str, target: int | None = None) -> None:
        expect(self.find(BOARD)).to_have_attribute("data-state", state)
        lit = self.find("[data-drill].lit").evaluate_all("nodes => nodes.map(n => +n.dataset.drill).sort()")
        wanted = NEIGHBOURS[target] if target is not None else ()
        assert tuple(lit) == wanted, (state, target, lit)
        if target is not None:
            expect(self.find("[data-drill].origin")).to_have_attribute("data-drill", str(target))
            expect(self.find("#practice-tip strong")).to_contain_text(f"点亮 {len(wanted)} 座")
            expect(self.find("[data-drill] b:visible")).to_have_count(len(wanted))
            if state == "done":
                expect(self.find("#practice-tip strong")).to_contain_text("射速翻倍 6 秒")

    def preview(self, target: int) -> None:
        self.move(*self.center(f'[data-drill="{target}"]'), steps=3)
        self.check("aim", target)
        assert self.find(SOURCE).evaluate("key => getComputedStyle(key, '::after').content.includes('取消')")


def check_layout(page: Page) -> None:
    check_controls(page, "#panel button")
    expect(page.locator("[data-drill]")).to_have_count(3)
    expect(page.locator("#practice-tip")).to_be_in_viewport(ratio=1)
    expect(page.locator(".practice-safe")).to_be_in_viewport(ratio=1)
    for item in page.locator(f"{SOURCE}, [data-drill], .practice-guide button").all():
        expect(item).to_be_in_viewport(ratio=1)
        box = item.bounding_box()
        assert box and min(box["width"], box["height"]) >= 43.95, (page.viewport_size, box)
    assert page.locator(BOARD).evaluate("el => el.scrollWidth <= el.clientWidth + 1"), page.viewport_size


def rotate(page: Page, width: int, height: int) -> None:
    page.set_viewport_size({"width": width, "height": height})
    page.wait_for_function("""([w, h]) => {
        const canvas = document.querySelector('#world')
        return canvas.width === w * devicePixelRatio && canvas.height === h * devicePixelRatio
    }""", arg=[width, height], polling=25)


def checkpoint(page: Page) -> dict[str, str | None]:
    # 只观察隔离游客在暂停时留下的原文，练习阶段连暂停/继续记录也不能增加。
    return page.evaluate("""() => Object.fromEntries(['run', 'watch', 'profile'].map(
        key => [key, localStorage.getItem('project10086.' + key)]))""")


def exercise(browser: Browser, url: str, out: Path, size: str) -> None:
    width, height = map(int, size.split("x"))
    touch = width < 1000
    viewport = {"width": width, "height": height}
    errors: list[str] = []
    with browser.new_context(
        viewport=viewport, has_touch=touch, is_mobile=touch, service_workers="block",
        device_scale_factor=2 if width in (390, 844) else 1,
        reduced_motion="reduce" if width in (320, 768, 1920) else "no-preference",
    ) as context:
        context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
        context.add_init_script(play.FRAMES + """
          window.practiceInputs = []
          for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click']) {
            addEventListener(type, event => {
              if (!event.isTrusted || !event.target.closest('#panel')) return
              const el = event.target.closest('button') ?? event.target
              practiceInputs.push([type, el.dataset.act || el.id, event.pointerType])
            }, true)
          }
        """)
        page = context.new_page()
        page.set_default_timeout(5000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("response", lambda r: errors.append(f"{r.status} {r.url}") if r.status >= 400 else None)
        game = play.Meadow(page, touch)
        find = game.find
        drag = PracticeDrag(page, touch)

        def shot(name: str) -> None:
            page.screenshot(path=out / f"{size}-{name}.png", animations="disabled")

        def enter() -> None:
            game.click(GUIDE)
            expect(find(".spark-school")).to_be_visible()
            expect(find("#panel-title")).to_have_text("萤火点灯")
            expect(find(FOLLOW)).to_contain_text("回战场跟练")
            expect(find(SOURCE)).to_be_focused()
            drag.check("idle")

        def frozen() -> None:
            game.advance(48)
            expect(find("#panel")).to_be_visible()
            expect(find("#cash")).to_have_text(cash)
            expect(find("#life")).to_have_text("10")
            expect(find("#speed")).to_have_text("1×")
            expect(find("#charge")).to_have_text(charge)
            if charge == "1":
                expect(find("#light-time")).to_be_hidden()
            else:
                expect(find("#light-time")).to_have_text("×2 6s")
            assert checkpoint(page) == saved, "练习期间战斗断点、追踪或教学进度有变化"

        try:
            page.goto(url, wait_until="networkidle")
            game.click(".home [data-act=start]")
            game.click(PAUSE)
            expect(find(GUIDE)).to_contain_text("新手指引")
            game.click(GUIDE)
            expect(find("#panel")).to_be_hidden()
            expect(find("#lesson")).to_have_attribute("data-step", "site")
            for site in (2, 3):
                game.site(site)
                game.click("[data-kind=pod]")
            game.site(8)
            game.click("#launch")
            expect(find("#wave")).to_have_text("第 1 / 10 波")
            game.advance(19)  # 首帧定时，随后 18 帧共 4.5 秒。
            expect(find("#lesson")).to_have_attribute("data-step", "spark")
            game.click(PAUSE)
            saved = checkpoint(page)
            charge = "1"
            cash = find("#cash").inner_text()
            assert cash == "45"
            assert saved["run"] and json.loads(saved["run"])["tick"] == 135
            enter()
            shot("idle")
            check_layout(page)
            game.click(SOURCE)
            drag.check("idle")
            game.click('[data-drill="1"]')
            drag.check("idle")
            frozen()

            # 途中先经过另一端和中塔。仅最后悬停的塔决定名单，反复练习仍可用同一枚。
            for target in (2, 0, 1):
                drag.down()
                drag.preview(0 if target == 2 else 2)
                drag.preview(1)
                if target != 1:
                    drag.preview(target)
                if target == 2:
                    shot("aim-right")
                drag.up()
                drag.check("done", target)
                frozen()
            shot("done")
            check_layout(page)

            box = find(BOARD).bounding_box()
            assert box
            empty = box["x"] + 12, box["y"] + box["height"] - 24
            for cancel in (drag.center(SOURCE), empty, drag.center(FOLLOW)):
                drag.down()
                drag.preview(1)
                drag.move(*cancel, steps=3)
                drag.check("cancel")
                drag.up()
                drag.check("idle")
            if touch:
                drag.down()
                drag.preview(1)
                assert drag.cdp
                drag.cdp.send("Input.dispatchTouchEvent", {"type": "touchCancel", "touchPoints": []})
                drag.cdp.detach()
                drag.cdp = None
                drag.check("idle")
                # 第二根手指落在跟练键，不能把这次中断变成返回战场。
                drag.down()
                drag.preview(1)
                assert drag.cdp
                x, y = drag.position
                x2, y2 = drag.center(FOLLOW)
                drag.cdp.send("Input.dispatchTouchEvent", {
                    "type": "touchStart",
                    "touchPoints": [{"x": x, "y": y, "id": 0}, {"x": x2, "y": y2, "id": 1}],
                })
                drag.check("idle")
                drag.up()
                drag.check("idle")
            if width != height:
                drag.down()
                drag.preview(0)
                rotate(page, height, width)
                drag.check("idle")
                drag.up()
                drag.check("idle")
                check_layout(page)
                rotate(page, width, height)
            frozen()
            game.click("#panel .close")
            expect(find(GUIDE)).to_be_focused()
            frozen()
            game.click("#panel .middle")
            expect(find("#panel")).to_be_hidden()
            expect(find("#lesson")).to_have_attribute("data-step", "spark")
            game.click("[data-act=skip-lesson]")
            game.advance(3)
            game.click(PAUSE)
            cash = find("#cash").inner_text()
            resumed = checkpoint(page)
            assert resumed["run"] and json.loads(resumed["run"])["tick"] == 150

            # 奖章追踪时沿用挑战自己的提示，解除后才提供练习。
            find("#watch-choice").select_option("prism-meadow")
            expect(find(GUIDE)).to_have_count(0)
            expect(find(".medal-control")).to_contain_text("点灯 0/1")
            assert checkpoint(page)["watch"]
            find("#watch-choice").select_option("")
            saved = checkpoint(page)
            assert not saved["watch"]
            enter()
            for key in ("x", "j", "v", "l"):
                page.keyboard.press(key)
            page.keyboard.press("ArrowLeft")
            drag.check("aim", 0)
            page.keyboard.press("ArrowRight")
            drag.check("aim", 1)
            page.keyboard.press("Enter")
            drag.check("done", 1)
            frozen()
            page.keyboard.press("Escape")
            expect(find(GUIDE)).to_be_focused()
            frozen()

            enter()
            game.click(".practice-guide [data-act=close]")
            expect(find(GUIDE)).to_be_focused()
            frozen()
            enter()
            game.click(FOLLOW)
            expect(find("#panel")).to_be_hidden()
            expect(find("#lesson")).to_have_attribute("data-step", "spark")
            assert checkpoint(page) == saved
            shot("follow")
            game.spark.drop(3, count=2)
            shot("battle")
            game.click(PAUSE)
            saved = checkpoint(page)
            run = saved["run"]
            assert run
            lights = [
                (r["tick"], r["command"]["site"]) for r in json.loads(run)["record"]
                if r["command"]["op"] == "light"
            ]
            assert lights == [(150, 3)], lights
            # 即使本局已用光萤火也能练习，原塔的加速剩余时间必须保持不变。
            charge = "0"
            enter()
            drag.down()
            drag.preview(1)
            drag.up()
            drag.check("done", 1)
            frozen()
            page.keyboard.press("Escape")
            expect(find(GUIDE)).to_be_focused()
            frozen()
            presses = page.evaluate("""practiceInputs.filter(
                ([type, id]) => type === 'pointerdown' && id === 'practice-spark')""")
            assert {p[2] for p in presses} == ({"touch"} if touch else {"mouse"})
            assert not errors, errors
            print(size, "模拟触控" if touch else "鼠标", "练习、取消、键盘、暂停续玩及实战一次点灯通过", flush=True)
        except Exception:
            shot("fault")
            print(size, "末次输入", page.evaluate("practiceInputs?.slice(-6)"), flush=True)
            raise


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=play.DIST)
    parser.add_argument("--sizes", nargs="+", default=SIZES, metavar="WIDTHxHEIGHT")
    parser.add_argument("--out", type=Path, default=play.ROOT / "test-results" / "spark-practice")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    with patch.object(play, "DIST", args.dist.resolve()), play.serve_build() as url, sync_playwright() as pw:
        with pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
            print(f"Chromium {browser.version} 无头、静音、本机回环、受控帧", flush=True)
            for size in args.sizes:
                exercise(browser, url, args.out, size)


if __name__ == "__main__":
    main()
