"""星晷遗迹合波提醒。合成第六、八波断点，只控制浏览器帧时间，使用实际点击和触摸。"""

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path
from unittest.mock import patch

import medals
import play
from campaign import Campaign
from picker import resize
from playwright.sync_api import Browser, expect, sync_playwright
from rush import ACCEPT, DECLINE, receipt

OUT = play.ROOT / "test-results" / "rush-reminder"
PLAQUE = ".wave-plaque"
ARMED = ".wave-plaque.rush-armed"
ARM = "#panel [data-act=rush-alert]"
CANCEL = "#panel [data-act=rush-cancel]"
START = ".home [data-act=start]"
FRAME = 15  # play.FRAMES 每帧 250 ms，2× 下推进 15 步


def study(path: Path | None) -> dict:
    if path:
        report = json.loads(path.read_text(encoding="utf-8-sig"))
    else:
        report = json.loads(subprocess.check_output(
            ["node", "--import", "tsx", "tools/rush-window.ts", "--json"], cwd=play.ROOT,
            env={**os.environ, "TSX_DISABLE_CACHE": "1"},
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        ))
    assert report["hz"] == 30
    return next(c["original"] for c in report["cases"]
                if c["id"] == "ruins" and c["route"] == "B" and c["seed"] == 10086)


def checkpoint(plan: dict, wave: int) -> dict:
    window = plan["windows"][wave - 1]
    tick = window["end"] - 11
    assert window["wave"] == wave and window["clearedAt"] <= tick
    if wave == 6:
        assert window["open"] is None
    else:
        assert tick < window["open"] < window["end"] < tick + FRAME
    assert not any(tick < entry["tick"] <= tick + FRAME for entry in plan["record"])
    return dict(version=1, levelId="ruins", seed=10086, tick=tick, speed=2,
                record=[entry for entry in plan["record"] if entry["tick"] <= tick])


def resume(game: Campaign, wave: int) -> None:
    expect(game.find(START)).to_contain_text("继续第")
    game.click(START)
    expect(game.find("#location")).to_have_text("星晷遗迹")
    expect(game.find("#speed")).to_have_text("2×")
    expect(game.find("#wave")).to_have_text(f"第 {wave} / 9 波")
    expect(game.find(ARMED)).to_have_count(0)


def unmerged(game: Campaign, run: dict, tick: int) -> None:
    stored = receipt(game.page)
    assert (stored["version"], stored["tick"]) == (1, tick), stored
    actions = [e for e in stored["record"] if e["command"]["op"] not in ("pause", "resume")]
    assert actions == run["record"], "提醒不得替玩家合波、开波、购买或点灯"


