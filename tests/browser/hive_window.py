"""蜂蜜回廊合波后第 10 秒和第 20 秒点亮双炮。四局从同一份 v5 指令断点续玩。

python -B tests/browser/hive_window.py --dist dist
用本地构建和独立游客档。帧时间受控，继续、提前迎战和拖放走浏览器输入。
"""

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import Browser, expect, sync_playwright

import hero_skills
import medals
from campaign import FRAMES
from hero_skills import BUTTON, START, HeroGame
from play import DIST, ROOT

OUT = ROOT / "test-results" / "rc0100" / "studies" / "hive"


def load_case() -> tuple[dict, dict]:
    study = json.loads(subprocess.check_output(
        ["node", "--import", "tsx", "tools/hive-study.ts", "--json"],
        cwd=ROOT, env={**os.environ, "TSX_DISABLE_CACHE": "1"},
    ))
    assert (study["level"], study["leader"], study["rules"], study["hz"]) == ("hive", "guo", "current", 30)
    case, = [item for item in study["cases"] if item["seed"] == 10086]
    start, record = case["merged"]["start"], case["merged"]["record"]
    assert (start["tick"], start["live"], start["gold"]) == (6298, 26, 545)
    assert record[-1] == {"tick": start["tick"], "command": {"op": "rush"}}
    assert all(row["command"]["op"] not in ("hero", "guard", "light", "rush") for row in record[:-1])
    for name, offset, hearts, stars, targets, shots, end in (
        ("early", 300, 0, 0, (10, 0), (10, 2), 7358),
        ("late", 600, 10, 3, (25, 4), (10, 10), 7383),
    ):
        plan = case[name]
        lamp = plan["lamp"]
        assert plan["start"] == start and (plan["hearts"], plan["stars"]) == (hearts, stars)
        assert lamp["offset"] == offset and lamp["tick"] == start["tick"] + offset
        assert plan["tick"] == end
        assert [gun["site"] for gun in lamp["guns"]] == [4, 8]
        assert tuple(gun["targets"] for gun in lamp["guns"]) == targets
        assert tuple(gun["shots"] for gun in lamp["guns"]) == shots
        assert plan["record"] == [*record, {"tick": lamp["tick"], "command": {"op": "light", "site": 4}}]
    run = {
        "version": 5, "guardian": study["leader"], "levelId": study["level"], "seed": case["seed"],
        "tick": start["tick"], "speed": 1, "record": record,
    }
    return run, case


