"""星灯古树末波 +450 点灯对照。每局用独立空白游客档和合法指令合成第 6734 步断点。

关卡组提供 test-results/chapter-relay 下的三份剧本。只预置前九关解锁星级和点灯前的记录，
由本地 Web 复演。继续、拿起萤火、瞄准、松手均走浏览器输入，受控帧只推进时间。
"""

import argparse
import json
import math
import re
import sys
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import Browser, expect, sync_playwright

import hero_skills
import medals
from campaign import FRAMES
from first_run import check_aim_controls, check_controls
from hero_skills import BUTTON, START, HeroGame
from play import DIST, ROOT

PLANS = ROOT / "test-results" / "chapter-relay"
OUT = ROOT / "test-results" / "rc0100" / "studies" / "relay"
# 画面塔号从 1 开始。依次为直连、余光、召援步、结算，10 号豆荚分别收到余光、直连和未受益。
CASES = {
    "sanctum-a-450": ((5, 4, 3), (10,), 464, (6884, "won", 3, 10)),
    "sanctum-a-450-direct": ((6, 10, 12), (), 460, (6879, "won", 3, 10)),
    "sanctum-a-450-miss": ((12, 6, 4), (), 460, (6904, "lost", 0, 0)),
}
TOWERS = {
    1: "爆栗炮", 3: "爆栗炮", 4: "豆荚连射", 5: "逐光盏",
    6: "豆荚连射", 9: "豆荚连射", 10: "豆荚连射", 12: "豆荚连射",
}


def load_plans() -> dict[str, dict]:
    plans = {}
    prefix = None
    common = {
        "level": "sanctum", "seed": 10086, "leader": "guo", "rules": "current",
        "wave": 10, "waveStart": 6284, "offset": 450, "tick": 6734, "beforeTick": 6734, "afterTick": 6735,
    }
    for name, (direct, _, _, outcome) in CASES.items():
        plan = json.loads((PLANS / f"{name}.json").read_text(encoding="utf-8-sig"))
        assert all(plan[k] == v for k, v in common.items()), f"{name} 关卡、英雄或步号不符"
        assert tuple(plan[k] for k in ("endTick", "phase", "stars", "hearts")) == outcome, name
        record, site = plan["record"], plan["site"]
        assert site == direct[0] - 1 and len(record) == 34, name
        assert record[-1] == {"tick": plan["tick"], "command": {"op": "light", "site": site}}, name
        assert all(
            e["tick"] < plan["waveStart"] and e["command"]["op"] not in ("hero", "guard")
            for e in record[:-1]
        ), name
        if prefix is None:
            prefix = record[:-1]
        assert record[:-1] == prefix, f"{name} 除末次点灯外还有其他指令差异"
        plans[name] = plan
    return plans


def checkpoint(plan: dict) -> dict:
    # v5 由正式关卡和指令复演地空与双抗规则，不写塔、敌人或萤火快照。
    return {
        "version": 5, "levelId": plan["level"], "seed": plan["seed"], "guardian": plan["leader"],
        "tick": plan["beforeTick"], "speed": 1, "record": plan["record"][:-1],
    }


def boss(game: HeroGame, *, summoned: bool = False, initial: bool = False) -> None:
    bar = game.find("#threat.finale")
    expect(bar).to_be_visible()
    expect(bar).to_have_attribute("aria-pressed", "false")
    expect(bar).to_have_attribute("data-phase", "summoned" if summoned else "approach")
    cue = "已召援" if summoned else "半血召援"
    expect(bar).to_contain_text(cue)
    # 竖屏用伪元素缩写阶段，原有全称仍留在隐藏节点中。
    visible = bar.evaluate("""el => el.querySelector('.finale-cue').checkVisibility()
        ? getComputedStyle(el.querySelector('.finale-cue'), '::before').content : el.innerText""")
    assert cue in visible, visible
    description = bar.get_attribute("aria-description") or ""
    action = "已召来" if summoned else "半血将召来"
    match = re.fullmatch(r"首领生命 (\d+) / 2700，" + action + "四只绒芽菇", description)
    assert match, description
    hp = int(match[1])
    assert hp > 0 and (hp <= 1350) == summoned, description
    percent = bar.locator(".finale-percent")
    expect(percent).to_be_visible()
    expect(percent).to_have_text(f"{math.ceil(hp * 100 / 2700)}%")
    ratio = bar.locator(".finale-meter").evaluate("""el =>
        el.querySelector('i').getBoundingClientRect().width / el.getBoundingClientRect().width""")
    assert abs(ratio - hp / 2700) < 0.001, (ratio, description)
    if initial:
        assert hp == 1413, description
        expect(percent).to_have_text("53%")


