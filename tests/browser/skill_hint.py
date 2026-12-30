"""实点四位英雄的草甸第三波提示和「三哨守双桥」出招。仅双桥预置前两关三星。

python -B tests/browser/skill_hint.py --dist dist
"""

import argparse
import json
import sys
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch

import medals
from bridge_route import STEPS
from campaign import FRAMES
from hero_skills import BUTTON, NAMES, SKILLS, START, WATCH, HeroGame
from play import DIST, ROOT
from playwright.sync_api import Browser, expect, sync_playwright

OUT = ROOT / "test-results" / "skill-hint"
HINTS = {
    "guo": "金蛋弹退领头小兽",
    "xu": "标记领头小兽，让炮塔打得更疼",
    "wei": "给一群小兽减速",
    "king": "M14 跳射最多命中 4 只",
}


@contextmanager
def guest(browser: Browser, *, touch: bool, bridge: bool = False) -> Iterator[HeroGame]:
    state = medals.initial_state()
    profile = state["origins"][0]["localStorage"][0]
    profile["value"] = json.dumps({
        **json.loads(profile["value"]), "stars": {"meadow": 3, "mill": 3} if bridge else {},
    })
    width, height = (390, 844) if touch else (1366, 768)
    with browser.new_context(
        viewport={"width": width, "height": height}, has_touch=touch, is_mobile=touch,
        storage_state=state, service_workers="block", reduced_motion="reduce",
    ) as context:
        context.route("**/*", medals.serve)
        context.add_init_script(FRAMES)
        errors: list[str] = []
        context.on("weberror", lambda event: errors.append(str(event.error)))
        page = context.new_page()
        page.set_default_timeout(6500)
        page.goto(medals.ORIGIN, wait_until="networkidle")
        yield HeroGame(page, touch)
        assert not errors, errors


def no_hint(game: HeroGame) -> None:
    expect(game.find("#hero-skill[data-invite]")).to_have_count(0)
    expect(game.find("#hero-skill .lesson-glove")).to_be_hidden()
    expect(game.find("#tip")).not_to_contain_text("点左上头像")


def check_priority(game: HeroGame) -> None:
    # 同一步内进出各操作，排除波次切换或场上已无小兽的影响。
    glove = game.find("#hero-skill[data-invite] .lesson-glove")
    game.site(2)
    expect(game.find(".manage")).to_be_visible()
    no_hint(game)
    game.click("[data-act=deselect]")
    expect(glove).to_be_visible()
    game.click("#cycle")
    expect(game.find("#target-card")).to_be_visible()
    no_hint(game)
    game.click("#target-card")
    expect(glove).to_be_visible()
    game.spark.down()
    game.spark.aim(2, count=1)
    no_hint(game)
    game.spark.cancel()
    expect(glove).to_be_visible()
    for target in ("one-variety", ""):
        game.command({"op": "pause"})
        game.find("#watch-choice").select_option(value=target)
        game.command({"op": "resume"})
        if target:
            expect(game.find(WATCH)).to_have_attribute("data-state", "tracking")
            game.skill("egg", True, "出招")
            no_hint(game)
    expect(game.find(WATCH)).to_be_hidden()
    expect(glove).to_be_visible()


def meadow(game: HeroGame, hero: str) -> None:
    if hero == "king":
        for action in ("festival", "first-gift", "charge-confirm", "king-equip"):
            game.click(f"[data-act={action}]")
        game.click("#panel [data-act=close]")
    elif hero != "guo":
        game.equip(hero)
    game.click(START)
    game.field(hero)
    game.command({"op": "build", "site": 2, "kind": "pod"})
    game.command({"op": "upgrade", "site": 2})
    game.site(8)
    game.command({"op": "launch"})
    game.until(640)
    expect(game.find("#wave")).to_have_text("第 2 / 10 波")
    expect(game.find("#lesson")).to_have_attribute("data-step", "spark")
    no_hint(game)
    game.until(1200)
    expect(game.find("#wave")).to_have_text("第 3 / 10 波")
    expect(game.find("#charge")).to_have_text("1")
    expect(game.find("#lesson")).to_be_hidden()
    game.checkpoint(1, [])
    game.skill(SKILLS[hero], True, "M14" if hero == "king" else "出招")
    expect(game.find("#hero-skill[data-invite] .lesson-glove")).to_be_visible()
    tip = game.find("#tip")
    expect(tip).to_have_text(f"点左上头像 · {HINTS[hero]}")
    expect(tip).to_be_visible()
    expect(tip).to_have_css("opacity", "1")
    game.page.screenshot(path=OUT / f"{hero}-before.png", animations="disabled")
    if hero == "guo":
        check_priority(game)
        expect(tip).to_have_text(f"点左上头像 · {HINTS[hero]}")
    game.click(BUTTON)
    game.skill("awm" if hero == "king" else SKILLS[hero], False, "24s")
    assert game.checkpoint(2, [(1200, hero)]) == 1200
    no_hint(game)
    game.until(1230)
    no_hint(game)
    expect(tip).not_to_contain_text(HINTS[hero])
    expect(game.find("#charge")).to_have_text("1")
    game.page.screenshot(path=OUT / f"{hero}-after.png", animations="disabled")
    print(f"{NAMES[hero]} 留 1 枚萤火，第三波提示「{HINTS[hero]}」，出招一次后撤下")


def bridge_watch(game: HeroGame) -> None:
    game.click(medals.GALLERY)
    game.click(".medal-filters [data-filter=challenge]")
    game.click("[data-act=medal-detail][data-medal=bridge-watch]")
    game.click("[data-act=medal-play][data-track=bridge-watch]")
    expect(game.find("#location")).to_have_text("莓溪双桥")
    watch = game.find(WATCH)
    expect(watch).to_contain_text("三哨守双桥")
    game.page.evaluate("renderStart()")
    for tick, command in STEPS:
        if tick > 1200:
            break
        game.until(tick)
        game.command(command)
    game.until(1200)
    expect(game.find("#wave")).to_have_text("第 3 / 8 波")
    expect(watch).to_have_attribute("data-state", "tracking")
    expect(watch).to_contain_text("塔 3/3 · 点灯 0 次")
    game.skill("egg", True, "出招")
    no_hint(game)
    game.click(BUTTON)
    game.skill("egg", False, "24s")
    run = game.stored("run")
    assert run and run["levelId"] == "brook" and run["version"] == 2, run
    casts = [row for row in run["record"] if row["command"]["op"] == "hero"]
    assert casts == [{"tick": 1200, "command": {"op": "hero", "hero": "guo"}}], casts
    game.until(1230)
    expect(watch).to_have_attribute("data-state", "tracking")
    expect(watch).to_contain_text("三哨守双桥")
    expect(watch).to_contain_text("塔 3/3 · 点灯 0 次")
    game.page.screenshot(path=OUT / "bridge-after.png", animations="disabled")
    print("主动追踪三哨守双桥，三塔时唐王郭出招成功，追踪仍有效")


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    dist = parser.parse_args().dist.resolve()
    if not (dist / "index.html").is_file():
        raise FileNotFoundError(dist / "index.html")
    OUT.mkdir(parents=True, exist_ok=True)
    with patch.object(medals, "DIST", dist), sync_playwright() as pw:
        with pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
            print(f"Chromium {browser.version}，受控帧，独立静音游客，仅双桥预置前两关三星")
            for hero in HINTS:
                with guest(browser, touch=hero != "guo") as game:
                    meadow(game, hero)
            with guest(browser, touch=False, bridge=True) as game:
                bridge_watch(game)