def exercise(browser: Browser, run: dict, plan: dict, touch: bool) -> None:
    w, h = (390, 844) if touch else (1366, 768)
    pointer = "touch" if touch else "mouse"
    offset = plan["lamp"]["offset"]
    label = f"{w}x{h}-{pointer}-{offset // 30}s"
    state = medals.initial_state()
    local = state["origins"][0]["localStorage"]
    profile = json.loads(local[0]["value"])
    profile["stars"] = {level["id"]: 1 for level in medals.LEVELS[:3]}
    local[0]["value"] = json.dumps(profile)
    incoming = {**run, "record": run["record"][:-1]}
    local.append({"name": "project10086.run", "value": json.dumps(incoming)})
    with browser.new_context(
        viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch, device_scale_factor=2 if touch else 1,
        storage_state=state, service_workers="block",
    ) as context:
        context.route("**/*", medals.serve)
        context.add_init_script(FRAMES + """
          window.hiveDrags = []
          addEventListener('pointerdown', e => {
            if (e.isTrusted && e.target.closest('#wings')) hiveDrags.push(e.pointerType)
          }, true)
        """)
        page = context.new_page()
        page.set_default_timeout(6000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        game = HeroGame(page, touch)
        find = game.find
        page.goto(medals.ORIGIN + "/", wait_until="networkidle")
        expect(find(START)).to_contain_text("继续第 7 波")
        expect(find(START)).to_contain_text("蜂蜜回廊")
        game.click(START)
        expect(find("#world")).to_be_visible()
        expect(find("#wave")).to_have_text("第 7 / 8 波")
        page.evaluate("renderStart()")
        assert game.stored("run") == incoming
        game.click("#forecast")
        turn = "右下弯" if touch else "右上弯"
        expect(find(".rush-risk")).to_have_text(f"等领头龟到{turn}，点亮两座炮")
        expect(find("#panel [data-act=rush]")).to_be_in_viewport()
        game.shot(f"{label}-rush")
        game.click("#panel [data-act=rush]")
        expect(find("#wave")).to_have_text("7、8 波同守")
        # 打开并确认来袭预告时，浏览器在同一步写入暂停与恢复。其余指令须和无画面模拟完全相同。
        menu = [{"tick": run["tick"], "command": {"op": op}} for op in ("pause", "resume")]
        run = {**run, "record": [*incoming["record"], *menu, run["record"][-1]]}
        after = [*run["record"], plan["record"][-1]]
        expect(find("#speed")).to_have_text("1×")
        expect(find("#life")).to_have_text("10")
        expect(find("#cash")).to_have_text(str(plan["start"]["gold"]))
        expect(find(BUTTON)).to_have_attribute("data-hero", "guo")
        for site in (4, 8):
            expect(find(f'#targets [data-site="{site}"]')).to_have_attribute("aria-label", f"{site + 1} 号爆栗炮 1 级")
        page.evaluate("renderStart()")
        assert game.stored("run") == run

        # 续玩首帧计 0。每 300 步停在自动保存点，核对真实步号及点灯前的共同指令。
        for tick in range(300, offset + 1, 300):
            game.until(tick)
        before = {**run, "tick": run["tick"] + offset}
        assert game.stored("run") == before
        expect(find("#charge")).to_have_text("4")
        expect(find("#light-time")).to_be_hidden()
        game.shot(f"{label}-before")

        def preview() -> None:
            page.evaluate("renderStart()")
            expect(find("[data-boost-site]")).to_have_count(2)
            for site in (4, 8):
                badge = find(f'[data-boost-site="{site}"]:not(.relay)')
                expect(badge).to_have_text("×2")
                expect(badge).to_be_in_viewport(ratio=1)
            assert game.stored("run") == before
            game.shot(f"{label}-aim")

        game.spark.drop(4, 2, preview=preview)
        assert page.evaluate("hiveDrags") == [pointer]
        assert game.stored("run") == {**before, "record": after}
        expect(find("#light-time")).to_have_attribute("data-count", "2")
        game.until(offset + 1)
        game.shot(f"{label}-lit")

        end = plan["tick"] - run["tick"]
        game.until(end - 1)
        assert game.stored("run")["record"] == after
        game.until(end, result=True)
        won = plan["stars"] == 3
        expect(find("#panel-title")).to_have_text("守护成功" if won else "星灯熄灭了")
        report = find(".outcome.won" if won else ".outcome.lost")
        expect(report.locator("h3")).to_have_text("蜂蜜回廊")
        expect(report.locator(".stars .earned")).to_have_count(plan["stars"])
        expect(report.locator(".results > span").first).to_have_text(f'{plan["hearts"]}/10')
        expect(report).to_contain_text(f'拦下 {plan["stats"]["kills"]} 只')
        game.shot(f"{label}-result")
        assert not errors, (label, errors)
        print(label, f'第 {before["tick"]} 步点亮 5、9 号炮，萤火 4→3，'
              f'第 {plan["tick"]} 步 {plan["stars"]} 星，灯火 {plan["hearts"]}/10', flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST, help="冻结的普通 Web 构建目录")
    parser.add_argument("--out", type=Path, default=OUT, help="test-results 下的截图目录")
    args = parser.parse_args()
    dist, out = args.dist.resolve(), args.out.resolve()
    if not (dist / "index.html").is_file():
        raise FileNotFoundError(dist / "index.html")
    if not out.is_relative_to((ROOT / "test-results").resolve()):
        parser.error("--out 须位于 test-results 下")
    run, case = load_case()
    out.mkdir(parents=True, exist_ok=True)
    with patch.object(medals, "DIST", dist), patch.object(hero_skills, "OUT", out), sync_playwright() as pw:
        with pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
            print(f'Chromium {browser.version} 无头静音，种子 10086，唐王郭，第 {run["tick"]} 步合波，受控帧')
            for touch in (False, True):
                for name in ("early", "late"):
                    exercise(browser, run, case[name], touch)


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    main()