def check_controls_and_boss(game: HeroGame) -> None:
    game.spark.closed()
    expect(game.find("[data-boost-site]")).to_have_count(0)
    expect(game.find("#target-card")).to_be_hidden()
    expect(game.find("#threat .icon")).to_be_visible()
    expect(game.find("#cycle .icon")).to_be_visible()
    expect(game.find("#cycle")).to_be_enabled()
    check_controls(game.page, "#cycle, #wings, #threat, #hero-skill")
    boss(game, initial=True)


def drop(game: HeroGame, name: str, plan: dict, label: str) -> None:
    direct, relay, _, _ = CASES[name]
    find, drag = game.find, game.spark
    before = checkpoint(plan)
    check_controls_and_boss(game)
    expect(find("#light-time")).to_be_hidden()
    expect(find("#charge")).to_have_text("2")
    if relay:
        game.shot(f"{label}-{plan['beforeTick']}-before")
    drag.down()
    expect(find("#spark-drag")).to_have_attribute("data-state", "held")
    expect(find("#spark-cancel")).to_have_text("拖起")
    expect(find("#charge")).to_have_text("2")
    if relay:
        game.page.evaluate("renderStart()")
        game.shot(f"{label}-{plan['beforeTick']}-held")
    drag.aim(plan["site"], len(direct))
    game.page.evaluate("renderStart()")
    check_aim_controls(game.page)
    boss(game, initial=True)
    tip = find("#spark-drag")
    expect(tip).to_have_attribute("data-relay", str(len(relay)))
    expect(tip.locator("small")).to_have_text("3 座塔 · 双倍射速 6 秒" + (" · 余光 +1" if relay else ""))
    expect(tip.locator("[data-boost-site]")).to_have_count(len(direct) + len(relay))
    expect(tip.locator(".spark-boosts .relay")).to_have_count(len(relay))
    for number in (*direct, *relay):
        pink = number in relay
        kind = ".relay" if pink else ":not(.relay)"
        badge = tip.locator(f'[data-boost-site="{number - 1}"]{kind}')
        expect(badge).to_be_visible()
        expect(badge).to_be_in_viewport(ratio=1)
        expect(badge).to_have_text("×2")
        expect(badge).to_have_css("border-top-color", "rgb(255, 192, 243)" if pink else "rgb(255, 239, 114)")
    expect(tip.locator(":scope > i")).to_be_visible()
    x, y = drag.center("#spark-drag > i")
    tx, ty = drag.center(f'#targets [data-site="{plan["site"]}"]')
    assert abs(x - tx) <= 2 and abs(y - ty) <= 2, (label, x, y, tx, ty)
    expect(find("#charge")).to_have_text("2")
    assert game.stored("run") == before, "瞄准期间提前写入了指令"
    game.shot(f"{label}-{plan['beforeTick']}-aim")

    drag.up()
    check_controls_and_boss(game)
    expect(find("#charge")).to_have_text("1")
    expect(find("#light-time")).to_be_visible()
    expect(find("#light-time")).to_have_text("×2 6s")
    expect(find("#light-time")).to_have_attribute("data-count", str(len(direct) + len(relay)))
    assert game.stored("run") == {**before, "record": plan["record"]}, "松手后的完整指令与剧本不符"


