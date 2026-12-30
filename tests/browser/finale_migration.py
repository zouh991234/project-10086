"""0.4 旧包实操漏王断点，换包后重打末波并回退。两包均为普通 Web 成品。

python -B tests/browser/finale_migration.py outputs/v0.4.0/Web dist
"""

import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from campaign import Campaign, FRAMES
from offline import PRIMARY, START, check_bundle, serve
from play import ROOT
from playwright.sync_api import expect, sync_playwright
from rollback import PROFILE, RUN, open_build, prepare, storage, switch

OUTPUT = ROOT / "test-results/old-finale"


def classic_finale() -> dict:
    # 和旧版断点单测共用原始古树指令。新版战役的终关已换掉蜜蜡炉，不能再借用它的购买顺序。
    source = """
        import {classicFinale} from './tests/classic-records.ts';
        import {CLASSIC_LEVELS} from './src/core/content.ts';
        const stages = CLASSIC_LEVELS.slice(0, -1).map(level => level.id);
        console.log(JSON.stringify({stages, record: classicFinale}));
    """
    plan = json.loads(subprocess.check_output(
        ["node", "--import", "tsx", "--input-type=module", "-e", source],
        cwd=ROOT, env={**os.environ, "TSX_DISABLE_CACHE": "1"},
    ))
    assert len(plan["stages"]) == 9 and plan["record"][-1]["tick"] == 5687
    return plan


def play_old(page):
    plan = classic_finale()
    # 只补齐前九关各一星。第十关的指令从第一笔建造起逐条点击。
    page.evaluate("""stages => localStorage.setItem('project10086.profile',JSON.stringify({
      version:2,taught:true,stars:Object.fromEntries(stages.map(id=>[id,1])),
      settings:{music:false,sfx:false,musicVolume:0.55,sfxVolume:0.75}
    }))""", plan["stages"])
    page.reload(wait_until="networkidle")
    page.evaluate(FRAMES)
    game = Campaign(page, False)
    game.click(START)
    expect(game.find("#location")).to_have_text("星灯古树")
    page.evaluate("renderStart()")

    def advance(tick: int):
        assert page.evaluate("n => playUntil([n,0,0,0])", tick) == [tick, ""]

    for action in plan["record"]:
        advance(action["tick"])
        cmd = action["command"]
        # 0.4 的选塔栏常驻屏幕底部，尚无随塔位出现的 #build-picker。
        if cmd["op"] == "build":
            site = cmd["site"]
            game.site(site)
            expect(game.find("#tip")).to_contain_text("选一种塔")
            game.click(f'.build-list [data-kind="{cmd["kind"]}"]')
            expect(game.find(f'[data-site="{site}"][aria-label$=" 1 级"]')).to_have_count(1)
            expect(game.find("#announcements.bad")).to_be_hidden()
        else:
            game.command(cmd)
    sales = [{"tick": tick, "command": {"op": "sell", "site": site}} for tick, site in [(5750, 2), (5815, 0), (5880, 3)]]
    for action in sales:
        advance(action["tick"])
        game.command(action["command"])
    advance(6560)
    expect(game.find("#life")).to_have_text("4")
    expect(game.find("#threat")).to_be_hidden()
    page.screenshot(path=OUTPUT / "old-leak.png")
    game.leave()
    saved = storage(page)
    assert json.loads(saved[RUN]) == {
        "version": 1, "levelId": "sanctum", "seed": 10086, "speed": 1, "tick": 6560,
        "record": [*plan["record"], *sales, {"tick": 6560, "command": {"op": "pause"}}],
    }
    return saved


def exercise(work, old, new):
    scripts = prepare(work, old, new)
    with serve(work) as (server, origin), sync_playwright() as driver, driver.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
        url = origin + PRIMARY
        with browser.new_context(viewport={"width": 1366, "height": 768}) as ctx:
            observer = ctx.new_page()
            observer.goto(origin + "/", wait_until="networkidle")
            first = open_build(ctx, url, scripts[0], cached=False)
            check_bundle(first, url, work / "one")
            raw = play_old(first)
            print("0.4.0 实测蛾王越线仍余 4 灯，保存至第 6560 步")
            switch(server, "two", first, observer, url, raw)
            page = open_build(ctx, url, scripts[1], cached=True)
            check_bundle(page, url, work / "two")
            assert storage(page) == raw
            expect(page.locator(START)).to_contain_text("继续第 10 波")
            expect(page.locator("#announcements")).to_contain_text("旧续局已回到第 10 波开头")
            page.screenshot(path=OUTPUT / "restored.png", animations="disabled")
            ctx.set_offline(True)
            page.evaluate(FRAMES)
            game = Campaign(page, False)
            game.click(START)
            expect(game.find("#life")).to_have_text("10")
            expect(game.find("#wave")).to_have_text("第 10 / 10 波")
            page.evaluate("renderStart()")
            page.evaluate("playUntil([30,0,0,0])")
            game.leave()
            current = storage(page)
            assert current[PROFILE] == raw[PROFILE]
            # 经典关卡在第 5921 步进入末波。新存档保留布阵和卖塔，替换漏王后的暂停步号。
            prior = json.loads(raw[RUN])
            assert json.loads(current[RUN]) == {
                **prior, "tick": 5951,
                "record": [*prior["record"][:-1], {"tick": 5951, "command": {"op": "pause"}}],
            }
            print("已升级，读取时旧档不变，断网续玩后成功保存，前九关星级不变")
            ctx.set_offline(False)
            switch(server, "one", page, observer, url, current)
            legacy = open_build(ctx, url, scripts[0], cached=True)
            assert storage(legacy) == current
            expect(legacy.locator(START)).to_contain_text("继续第 10 波")
            switch(server, "two", legacy, observer, url, current)
            ctx.set_offline(True)
            final = open_build(ctx, url, scripts[1], cached=True)
            expect(final.locator(START)).to_contain_text("继续第 10 波")
            expect(final.locator("#announcements")).not_to_contain_text("旧续局")
            assert storage(final) == current
            print("回退后再升级并离线重开，新进度仍可续玩，不重复回到波首")


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("previous", type=Path)
    parser.add_argument("current", type=Path)
    args = parser.parse_args()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=OUTPUT) as folder:
        os.environ["TEMP"] = os.environ["TMP"] = folder
        exercise(Path(folder), args.previous.resolve(), args.current.resolve())
