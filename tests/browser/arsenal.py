"""用本地构建验证第一章塔章、抗性、飞行来路和旧局。运行 python -B tests/browser/arsenal.py。"""

import argparse
import json
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

import medals
from advance_focus import NOCTURNE
from campaign import FRAMES, stage
from first_run import check_controls
from hero_skills import HeroGame, START
from play import DIST, ROOT
from tower_label import LAYOUT

CARD = "#target-card"
PICKER = "#build-picker"
OUT = ROOT / "test-results" / "rc0100" / "hud"
SIZES = ("1366x768", "390x844", "320x568", "551x320", "844x390", "768x1024")

# 星灯古树第 4 波结束。固定输入保留 1 号三级豆荚，卖掉 2、4 号后，余下对空塔够不到下路。
SANCTUM = (
    (0, {"op": "build", "site": 2, "kind": "nut"}),
    (0, {"op": "upgrade", "site": 2}),
    (0, {"op": "build", "site": 0, "kind": "pod"}),
    (0, {"op": "launch"}),
    (390, {"op": "build", "site": 1, "kind": "pod"}),
    (455, {"op": "focus", "target": {"type": "crystal", "site": 7}}),
    (570, {"op": "focus", "target": {"type": "crystal", "site": 8}}),
    (785, {"op": "build", "site": 5, "kind": "nut"}),
    (1158, {"op": "upgrade", "site": 5}),
    (1158, {"op": "focus", "target": {"type": "crystal", "site": 9}}),
    (1295, {"op": "focus", "target": {"type": "crystal", "site": 10}}),
    (1608, {"op": "upgrade", "site": 2}),
    (1954, {"op": "focus", "target": {"type": "crystal", "site": 11}}),
    (2088, {"op": "build", "site": 3, "kind": "prism"}),
    (2464, {"op": "upgrade", "site": 0}),
    (2614, {"op": "upgrade", "site": 0}),
)


@contextmanager
def battle(browser, size, index, *, resume=None):
    width, height = map(int, size.split("x"))
    touch = width < 1000
    state = medals.initial_state()
    local = state["origins"][0]["localStorage"]
    local[0]["value"] = json.dumps({**json.loads(local[0]["value"]), "taught": True})
    if resume:
        version, tick, entries = resume
        # 只提供可复演指令，不注入金币、塔位、怪物或判定结果。
        run = {"version": version, "tick": tick, "levelId": medals.LEVELS[index]["id"],
               "seed": 10086, "speed": 1, "guardian": "guo",
               "record": [{"tick": t, "command": cmd} for t, cmd in entries]}
        local.append({"name": "project10086.run", "value": json.dumps(run)})
    with browser.new_context(viewport={"width": width, "height": height},
                             has_touch=touch, is_mobile=touch, device_scale_factor=2 if width == 390 else 1,
                             reduced_motion="reduce", storage_state=state, service_workers="block") as ctx:
        ctx.route("**/*", medals.serve)
        ctx.add_init_script(FRAMES)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(5000)
        page.goto(medals.ORIGIN, wait_until="networkidle")
        game = HeroGame(page, touch)
        if resume:
            expect(game.find(START)).to_contain_text("继续")
            game.click(START)
        else:
            game.click(".home [data-act=levels]")
            game.click(stage(index))
        expect(game.find("#location")).to_have_text(medals.LEVELS[index]["name"])
        page.evaluate("renderStart()")
        try:
            yield game
            assert not errors, errors
        except Exception:
            page.screenshot(path=OUT / f"{size}-{index + 1}-failure.png", animations="disabled")
            raise


def shot(game, label):
    size = game.page.viewport_size
    # 指令先改操作栏，画布在下一帧更新。补同一步的绘制，不能把前一个木台的预览拍进来。
    game.page.evaluate("requestAnimationFrame(() => {}); renderStart()")
    game.page.screenshot(path=OUT / f"{size['width']}x{size['height']}-{label}.png", animations="disabled")


def aim(game, state, text):
    card = game.find(CARD)
    expect(card).to_have_attribute("data-aim", state)
    expect(card).to_have_attribute("data-layer", "air")
    expect(card).to_contain_text(text)
    expect(card).to_contain_text("魔抗 30%")
    expect(card).to_be_in_viewport(ratio=1)
    check_controls(game.page, "#target-card, #hero-skill, #wings, #cycle, .manage button")
    issues = card.evaluate("""el => [...el.querySelectorAll('.aim-state, small, .aim-match, #aim-advice')]
        .filter(n => n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1)
        .map(n => [n.className, n.textContent, n.clientWidth, n.scrollWidth])""")
    assert not issues, (game.page.viewport_size, issues)


def air_badge(game, status):
    for button in ("#launch", "#forecast"):
        expect(game.find(button)).to_have_attribute("data-air", status)
        expect(game.find(f"{button} .sigil-air")).to_have_count(1)
    expect(game.find(".hud .air-cue:visible")).to_have_count(1)


