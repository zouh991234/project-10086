"""从营地实玩四位英雄。先执行 npx --no-install tsx tools/hero-balance.ts 生成草甸新旧两套记录。

python tests/browser/hero_skills.py --dist dist
仅控制浏览器帧时间。战斗、免费首礼、续玩和领奖均走游戏入口，独立游客档只读核对。
"""

import argparse
import json
import re
import sys
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import Browser, Route, expect, sync_playwright

import play
from campaign import FRAMES, Campaign
from first_run import check_controls

OUT = play.ROOT / "test-results" / "hero-skills"
BALANCE = play.ROOT / "test-results" / "hero-balance.json"
START = ".home [data-act=start]"
HEROES = "[data-act=heroes]"
BUTTON = "#hero-skill"
CHARGE = "#skill-charge"
WATCH = "#medal-watch"
NAMES = {"guo": "唐王郭", "xu": "徐教授", "wei": "摸鱼伟", "king": "魔王郭"}
SKILLS = {"guo": "egg", "xu": "chalk", "wei": "fish", "king": "awm"}


class HeroGame(Campaign):
    def shot(self, label: str) -> None:
        self.page.screenshot(path=OUT / f"{label}.png", animations="disabled", timeout=20000)

    def stored(self, name: str) -> dict | None:
        return self.page.evaluate("key => JSON.parse(localStorage.getItem(key))", "project10086." + name)

    def checkpoint(self, version: int, casts: list[tuple[int, str]]) -> int:
        run = self.stored("run")
        assert run and run["levelId"] == "meadow" and run["version"] == version, run
        if version in (4, 5):
            assert run["guardian"] == self.leader
        else:
            assert "guardian" not in run
        actual = [(row["tick"], row["command"]["hero"]) for row in run["record"]
                  if row["command"]["op"] == "hero"]
        assert actual == casts, (actual, casts)
        return run["tick"]

    def equip(self, hero: str) -> None:
        self.click(HEROES)
        expect(self.find("[data-act=leader-pick]")).to_have_count(4)
        choice = f'[data-act=leader-pick][data-hero="{hero}"]'
        self.click(choice)
        expect(self.find(choice)).to_have_attribute("aria-pressed", "true")
        expect(self.find("#panel")).to_contain_text(NAMES[hero])
        self.click("[data-act=leader-equip]")
        self.click("#panel [data-act=close]")
        expect(self.find(HEROES)).to_have_attribute("data-hero", hero)
        camp = self.stored("camp")
        assert camp and camp["hero"] == hero and not camp["firstGift"], camp

    def field(self, hero: str) -> None:
        self.leader = hero
        self.focus = None
        expect(self.find("#world")).to_be_visible()
        expect(self.find("#location")).to_have_text("晴风草甸")
        expect(self.find(BUTTON)).to_have_attribute("data-hero", hero)
        expect(self.find(BUTTON)).to_have_attribute("aria-keyshortcuts", "J")
        assert NAMES[hero] in (self.find(BUTTON).get_attribute("aria-label") or "")
        self.page.evaluate("renderStart()")
        check_controls(self.page, "#hero-skill, #crystal-goal, .controls button")
        self.check_sites()

    def skill(self, skill: str, ready: bool, label: str, *, locked: bool = False) -> None:
        button = self.find(BUTTON)
        expect(button).to_have_attribute("data-skill", skill)
        expect(button).to_have_attribute("data-ready", str(ready).lower())
        expect(button).to_have_attribute("data-locked", str(locked).lower())
        expect(self.find(CHARGE)).to_have_text(label)

    def impact(self, skill: str, text: str) -> None:
        note = self.find(f'#announcements[data-skill="{skill}"]')
        expect(note).to_have_text(text)
        expect(note).to_be_visible()
        expect(note).to_be_in_viewport(ratio=1)

    def until(self, tick: int, *, result: bool = False) -> None:
        reached = self.page.evaluate("n => playUntil([n, 0, 0, 0])", tick)
        assert reached == [tick, "result" if result else ""], (reached, tick, result)


