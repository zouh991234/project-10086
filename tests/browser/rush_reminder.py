"""星晷遗迹合波提醒。旧 v1 用 B 案第八波，新 v5 用 A 案第六波，另有无窗口对照。"""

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
    # 新 B 案第八波可合波 25 步，不能再证明一帧跨过整段机会。第六波 A 案有 12 步，B 案没有。
    samples = {}
    for case in report["cases"]:
        if case["id"] != "ruins" or case["seed"] != 10086:
            continue
        plan = case["original"]
        window = plan["windows"][5]
        assert window["wave"] == 6 and window["clearedAt"] < window["end"] - 14
        samples[case["route"]] = {**window, "record": plan["record"]}
    assert samples["A"]["ticks"] == 12 and samples["B"]["ticks"] == 0
    return {"short": samples["A"], "expire": samples["B"]}


def classic_study() -> dict:
    # A89 的旧 B 案在 4 号位建蜜蜡炉。只用经典关卡产生指令，保留 v1 确认后转 v3 的实测边界。
    source = """
        import {CLASSIC_LEVELS} from './src/core/content.ts';
        import {simulate} from './tools/strategies.ts';
        const level = CLASSIC_LEVELS.find(l => l.id === 'ruins');
        const purchases = [[1,'volt',2],[4,'volt'],[3,'wax'],[2,'volt'],[1,'volt',3],
                           [3,'wax',3],[4,'volt',3],[2,'volt',3],[5,'volt',3],[11,'bell',3]];
        const lights = [[6,120,3],[7,150,2],[8,150,4],[9,180,4]].map(([wave,offset,site]) => ({wave,offset,site}));
        const {record, waves, stats} = simulate(level, {name:'遗迹旧 B 案', clear:'break', purchases, lights});
        console.log(JSON.stringify({record, cleared:stats.clearWave, ends:waves.map(w => w.start + w.ticks)}));
    """
    plan = json.loads(subprocess.check_output(
        ["node", "--import", "tsx", "--input-type=module", "-e", source], cwd=play.ROOT,
        env={**os.environ, "TSX_DISABLE_CACHE": "1"},
    ))
    assert (plan["cleared"], plan["ends"][5], plan["ends"][7]) == (5, 2921, 4007)
    return {
        "short": dict(wave=8, end=4007, open=4002, live=1, record=plan["record"]),
        "expire": dict(wave=6, end=2921, open=None, record=plan["record"]),
    }


def checkpoint(window: dict, *, classic: bool, expire: bool) -> dict:
    tick = window["end"] - (11 if classic else 14)
    if expire:
        assert window["open"] is None
    else:
        assert tick < window["open"] < window["end"] < tick + FRAME
    assert not any(tick < entry["tick"] <= tick + FRAME for entry in window["record"])
    generation = dict(version=1) if classic else dict(version=5, guardian=None)
    return dict(**generation, levelId="ruins", seed=10086, tick=tick, speed=2,
                record=[entry for entry in window["record"] if entry["tick"] <= tick])


def resume(game: Campaign, wave: int) -> None:
    expect(game.find(START)).to_contain_text("继续第")
    game.click(START)
    expect(game.find("#location")).to_have_text("星晷遗迹")
    expect(game.find("#speed")).to_have_text("2×")
    expect(game.find("#wave")).to_have_text(f"第 {wave} / 9 波")
    expect(game.find(ARMED)).to_have_count(0)


def unmerged(game: Campaign, run: dict, tick: int) -> None:
    stored = receipt(game.page)
    assert stored == {**run, "tick": tick, "record": stored["record"]}, stored
    actions = [e for e in stored["record"] if e["command"]["op"] not in ("pause", "resume")]
    assert actions == run["record"], "提醒不得替玩家合波、开波、购买或点灯"


def exercise(browser: Browser, plan: dict, action: str, *, classic: bool = False) -> None:
    expire = action == "expire"
    window = plan["expire" if expire else "short"]
    wave, opened = window["wave"], window["open"]
    run = checkpoint(window, classic=classic, expire=expire)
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
            page.screenshot(path=OUT / f"v{run['version']}-portrait-offer.png", animations="disabled")
        game.click(ARM)
        expect(find("#panel")).to_be_hidden()
        expect(find(ARMED)).to_be_visible()
        unmerged(game, run, run["tick"])

        if action == "accept":
            resize(game, 844, 390)
            expect(find(ARMED)).to_be_visible()
            page.screenshot(path=OUT / f"v{run['version']}-landscape-armed.png", animations="disabled")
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
            expect(find(".rush-line")).to_contain_text(f"场上 {window['live']} 只")
            expect(find(".rush-reserve")).to_contain_text(f"萤火 × {find('#charge').inner_text()}")
            expect(find(".rush-reserve")).to_contain_text("英雄技能就绪")
            assert not find(ACCEPT).evaluate("b => b === document.activeElement")
            unmerged(game, run, opened)
            assert receipt(page)["record"][-1] == {"tick": opened, "command": {"op": "pause"}}
            print(f"{action} 第 {run['tick']} 步起，一帧在首个可合波步 {opened} 暂停")
            page.screenshot(path=OUT / f"v{run['version']}-{action}-paused.png", animations="disabled")
            if action == "accept":
                game.click(ACCEPT)
                expect(find("#wave")).to_have_text(f"{wave}、{wave + 1} 波同守")
                stored = receipt(page)
                assert stored == {**run, "version": 3 if classic else 5, "tick": opened, "record": stored["record"]}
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
    current, classic = study(args.study), classic_study()
    OUT.mkdir(parents=True, exist_ok=True)
    with patch.object(medals, "DIST", dist), sync_playwright() as pw:
        with pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
            print(f"Chromium {browser.version}，星晷遗迹，种子 10086，合成断点，2× 每帧 {FRAME} 步")
            for action in ("decline", "accept", "cancel", "expire", "refresh", "track", "restart", "drag", "hold", "lesson", "lesson-cancel"):
                exercise(browser, classic, action, classic=True)
                exercise(browser, current, action)
                print(f"v1、v5 {action} 通过")


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    main()