def meadow(browser, size):
    with battle(browser, size, 0) as game:
        expect(game.find(".hud")).to_have_attribute("data-forest", "day")
        expect(game.find(".hud [data-air]")).to_have_count(0)
        game.site(2)
        for kind, attrs, cost in (("pod", "连射 物理", 90), ("bell", "减速 魔法", 110), ("nut", "爆破 物理", 135)):
            card = game.find(f"{PICKER} [data-kind={kind}]")
            expect(card.locator(".build-traits")).to_have_text(attrs)
            expect(card.locator(".price")).to_have_text(str(cost))
            expect(card).to_be_in_viewport(ratio=1)
        check_controls(game.page, ".hud button")
        shot(game, "market")
        game.click("[data-kind=pod]")
        game.site(0)
        game.try_unaffordable("[data-kind=nut]", 135)
        game.page.keyboard.press("Escape")
        expect(game.find(PICKER)).to_be_hidden()
        game.site(2)
        expect(game.find(".tower-traits")).to_have_attribute("aria-label", "物理，地空")
        expect(game.find(".tower-stat strong")).to_have_text(["25", "0.37秒"])
        assert not game.find(".manage").evaluate(LAYOUT)
        game.page.keyboard.press("u")
        expect(game.find("#cash")).to_have_text("10")
        expect(game.find('[data-act="upgrade"]')).to_be_disabled()
        shot(game, "upgrade")
        game.click("[data-act=deselect]")
        game.site(8)
        game.command({"op": "launch"})
        game.until(80)
        expect(game.find("#skill-charge")).to_have_text("出招")
        if game.touch:
            game.click("#hero-skill")
        else:
            game.page.keyboard.press("j")
        expect(game.find("#skill-charge")).to_have_text("24s")
        game.until(170)
        expect(game.find("#skill-charge")).to_have_text("21s")
        expect(game.find("#charge")).to_have_text("1")
        shot(game, "cooldown")
        game.page.keyboard.press("l")
        expect(game.find("#wings")).to_have_attribute("aria-pressed", "true")
        game.page.keyboard.press("Escape")
        expect(game.find("#wings")).to_have_attribute("aria-pressed", "false")
        expect(game.find("#charge")).to_have_text("1")


def mill(browser, size):
    with battle(browser, size, 1) as game:
        game.site(2)
        card = game.find(PICKER + " [data-kind=quill]")
        expect(card.locator(".build-traits")).to_have_text("穿透 物理")
        expect(card.locator(".price")).to_have_text("120")
        expect(card).to_have_attribute("aria-label", "棘羽矢 120 金，仅地，物理，直线穿透")
        expect(game.find("#cash")).to_have_text(str(medals.LEVELS[1]["gold"]))
        shot(game, "pierce")


def nocturne(browser, size):
    with battle(browser, size, 5, resume=(5, 1298, NOCTURNE)) as game:
        air_badge(game, "covered")
        for site in (3, 2):
            game.command({"op": "sell", "site": site})
        air_badge(game, "uncovered")
        shot(game, "flight")
        game.until(54)
        game.page.keyboard.press("q")
        aim(game, "uncovered", "没有对空塔")
        expect(game.find("#aim-advice")).to_contain_text("补豆荚连射")
        game.site(1)
        expect(game.find("#aim-advice")).to_have_text("此塔不对空")
        game.click("[data-act=deselect]")
        game.site(2)
        expect(game.find("[data-counter]")).to_have_attribute("data-kind", "pod")
        for kind, attrs in (("pod", "地空 物理"), ("volt", "地空 魔法"), ("quill", "仅地 物理")):
            expect(game.find(f"{PICKER} [data-kind={kind}] .build-traits")).to_have_text(attrs)
        shot(game, "counter")
        game.site(2)
        game.command({"op": "build", "site": 8, "kind": "volt"})
        game.until(69)
        aim(game, "waiting", "等入射程")
        game.until(70)
        aim(game, "active", "集火中")
        game.until(127)
        aim(game, "active", "魔法减伤")
        game.site(8)
        expect(game.find("#aim-advice")).to_have_text("减伤后 22→35")
        assert not game.find(".manage").evaluate(LAYOUT)
        shot(game, "resisted")
        game.click("[data-act=deselect]")
        game.click(CARD)
        expect(game.find(CARD)).to_be_hidden()


def sanctum(browser, size):
    with battle(browser, size, 9, resume=(5, 2625, SANCTUM)) as game:
        for site in (1, 3):
            game.command({"op": "sell", "site": site})
        air_badge(game, "uncovered")
        game.until(180)
        game.page.keyboard.press("q")
        aim(game, "uncovered", "对空塔够不到这路")
        expect(game.find("#aim-advice")).to_have_text("2号补豆荚连射")
        expect(game.find("#targets [data-intercept]")).to_have_attribute("data-site", "1")
        shot(game, "wrong-lane")
        game.command({"op": "build", "site": 1, "kind": "pod"})
        aim(game, "waiting", "等入射程")
        expect(game.find("#targets [data-intercept]")).to_have_count(0)
        game.until(298)
        aim(game, "active", "119/135")
        shot(game, "intercept")


def classic(browser):
    with battle(browser, "1366x768", 6, resume=(4, 22, [(0, {"op": "launch"})])) as game:
        expect(game.find(".hud[data-forest], .hud [data-air], .skill-type")).to_have_count(0)
        game.site(2)
        expect(game.find("[data-kind=nut]")).to_be_visible()
        expect(game.find(".build-traits, [data-kind=volt]")).to_have_count(0)
        game.click("[data-kind=nut]")
        game.site(2)
        expect(game.find(".tower-traits")).to_have_count(0)
        assert game.stored("run")["version"] == 4


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--sizes", nargs="+", default=SIZES)
    args = parser.parse_args()
    OUT = args.out
    OUT.mkdir(parents=True, exist_ok=True)
    with patch.object(medals, "DIST", args.dist.resolve()), sync_playwright() as pw, \
            pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
        print("Chromium", browser.version, "离线构建、受控帧、模拟触控和鼠标键盘", flush=True)
        classic(browser)
        for size in args.sizes:
            meadow(browser, size)
            mill(browser, size)
            nocturne(browser, size)
            sanctum(browser, size)
            print(size, "塔章与价格、升级收益、露珠医对空与减伤、下路补防通过", flush=True)