@contextmanager
def visitor(browser: Browser, url: str, label: str, size: tuple[int, int], touch: bool) -> Iterator[HeroGame]:
    errors: list[str] = []

    def local_only(route: Route) -> None:
        if route.request.url.startswith(url):
            route.continue_()
        else:
            errors.append("尝试访问本地构建以外的资源")
            route.abort()

    with browser.new_context(
        viewport={"width": size[0], "height": size[1]}, has_touch=touch, is_mobile=touch,
        device_scale_factor=2 if touch else 1, service_workers="block",
    ) as context:
        context.route("**/*", local_only)
        context.add_init_script(FRAMES)
        page = context.new_page()
        page.set_default_timeout(7500)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("response", lambda response: errors.append(f"HTTP {response.status} {response.url}")
                if response.status >= 400 else None)
        game = HeroGame(page, touch)
        try:
            page.goto(url, wait_until="networkidle")
            expect(game.find(HEROES)).to_have_attribute("data-hero", "guo")
            yield game
            assert not errors, errors
        except Exception:
            game.shot(f"{label}-failure")
            if errors:
                print(errors, file=sys.stderr)
            raise


def free_hero(browser: Browser, url: str, hero: str, size: tuple[int, int]) -> None:
    skill = SKILLS[hero]
    with visitor(browser, url, hero, size, hero != "guo") as game:
        if hero != "guo":
            game.equip(hero)
        game.click(START)
        game.field(hero)
        game.skill(skill, False, "技能")
        game.click(BUTTON)
        expect(game.find("#announcements")).to_contain_text("等小兽出现")
        assert game.stored("run") is None
        game.command({"op": "launch"})
        game.page.keyboard.press("j")
        assert game.checkpoint(5, []) == 0
        game.until(1)
        game.skill(skill, True, "出招")
        game.command({"op": "pause"})
        game.page.keyboard.press("j")
        assert game.checkpoint(5, []) == 1
        game.command({"op": "resume"})
        game.until(120)
        # 灯火牌与技能分开。点生命数不能放招或改变纯塔记录。
        old = game.stored("run")
        game.click("#life")
        game.skill(skill, True, "出招")
        assert game.stored("run") == old
        assert game.find(BUTTON).evaluate("""e => {
          const b=e.getBoundingClientRect()
          const life=document.querySelector('#life').getBoundingClientRect()
          const wings=document.querySelector('#wings').getBoundingClientRect()
          return b.width>=43.99 && b.height>=43.99 && b.top > life.bottom &&
            b.top+b.height/2 > innerHeight*.7 && b.bottom<=innerHeight+.5 &&
            (b.right<=wings.left+.5 || b.bottom<=wings.top+.5)
        }""")
        if game.touch:
            game.click("#hero-skill .skill-portrait")
        else:
            game.page.keyboard.press("j")
        game.skill(skill, False, "24s")
        game.page.keyboard.press("j")
        game.click(BUTTON)
        assert game.checkpoint(5, [(120, hero)]) == 120
        game.until(129 if hero == "wei" else 123)
        game.shot(skill)
        game.until(150)
        game.skill(skill, False, "23s")
        # 重载后 rAF 从零计时，游戏续玩则从已保存的模拟步继续。
        offset = 0
        if hero == "xu":
            game.leave()
            offset = game.checkpoint(5, [(120, hero)])
            assert offset == 150
            game.page.reload(wait_until="networkidle")
            game.equip("wei")
            expect(game.find(START)).to_contain_text("继续第 1 波")
            game.click(START)
            game.field("xu")
            game.skill("chalk", False, "23s")
        game.until(839 - offset)
        game.skill(skill, False, "1s")
        game.page.keyboard.press("j")
        game.checkpoint(5, [(120, hero)])
        game.until(840 - offset)
        game.skill(skill, True, "出招")
        game.click(BUTTON)
        assert game.checkpoint(5, [(120, hero), (840, hero)]) == 840
        game.skill(skill, False, "24s")
        print(f"{size} {NAMES[hero]} 首只入场、暂停、出招和 720 步冷却通过")