def exercise(browser: Browser, name: str, plan: dict, touch: bool) -> None:
    w, h = (390, 844) if touch else (1366, 768)
    pointer = "touch" if touch else "mouse"
    label = f"{w}x{h}-{pointer}-{name}"
    state = medals.initial_state()
    state["origins"][0]["localStorage"].append(
        {"name": "project10086.run", "value": json.dumps(checkpoint(plan))}
    )
    with browser.new_context(
        viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch, device_scale_factor=2 if touch else 1,
        storage_state=state, service_workers="block",
    ) as context:
        context.route("**/*", medals.serve)
        context.add_init_script(FRAMES + """
          window.relayPresses = []
          addEventListener('pointerdown', e => {
            const button = e.target.closest('.home [data-act=start], #wings')
            if (e.isTrusted && button) relayPresses.push([button.dataset.act, e.pointerType])
          }, true)
        """)
        page = context.new_page()
        page.set_default_timeout(6000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        game = HeroGame(page, touch)
        find = game.find
        page.goto(medals.ORIGIN + "/", wait_until="networkidle")
        expect(page).to_have_title("保卫郭郭")
        expect(find(START)).to_contain_text("继续第 10 波")
        expect(find(START)).to_contain_text("星灯古树")
        game.click(START)
        expect(find("#world")).to_be_visible()
        expect(find("#wave")).to_have_text("第 10 / 10 波")
        expect(find("#speed")).to_have_text("1×")
        expect(find("#life")).to_have_text("10")
        expect(find("#cash")).to_have_text("453")
        expect(find("#crystal-count")).to_have_text("5/5")
        expect(find(BUTTON)).to_have_attribute("data-hero", "guo")
        assert "蛋壳弹自动守灯" in (find(BUTTON).get_attribute("title") or "")
        game.skill("egg", True, "出招")
        for number, tower in TOWERS.items():
            spot = find(f'#targets [data-site="{number - 1}"]')
            expect(spot).to_have_attribute("aria-label", f"{number} 号{tower} 3 级")
        page.evaluate("renderStart()")
        assert game.stored("run") == checkpoint(plan)
        drop(game, name, plan, label)
        assert page.evaluate("relayPresses") == [["start", pointer], ["spark", pointer]], label

        # campaign.FRAMES 从续玩首帧计 0。召援和终局都先停在前一步，防止一次跨过事件。
        start = plan["beforeTick"]
        game.until(plan["afterTick"] - start)
        expect(find("#charge")).to_have_text("1")
        boss(game)
        game.shot(f"{label}-{plan['afterTick']}-lit")
        direct, relay, split_offset, _ = CASES[name]
        split = plan["waveStart"] + split_offset
        game.until(split - start - 1)
        boss(game)
        game.until(split - start)
        boss(game, summoned=True)
        game.shot(f"{label}-{split}-summoned")
        if relay:
            game.until(19)  # 粉色连线在 620 ms 时到达 10 号豆荚。
            game.shot(f"{label}-{start + 19}-relay")
            game.until(119)
            expect(find("#light-time")).to_have_attribute("data-count", "4")
            game.until(120)
            expect(find("#light-time")).to_have_attribute("data-count", "3")

        end = plan["endTick"]
        game.until(end - start - 1)
        expect(find("#charge")).to_have_text("1")
        assert game.stored("run") == {**checkpoint(plan), "record": plan["record"]}
        game.until(end - start, result=True)
        won = plan["phase"] == "won"
        expect(find("#panel-title")).to_have_text("守护成功" if won else "星灯熄灭了")
        report = find(f'.outcome.{plan["phase"]}')
        expect(report.locator("h3")).to_have_text("星灯古树")
        expect(report.locator(".stars .earned")).to_have_count(plan["stars"])
        expect(report.locator(".criterion.pass")).to_have_count(plan["stars"])
        expect(report.locator(".results > span").first).to_have_text(f'{plan["hearts"]}/10')
        if not won:
            expect(report).to_contain_text("蛾王冲到了古树")
        game.shot(f"{label}-{end}-result")
        assert not errors, (label, errors)
        print(label, f'直连 {direct}，余光 {relay}，萤火 2→1，第 {split} 步召援，'
              f'第 {end} 步 {plan["stars"]} 星，灯火 {plan["hearts"]}/10，剧本与战报一致', flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST, help="本地普通 Web 构建目录")
    parser.add_argument("--out", type=Path, default=OUT, help="截图目录")
    args = parser.parse_args()
    dist, out = args.dist.resolve(), args.out.resolve()
    if not (dist / "index.html").is_file():
        raise FileNotFoundError(dist / "index.html")
    version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    plans = load_plans()
    out.mkdir(parents=True, exist_ok=True)
    with patch.object(medals, "DIST", dist), patch.object(hero_skills, "OUT", out), sync_playwright() as pw:
        with pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
            print(f"Chromium {browser.version} 无头静音，工作区 {version}，本地 Web {dist.name}，受控帧")
            print("独立空白游客档，前九关各一星，合法指令合成第 6734 步断点，唐王郭只普攻。")
            for touch in (False, True):
                for name, plan in plans.items():
                    exercise(browser, name, plan, touch)


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    main()
