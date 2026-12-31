"""以真实输入提前点名，验证塔在射程边界的切换，受控帧只推进时间。"""

import argparse
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import Browser, expect, sync_playwright

import hero_skills
import play
from campaign import stage
from first_run import check_controls
from hero_skills import START, HeroGame, visitor

CARD = "#target-card"
WAIT = "已锁定 · 等入射程"
ACTIVE = "集火中"
NO_ATTACK = "还没有攻击塔 · 再点取消"
SIZES = ("1366x768", "844x390", "375x812", "320x568", "320x320", "768x1024")

# 蓝伞夜径主案 A「右弯放电，左弯连射」。与守灯模拟共用开局，到第三波前为止，塔位从 0 起算。
NOCTURNE = (
    (0, {"op": "build", "site": 2, "kind": "volt"}),
    (0, {"op": "build", "site": 3, "kind": "pod"}),
    (0, {"op": "launch"}),
    (405, {"op": "focus", "target": {"type": "crystal", "site": 7}}),
    (540, {"op": "upgrade", "site": 3}),
    (540, {"op": "focus", "target": {"type": "crystal", "site": 8}}),
    (855, {"op": "light", "site": 2}),
    (915, {"op": "build", "site": 1, "kind": "quill"}),
    (1149, {"op": "focus", "target": {"type": "crystal", "site": 9}}),
)


def first_puff(game: HeroGame) -> None:
    # 草甸第一只紫绒球在第 22 步位于入口直道。用两座木台做地图标尺，竖屏地图顺时针转 90 度。
    x, y = game.page.evaluate("""() => {
      const spot = n => {
        const r = document.querySelector('#targets [data-site="' + n + '"]').getBoundingClientRect()
        return [r.left + r.width / 2, r.top + r.height / 2]
      }
      const [x, y] = spot(0), [u, v] = spot(3)
      const vertical = innerHeight > innerWidth * 1.1
      const sx = (vertical ? v-y : u-x)/(1036-301)
      const sy = (vertical ? x-u : v-y)/(433-229)
      const lift = 20 * Math.sqrt(sx*sy)
      return vertical ? [x-(370-229)*sy, y+(191-301)*sx-lift] :
        [x+(191-301)*sx, y+(370-229)*sy-lift]
    }""")
    assert game.page.evaluate("([x,y]) => document.elementFromPoint(x,y).id", [x, y]) == "world"
    (game.page.touchscreen.tap if game.touch else game.page.mouse.click)(x, y)


def expect_focus(game: HeroGame, mode: str, target: int, name: str = "紫绒球") -> None:
    card = game.find(CARD)
    expect(card).to_be_visible()
    expect(card).to_have_attribute("data-aim", mode)
    expect(card).to_contain_text({"waiting": WAIT, "active": ACTIVE, "uncovered": "还没建攻击塔"}[mode])
    expect(card).to_contain_text(name)
    expect(card).to_be_in_viewport(ratio=1)
    assert card.evaluate("""c => {
      const b = c.getBoundingClientRect(), state = c.querySelector('.aim-state')
      return c.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)) &&
        state.scrollWidth <= state.clientWidth + 1 && !state.hidden
    }"""), (game.page.viewport_size, card.inner_text())
    run = game.stored("run")
    assert run and run["version"] == 5 and run["guardian"] == "guo"
    orders = [e["command"]["target"] for e in run["record"] if e["command"]["op"] == "focus"]
    assert orders[-1] == {"type": "enemy", "id": target}, orders


def open_stage(game: HeroGame, index: int, name: str) -> None:
    # 独立游客只预置解锁和已看教学。战局从选关开始，建塔、点灯和点名均走实际输入。
    game.page.evaluate("""() => localStorage.setItem('project10086.profile', JSON.stringify({
      version: 2, taught: true, stars: {meadow:1, mill:1, brook:1, hive:1, falls:1, nocturne:1},
      settings: {music:false, sfx:false, musicVolume:.55, sfxVolume:.75}
    }))""")
    game.page.reload(wait_until="networkidle")
    game.click(".home [data-act=levels]")
    game.click(stage(index))
    expect(game.find("#location")).to_have_text(name)
    expect(game.find("#hero-skill")).to_have_attribute("data-hero", "guo")
    game.page.evaluate("renderStart()")


