"""以真实输入提前点名，验证塔在射程边界的切换，受控帧只推进时间。"""

import argparse
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import Browser, expect, sync_playwright

import hero_skills
import play
from first_run import check_controls
from hero_skills import START, HeroGame, visitor

CARD = "#target-card"
WAIT = "已锁定 · 等入射程"
ACTIVE = "集火中"
SIZES = ("1366x768", "844x390", "375x812", "320x568", "320x320", "768x1024")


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


def expect_focus(game: HeroGame, mode: str, target: int) -> None:
    card = game.find(CARD)
    expect(card).to_be_visible()
    expect(card).to_have_attribute("data-aim", mode)
    expect(card).to_contain_text(WAIT if mode == "waiting" else ACTIVE)
    expect(card).to_contain_text("紫绒球")
    expect(card).to_be_in_viewport(ratio=1)
    assert card.evaluate("""c => {
      const b = c.getBoundingClientRect(), state = c.querySelector('.aim-state')
      return c.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)) &&
        state.scrollWidth <= state.clientWidth + 1 && !state.hidden
    }"""), (game.page.viewport_size, card.inner_text())
    run = game.stored("run")
    assert run and run["version"] == 4 and run["guardian"] == "guo"
    orders = [e["command"]["target"] for e in run["record"] if e["command"]["op"] == "focus"]
    assert orders[-1] == {"type": "enemy", "id": target}, orders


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


if __name__ == "__main__":
    main()