def tracked_prism(browser: Browser, url: str) -> None:
    with visitor(browser, url, "prism", (320, 568), True) as game:
        game.click(".home [data-act=medals]")
        game.click(".medal-filters [data-filter=prism]")
        game.click("[data-act=medal-detail][data-medal=prism-meadow]")
        game.click("[data-act=medal-play][data-track=prism-meadow]")
        game.field("guo")
        game.command({"op": "launch"})
        game.until(90)
        game.skill("egg", False, "休战", locked=True)
        game.click(BUTTON)
        expect(game.find("#announcements")).to_contain_text("追踪炫彩时英雄休战，普攻和大招都停用")
        game.page.keyboard.press("j")
        game.checkpoint(5, [])
        expect(game.find(WATCH)).to_have_attribute("data-state", "tracking")
        game.command({"op": "pause"})
        game.find("#watch-choice").select_option(value="")
        game.command({"op": "resume"})
        game.skill("egg", True, "出招")
        game.page.keyboard.press("j")
        game.checkpoint(5, [(90, "guo")])
        game.command({"op": "pause"})
        game.find("#watch-choice").select_option("prism-meadow")
        game.command({"op": "resume"})
        expect(game.find(WATCH)).to_have_attribute("data-state", "missed")
        expect(game.find(WATCH)).to_contain_text("已使用英雄技能")
        print("炫彩追踪禁用头像和 J，解除后可出手，重新追踪仍失去本局资格")


def king_battle(game: HeroGame, plan: dict, *, capture: bool) -> None:
    game.field("king")
    game.skill("awm", False, "AWM")
    casts: list[tuple[int, str]] = []
    for event in plan["record"]:
        tick, command = event["tick"], event["command"]
        game.until(tick)
        if command["op"] != "hero":
            game.command(command)
            continue
        first = not casts
        game.skill("awm", True, "AWM")
        if first:
            game.click(BUTTON)
        else:
            game.page.keyboard.press("j")
        casts.append((tick, "king"))
        assert game.checkpoint(5, casts) == tick
        game.skill("awm", False, "24s")
        result = "AWM 击倒岩甲龟 · 打掉最后 86 点血" if first else "AWM 命中暮冠兽 · 扣血 160"
        # 桌面逐步看结算，短横屏一次推进三步，目标离场后仍要报对名字和实扣。
        game.until(tick + (1 if capture else 3))
        game.impact("awm", result)
        if capture:
            game.until(tick + 3)
            game.shot("awm-first" if first else "awm-boss")
        else:
            assert game.find("#announcements").evaluate("""e =>
                e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1
            """), (game.page.viewport_size, result)
        # 旧规则会在 12 步后追击，新局始终只射出一发。
        game.until(tick + 13)
        game.impact("awm", result)
    assert len(casts) == 2
    game.until(plan["tick"] - 1)
    game.until(plan["tick"], result=True)
    expect(game.find("#panel-title")).to_have_text("守护成功")
    expect(game.find(".criterion.pass")).to_have_count(3)
    game.page.wait_for_function("!localStorage.getItem('project10086.run')", polling=20)
    assert game.stored("run") is None


def reopen_meadow(game: HeroGame) -> None:
    game.page.reload(wait_until="networkidle")
    expect(game.find(HEROES)).to_have_attribute("data-hero", "king")
    game.click(".home [data-act=levels]")
    game.click(play.FIRST)


def last_hit(game: HeroGame) -> None:
    # 同一关重复布阵，用真实豆荚把第一只小兽从 65 血打到 1 血。
    reopen_meadow(game)
    game.field("king")
    game.command({"op": "build", "kind": "pod", "site": 2})
    game.command({"op": "launch"})
    game.until(80)
    expect(game.find(BUTTON + "[data-low-target]")).to_have_count(0)
    for tick, hp in [(91, 33), (103, 17), (116, 1)]:
        game.until(tick)
        expect(game.find(BUTTON)).to_have_attribute("data-low-target", str(hp))
        game.skill("awm", True, "AWM")
    expect(game.find(BUTTON)).to_have_attribute("title", re.compile("瞄准紫绒球，仅剩 1 点血"))
    game.shot("awm-before-last-hit")
    game.click(BUTTON)
    game.until(117)
    expect(game.find(BUTTON + "[data-low-target]")).to_have_count(0)
    game.impact("awm", "AWM 击倒紫绒球 · 打掉最后 1 点血")
    game.shot("awm-last-hit")
    print("AWM 就绪时显示瞄准者 33、17、1 血，仍可主动击倒并核对实扣")