def exercise(browser: Browser, plan: dict, action: str) -> None:
    wave = 6 if action == "expire" else 8
    run = checkpoint(plan, wave)
    opened = plan["windows"][wave - 1]["open"]
    data = medals.initial_state()
    data["origins"][0]["localStorage"].append({"name": "project10086.run", "value": json.dumps(run)})
    touch = action in ("accept", "drag", "hold", "expire")
    width, height = (390, 844) if touch else (1366, 768)
    with browser.new_context(storage_state=data, viewport={"width": width, "height": height},
                             has_touch=touch, is_mobile=touch, service_workers="block",
                             reduced_motion="reduce") as context:
        context.route("**/*", medals.serve)
        context.add_init_script(play.FRAMES)
        page = context.new_page()
        page.set_default_timeout(6000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        game = Campaign(page, touch)
        find = game.find
        page.goto(medals.ORIGIN, wait_until="networkidle")
        resume(game, wave)
        game.click(PLAQUE)
        expect(find(ACCEPT)).to_have_count(0)
        expect(find(ARM)).to_be_in_viewport(ratio=0.98)
        if action == "accept":
            page.screenshot(path=OUT / "portrait-offer.png", animations="disabled")
        game.click(ARM)
        expect(find("#panel")).to_be_hidden()
        expect(find(ARMED)).to_be_visible()
        unmerged(game, run, run["tick"])

        if action == "accept":
            resize(game, 844, 390)
            expect(find(ARMED)).to_be_visible()
            page.screenshot(path=OUT / "landscape-armed.png", animations="disabled")
        elif action == "cancel":
            game.click(PLAQUE)
            expect(find(ARM)).to_have_count(0)
            game.click(CANCEL)
            expect(find(ARMED)).to_have_count(0)
        elif action == "refresh":
            page.reload(wait_until="networkidle")
            resume(game, wave)
        elif action == "track":
            game.click("[data-act=pause]")
            find("#watch-choice").select_option("prism-ruins")
            game.click("#panel .middle")
            expect(find("#medal-watch")).to_be_visible()
            expect(find(ARMED)).to_have_count(0)
            game.click(PLAQUE)
            expect(find(f"{ARM}, {CANCEL}, {ACCEPT}")).to_have_count(0)
            game.click("#panel .close")
        elif action in ("lesson", "lesson-cancel"):
            game.click("[data-act=pause]")
            game.click("[data-act=replay-guide]")
            expect(find(".spark-school")).to_be_visible()
            game.click("[data-act=practice-follow]")
            expect(find("#lesson")).to_have_attribute("data-step", "spark")
            expect(find(ARMED)).to_be_visible()
            game.click(PLAQUE)
            expect(find(CANCEL)).to_be_visible()
            if action == "lesson-cancel":
                game.click(CANCEL)
                expect(find(ARMED)).to_have_count(0)
            else:
                game.click(DECLINE)
        elif action == "restart":
            game.click("[data-act=pause]")
            game.click("#panel [data-act=retry]")
            expect(find("#launch")).to_have_text("开始战斗")
            expect(find(ARMED)).to_have_count(0)
            assert receipt(page) is None
            assert not errors, errors
            return

        # 继续战斗的第一帧建立时间基准，下一帧跨过完整短窗口。
        expect(find("#panel")).to_be_hidden()
        game.advance(1)
        if action == "drag":
            game.spark.down()
            game.spark.aim(4)
            game.advance(1)
            expect(find("#spark-drag")).to_have_attribute("data-state", "aim")
            game.spark.cancel()
        elif action == "hold":
            game.site(0)
            x, y = game.spark.center("#build-picker [data-kind=bell]")
            cdp = context.new_cdp_session(page)
            cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
            page.wait_for_timeout(380)  # 塔卡长按阈值为 340 ms，战斗时间仍由受控帧推进。
            game.advance(1)
            expect(find("#build-picker")).to_be_visible()
            cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            cdp.detach()
            expect(find('#targets [data-site="0"]')).to_have_attribute("aria-label", "1 号空塔位")
        else:
            game.advance(1)
        if action in ("accept", "decline", "lesson"):
            expect(find("#panel-title")).to_have_text("来袭预告")
            expect(find(ACCEPT)).to_be_in_viewport(ratio=0.98)
            expect(find(DECLINE)).to_be_in_viewport(ratio=0.98)
            expect(find(".rush-line")).to_contain_text(f"场上 {plan['windows'][wave - 1]['live']} 只")
            expect(find(".rush-reserve")).to_contain_text(f"萤火 × {find('#charge').inner_text()}")
            expect(find(".rush-reserve")).to_contain_text("英雄技能就绪")
            assert not find(ACCEPT).evaluate("b => b === document.activeElement")
            unmerged(game, run, opened)
            assert receipt(page)["record"][-1] == {"tick": opened, "command": {"op": "pause"}}
            print(f"{action} 第 {run['tick']} 步起，一帧在首个可合波步 {opened} 暂停")
            page.screenshot(path=OUT / f"{action}-paused.png", animations="disabled")
            if action == "accept":
                game.click(ACCEPT)
                expect(find("#wave")).to_contain_text("8＋9")
                stored = receipt(page)
                assert (stored["version"], stored["tick"]) == (3, opened)
                extra = [e for e in stored["record"] if e["command"]["op"] not in ("pause", "resume")]
                assert extra == [*run["record"], {"tick": opened, "command": {"op": "rush"}}]
                expect(find(ARMED)).to_have_count(0)
                game.click(PLAQUE)
                expect(find(f"{ARM}, {CANCEL}, {ACCEPT}")).to_have_count(0)
                assert not errors, errors
                return
            game.click(DECLINE)
            expect(find(ARMED)).to_have_count(0)
            game.advance(2)
        expect(find("#panel")).to_be_hidden()
        expect(find("#launch")).to_be_visible()
        expect(find(ARMED)).to_have_count(0)
        unmerged(game, run, (opened if action in ("decline", "lesson") else run["tick"]) + FRAME)
        if action == "expire":
            game.click("#launch")
            expect(find("#wave")).to_have_text("第 7 / 9 波")
            expect(find(ARMED)).to_have_count(0)
            game.click(PLAQUE)
            expect(find(ARM)).to_be_visible()
        assert not errors, errors


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=play.DIST)
    parser.add_argument("--study", type=Path, help="复用 tools/rush-window.ts --json 输出")
    args = parser.parse_args()
    dist = args.dist.resolve()
    if not (dist / "index.html").is_file():
        raise FileNotFoundError(dist / "index.html")
    plan = study(args.study)
    OUT.mkdir(parents=True, exist_ok=True)
    with patch.object(medals, "DIST", dist), sync_playwright() as pw:
        with pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
            print(f"Chromium {browser.version}，星晷遗迹 B，种子 10086，合成断点，2× 每帧 {FRAME} 步")
            for action in ("decline", "accept", "cancel", "expire", "refresh", "track", "restart", "drag", "hold", "lesson", "lesson-cancel"):
                exercise(browser, plan, action)
                print(f"{action} 通过")


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    main()
