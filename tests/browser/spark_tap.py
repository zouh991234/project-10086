"""从双桥第六波接手，轻点萤火只能示范拖动。python -B tests/browser/spark_tap.py --dist dist"""

import argparse
import json
from pathlib import Path
from unittest.mock import patch

import medals
from bridge_route import STEPS
from campaign import FRAMES, Campaign
from lesson import check_spark_markers
from play import DIST, ROOT
from playwright.sync_api import Browser, expect, sync_playwright


def brook(taught: bool) -> dict:
    # 从已有三塔路线的第五波歇息开始，游戏自行还原塔、金币、萤火和波次。
    state = medals.initial_state()
    local = state["origins"][0]["localStorage"]
    profile = json.loads(local[0]["value"])
    profile.update(stars={"meadow": 3, "mill": 3}, taught=taught)
    local[0]["value"] = json.dumps(profile)
    record = [{"tick": tick, "command": cmd} for tick, cmd in STEPS if tick <= 2702]
    run = dict(version=1, levelId="brook", seed=10086, speed=1, tick=2702, record=record)
    local.append({"name": "project10086.run", "value": json.dumps(run)})
    return state


def exercise(browser: Browser, out: Path, touch: bool) -> None:
    w, h = (390, 844) if touch else (1366, 768)
    with browser.new_context(
        viewport={"width": w, "height": h}, is_mobile=touch, has_touch=touch,
        storage_state=brook(taught=touch), reduced_motion="no-preference" if touch else "reduce",
        service_workers="block",
    ) as context:
        context.route("**/*", medals.serve)
        context.add_init_script(FRAMES)
        errors = []
        context.on("weberror", lambda event: errors.append(str(event.error)))
        page = context.new_page()
        page.goto(medals.ORIGIN, wait_until="networkidle")
        game = Campaign(page, touch)
        find = game.find
        cue = find("#lesson[data-tap]")
        game.click(".home [data-act=start]")
        expect(find("#location")).to_have_text("莓溪双桥")
        page.evaluate("renderStart()")
        expect(find("#launch")).to_be_visible()
        expect(find("#charge")).to_have_text("4")
        game.click("#wings")
        assert not cue.count()
        expect(find("#announcements")).to_contain_text("萤火先留着")

        page.evaluate("playUntil([298,0,0,0])")
        expect(find("#wave")).to_have_text("第 6 / 8 波")
        expect(find("#lesson")).to_be_hidden()
        game.click("#wings")
        game.spark.closed()
        # 先指向能一并点亮邻塔的 3 号塔，再由玩家改选远处的 5 号塔。
        expect(cue).to_be_visible()
        check_spark_markers(page, 2, reduced=not touch, tapped=True)
        expect(cue.locator(".lesson-note")).to_be_hidden()
        expect(find("#announcements")).to_contain_text("按住萤火拖到攻击塔上，松手加速")
        tour = cue.locator(".spark-tour")
        if touch:
            expect(tour).to_have_css("animation-iteration-count", "1")
        else:
            expect(tour).to_have_css("animation-name", "none")
            expect(tour).not_to_have_css("transform", "none")
        game.check_sites()
        game.site(4)
        expect(find(".manage")).to_be_visible()
        # 点塔只打开管理栏，示范终点跟随这座塔，仍须从萤火键拖出。
        check_spark_markers(page, 4, reduced=not touch, tapped=True)
        assert tour.evaluate("""el => {
          const r = document.querySelector('#targets [data-site="4"]').getBoundingClientRect()
          const x = parseFloat(el.style.left) + parseFloat(el.style.getPropertyValue('--to-x'))
          const y = parseFloat(el.style.top) + parseFloat(el.style.getPropertyValue('--to-y'))
          return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
        }""")
        expect(find("#charge")).to_have_text("4")
        assert not cue.get_attribute("data-slow")
        page.screenshot(path=out / f"{w}x{h}-tap.png")
        game.spark.down()
        assert not cue.count()
        expect(find(".manage")).to_be_hidden()
        game.spark.aim(4)
        game.spark.cancel()
        assert not cue.count()
        expect(find(".manage")).to_be_visible()
        expect(find("#charge")).to_have_text("4")

        game.click("#wings")
        assert cue.count()
        page.set_viewport_size({"width": h, "height": w})
        page.wait_for_function("document.querySelector('#world').width === innerWidth", polling=30)
        assert not cue.count()
        # 转屏后沿用选中的塔，触屏也要覆盖静态手势和新的落点投影。
        game.click("#wings")
        assert cue.count()
        if touch:
            page.emulate_media(reduced_motion="reduce")
        check_spark_markers(page, 4, reduced=True, tapped=True)
        expect(find("#charge")).to_have_text("4")
        expect(find("#lesson[data-slow]")).to_have_count(0)
        page.screenshot(path=out / f"{h}x{w}-tap-reduced.png")
        if touch:
            page.emulate_media(reduced_motion="no-preference")
            expect(tour).to_have_css("animation-iteration-count", "1")
        game.command({"op": "pause"})
        assert not cue.count()
        find("#watch-choice").select_option(value="bridge-watch")
        game.command({"op": "resume"})
        game.click("#wings")
        assert not cue.count()
        expect(find("#announcements")).to_contain_text("当前挑战要求全程不点灯")
        game.command({"op": "pause"})
        find("#watch-choice").select_option(value="")
        game.command({"op": "resume"})
        game.click("#wings")
        assert cue.count()
        expect(cue).to_have_count(0, timeout=3500)
        expect(find("#charge")).to_have_text("4")
        game.spark.drop(4)
        game.command({"op": "pause"})
        run = page.evaluate("JSON.parse(localStorage.getItem('project10086.run'))")
        lights = [row for row in run["record"] if row["command"]["op"] == "light"]
        assert lights == [{"tick": 3000, "command": {"op": "light", "site": 4}}], lights
        assert not errors, errors
        print(f"{w}×{h} 双桥轻点示范、选塔、重新拿起、转屏、追踪、自动收起与仅一次点灯通过")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    dist = parser.parse_args().dist.resolve()
    root = ROOT / "test-results" / "spark-tap" / dist.name
    root.mkdir(parents=True, exist_ok=True)
    with patch.object(medals, "DIST", dist), sync_playwright() as pw:
        with pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
            for touch in (True, False):
                exercise(browser, root, touch)