def no_attack_tower(browser: Browser, url: str) -> None:
    with visitor(browser, url, "grotto", (1366, 768), False) as game:
        game.click(".home [data-act=guide]")
        crystal = game.find("#panel .catalog").filter(has_text="点蜜晶，换金币和新塔位")
        expect(crystal).to_contain_text("点名小兽会停下清障")
        game.click("#panel .close")
        open_stage(game, 6, "晶芽石窟")
        game.command({"op": "launch"})
        game.until(22)
        game.page.keyboard.press("q")
        tip = game.find("#tip")
        expect_focus(game, "uncovered", 1)
        expect(tip).to_be_visible()
        expect(tip).to_have_text(NO_ATTACK)
        game.shot("grotto-empty")
        game.command({"op": "build", "site": 2, "kind": "fan"})
        expect_focus(game, "uncovered", 1)
        expect(tip).to_be_visible()
        expect(tip).to_have_text(NO_ATTACK)
        game.shot("grotto-fan")
        game.command({"op": "build", "site": 3, "kind": "pod"})
        expect_focus(game, "waiting", 1)
        expect(tip).to_have_text("塔会照常拦敌 · 再点取消")
        game.command({"op": "sell", "site": 3})
        expect_focus(game, "uncovered", 1)
        expect(tip).to_have_text(NO_ATTACK)
        game.click(CARD)
        expect(game.find(CARD)).to_be_hidden()
        print("晶芽石窟无塔、仅风车、补建和卖掉攻击塔均保留点名，提示随阵容更新", flush=True)


def focus_tradeoff(browser: Browser, url: str, *, wait_for_crystal: bool) -> None:
    start = 1299
    offset = 80 if wait_for_crystal else 53
    label = f"nocturne-focus-{offset}"
    with visitor(browser, url, label, (1366, 768), False) as game:
        open_stage(game, 5, "蓝伞夜径")
        for tick, command in NOCTURNE:
            game.until(tick)
            game.command(command)
        game.until(start - 1)
        expect(game.find("#wave")).to_have_text("下波 3 / 8")
        game.until(start)
        expect(game.find("#wave")).to_have_text("第 3 / 8 波")
        game.until(start + 53)
        expect(game.find(CARD)).to_contain_text("蜜晶 · 2/212")
        expect(game.find("#cash")).to_have_text("82")
        expect(game.find("#charge")).to_have_text("1")
        if wait_for_crystal:
            game.until(start + 79)
            expect(game.find(CARD)).to_contain_text("蜜晶 · 2/212")
            game.until(start + 80)
            expect(game.find(CARD)).to_be_hidden()
            expect(game.find("#cash")).to_have_text("144")
            expect(game.find("#charge")).to_have_text("2")

        game.click("#cycle")
        expect_focus(game, "waiting", 36, "露珠医")
        run = game.stored("run")
        assert run and (run["levelId"], run["seed"], run["tick"]) == ("nocturne", 10086, start + offset)
        orders = [{"tick": tick, "command": command} for tick, command in NOCTURNE]
        orders.append({"tick": start + offset, "command": {"op": "focus", "target": {"type": "enemy", "id": 36}}})
        assert run["record"] == orders, run["record"]

        game.until(start + 90)
        gold, sparks = ("144", "2") if wait_for_crystal else ("82", "1")
        expect(game.find("#cash")).to_have_text(gold)
        expect(game.find("#charge")).to_have_text(sparks)
        site = game.find('#targets [data-site="9"]')
        expect(site).to_have_attribute("aria-label", "10 号空塔位" if wait_for_crystal else "10 号蜜晶，奖励 62 金")
        game.site(2)
        expect(game.find(".tower-name b")).to_have_text("电萤枝")
        upgrade = game.find("#shop [data-act=upgrade]")
        expect(upgrade).to_be_visible()
        expect(upgrade).to_contain_text("120")
        if wait_for_crystal:
            expect(upgrade).to_be_enabled()
        else:
            expect(upgrade).to_be_disabled()
        game.shot(f"{label}-upgrade")
        # 两路都不点升级，避免改变射程。
        game.click("#shop [data-act=deselect]")
        # 第 98 步只到棘羽矢的射程。露珠医在空中，要等电萤枝能直接点名才转为集火。
        game.until(start + 98)
        expect_focus(game, "waiting", 36, "露珠医")
        expect(game.find(CARD)).to_have_attribute("data-layer", "air")
        expect(game.find(CARD)).to_contain_text("魔抗 30%")
        game.until(start + 316)
        expect_focus(game, "waiting", 36, "露珠医")
        game.until(start + 317)
        expect_focus(game, "active", 36, "露珠医")
        print(f"蓝伞夜径第 3 波 +{offset} 点名露珠医，+90 有 {gold} 金、{sparks} 萤火，+317 进入对空射程", flush=True)