def king_no_chase(game: HeroGame) -> None:
    game.page.set_viewport_size({"width": 390, "height": 844})
    # 在当前独立游客上下文恢复旧版开波断点。不能将未出招的旧局悄悄改为守灯新局。
    old = dict(version=1, levelId="meadow", seed=10086, tick=0, speed=1, record=[
        {"tick": 0, "command": {"op": "build", "site": 2, "kind": "pod"}},
        {"tick": 0, "command": {"op": "launch"}},
    ])
    game.page.evaluate("run=>localStorage.setItem('project10086.run',JSON.stringify(run))", old)
    game.page.reload(wait_until="networkidle")
    expect(game.find(START)).to_contain_text("继续第 1 波")
    game.click(START)
    game.field("king")
    game.skill("m14", False, "M14")
    game.until(1)
    game.click(BUTTON)
    game.until(2)
    game.impact("m14", "M14 · 命中 1 只 · 28 伤害")
    game.until(721)
    game.skill("awm", True, "AWM")
    game.click(BUTTON)
    assert game.checkpoint(2, [(1, "king"), (721, "king")]) == 721
    # 豆荚已把领头绒球打到 33 血。首击击倒它，另两只仍在场，不能改报追击。
    game.until(722)
    game.impact("awm", "AWM 首击 · 33 伤害")
    game.until(733)
    game.impact("awm", "AWM 首击 · 33 伤害")
    game.until(734)
    game.impact("awm", "AWM 33 伤害 · 目标离场，未追击")
    game.shot("awm-no-chase")
    print("竖屏 M14 命中 1 只，AWM 首击击倒剩 33 血的绒球，0.4 秒后说明未追击，不追加伤害")


def first_gift(browser: Browser, url: str, plan: dict) -> None:
    with visitor(browser, url, "king", (1366, 768), False) as game:
        game.click(HEROES)
        game.click("[data-act=leader-pick][data-hero=king]")
        expect(game.find("#panel [data-act=leader-equip]")).to_have_count(0)
        game.click("#panel [data-act=close]")
        game.click("[data-act=festival]")
        game.click("[data-act=first-gift]")
        expect(game.find("#panel")).not_to_contain_text("模拟")
        expect(game.find("#panel [data-act=charge-confirm]")).to_have_text("确认入队")
        expect(game.find("#panel #gift-terms")).to_contain_text("无需付款 · 每队限领一次")
        game.click("[data-act=charge-confirm]")
        game.click("[data-act=king-equip]")
        game.click("#panel [data-act=close]")
        start = game.stored("camp")
        assert start and start["hero"] == "king" and start["firstGift"] and start["points"] == 6, start
        game.click(START)
        king_battle(game, plan, capture=True)
        won = game.stored("camp")
        assert won and won["wins"]["king"] == ["meadow"] and won["dew"] == start["dew"] + 2, won
        expect(game.find(".squad-payout")).to_contain_text("今日首胜 +1")
        expect(game.find(".squad-payout")).to_contain_text("首次亲守 +1")
        game.shot("victory")
        game.page.set_viewport_size({"width": 568, "height": 320})
        reopen_meadow(game)
        king_battle(game, plan, capture=False)
        again = game.stored("camp")
        assert again and again["dew"] == won["dew"] and again["wins"] == won["wins"], again
        expect(game.find(".squad-payout")).to_have_count(0)
        print("免费确认入队，桌面与短横屏 AWM 击倒剩 86 血的岩甲龟、命中暮冠兽扣血 160，两局三星且星露不重复发放")
        last_hit(game)
        king_no_chase(game)


def main() -> None:
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=play.DIST, help="冻结的 Web 构建目录")
    dist = parser.parse_args().dist.resolve()
    if not (dist / "index.html").is_file():
        raise FileNotFoundError(dist / "index.html")
    if not BALANCE.is_file():
        raise FileNotFoundError("请先执行 npx --no-install tsx tools/hero-balance.ts")
    study = json.loads(BALANCE.read_text(encoding="utf-8"))
    plan = study["snipe"]
    assert plan["levelId"] == "meadow" and plan["stars"] == 3 and plan["casts"] == 2
    OUT.mkdir(parents=True, exist_ok=True)
    with patch.object(play, "DIST", dist), play.serve_build() as url, sync_playwright() as pw:
        with pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
            print(f"Chromium {browser.version}，受控帧，独立游客档")
            free_hero(browser, url, "guo", (1366, 768))
            free_hero(browser, url, "xu", (390, 844))
            free_hero(browser, url, "wei", (844, 390))
            tracked_prism(browser, url)
            first_gift(browser, url, plan)


if __name__ == "__main__":
    main()