def combat(browser: Browser, url: str, size: str) -> None:
    w, h = map(int, size.split("x"))
    with visitor(browser, url, size, (w, h), w < 1200) as game:
        game.page.emulate_media(reduced_motion="reduce")
        game.click(START)
        game.field("guo")
        game.command({"op": "build", "site": 2, "kind": "pod"})
        game.command({"op": "launch"})
        game.until(22)
        first_puff(game)
        expect_focus(game, "waiting", 1)
        game.shot(f"{size}-tap")
        first_puff(game)
        expect(game.find(CARD)).to_be_hidden()
        expect(game.find("#cycle")).to_be_enabled()
        game.click("#cycle")
        expect_focus(game, "waiting", 1)
        game.until(60)
        game.click("#cycle")
        expect_focus(game, "waiting", 2)
        game.page.keyboard.press("q")
        expect_focus(game, "waiting", 1)
        game.until(72)
        expect_focus(game, "waiting", 1)
        game.shot(f"{size}-waiting")
        game.until(73)
        expect_focus(game, "active", 1)
        expect(game.find(CARD)).to_contain_text("65/65")
        game.shot(f"{size}-in-range")
        game.page.keyboard.press("q")
        expect_focus(game, "waiting", 2)
        # 第二只还在入口，塔应照常攻击更近的第一只。转回第一只时已经实扣 16 点。
        game.until(80)
        game.click("#cycle")
        expect_focus(game, "active", 1)
        expect(game.find(CARD)).to_contain_text("49/65")
        game.click(CARD)
        expect(game.find(CARD)).to_be_hidden()
        game.page.keyboard.press("q")
        expect_focus(game, "active", 1)
        game.page.keyboard.press("c")
        expect(game.find(CARD)).to_be_hidden()
        game.page.keyboard.press("q")
        game.page.keyboard.press("q")
        expect_focus(game, "waiting", 2)
        game.command({"op": "pause"})
        before = game.stored("run")
        game.page.keyboard.press("q")
        assert game.stored("run") == before
        game.command({"op": "resume"})
        expect_focus(game, "waiting", 2)
        game.until(119)
        expect_focus(game, "active", 2)
        check_controls(game.page, "#hero-skill, #wings, #cycle, .controls button")
        print(size, "点怪、取消、切换、Q/C、跨射程边界、等待期间照常攻击、暂停恢复通过", flush=True)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dist", type=Path, default=play.DIST)
    ap.add_argument("--sizes", nargs="+", default=SIZES)
    ap.add_argument("--out", type=Path, default=play.ROOT / "test-results" / "advance-focus")
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    with patch.object(play, "DIST", args.dist.resolve()), patch.object(hero_skills, "OUT", args.out), \
            play.serve_build() as url, sync_playwright() as pw, \
            pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
        print("Chromium", browser.version, "受控帧，本机游客", flush=True)
        for size in args.sizes:
            combat(browser, url, size)
        no_attack_tower(browser, url)
        focus_tradeoff(browser, url, wait_for_crystal=False)
        focus_tradeoff(browser, url, wait_for_crystal=True)


if __name__ == "__main__":
    main()
