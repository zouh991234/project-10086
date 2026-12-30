"""草甸实玩断点升级与回退。--old 为 0.7.2，--bridge 为能续玩 v4 的兼容包。"""

import argparse
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import Page, Route, expect, sync_playwright

from campaign import FRAMES
from hero_skills import BUTTON, HEROES, START, WATCH, HeroGame
from leader_resume import CLOSE, NOTE, equip_king
from play import DIST, ROOT

ORIGIN = "http://127.0.0.1/"
CARD = "#target-card"
PRISM = "prism-meadow"


class Visitor(HeroGame):
    def __init__(self, page: Page, out: Path) -> None:
        super().__init__(page, False)
        self.out = out
        self.offset = 0

    def shot(self, label: str) -> None:
        self.page.screenshot(path=self.out / f"{label}.png", animations="disabled", timeout=20000)

    def raw(self) -> str | None:
        return self.page.evaluate("localStorage.getItem('project10086.run')")

    def open(self, build: str, saved: str | None = None) -> None:
        self.page.goto(f"{ORIGIN}{build}/", wait_until="networkidle")
        expect(self.find(START)).to_be_visible()
        assert self.raw() == saved, f"{build} 读取营地时改写了战斗断点"

    def king(self, build: str) -> None:
        self.open(build)
        expect(self.find(START)).to_have_text("开始守护")
        # 两个历史包的首礼按钮沿用旧文案。三个版本都必须显示零元并能选魔王郭。
        equip_king(self, cast=False, legacy_gift=build in ("old", "bridge"))
        self.click(CLOSE)
        self.click(START)
        self.field("king")
        self.launch()

    def launch(self) -> None:
        self.offset = 0
        self.click("#speed")
        expect(self.find("#speed")).to_have_text("2×")
        self.command({"op": "launch"})

    def at(self, tick: int) -> None:
        # campaign.FRAMES 按 30 Hz 给浏览器送帧。每次重载计时归零，2× 下每份时间走两步。
        assert tick >= self.offset and (tick - self.offset) % 2 == 0
        self.until((tick - self.offset) // 2)

    def save(self, tick: int, version: int, guardian: str | None, previous: str | None = None) -> str:
        self.leave()
        raw = self.raw()
        assert raw
        run = json.loads(raw)
        assert (run["tick"], run["speed"], run["levelId"], run["version"]) == (tick, 2, "meadow", version)
        if version == 4:
            assert run["guardian"] == guardian
        else:
            assert "guardian" not in run
        if previous:
            prior = json.loads(previous)
            assert run["seed"] == prior["seed"] and tick >= prior["tick"]
            assert run["record"][:len(prior["record"])] == prior["record"]
        assert run["record"][-1] == {"tick": tick, "command": {"op": "pause"}}
        return raw

    def resume(self, build: str, saved: str, hero: str = "king") -> None:
        self.open(build, saved)
        expect(self.find(START)).to_contain_text("继续第 1 波")
        self.click(START)
        self.field(hero)
        self.offset = json.loads(saved)["tick"]
        expect(self.find("#speed")).to_have_text("2×")
        expect(self.find("#launch")).to_be_hidden()
        assert self.raw() == saved, f"{build} 续玩未操作时改写了战斗断点"

    def target(self, enemy: int, hp: int) -> None:
        expect(self.find(CARD)).to_be_visible()
        expect(self.find(CARD)).to_have_attribute("data-aim", "waiting")
        expect(self.find(CARD)).to_contain_text(f"紫绒球 {hp}/65")
        run = self.stored("run")
        focus = [row["command"]["target"] for row in run["record"] if row["command"]["op"] == "focus"]
        assert focus[-1] == {"type": "enemy", "id": enemy}


def bridge_start(game: Visitor) -> None:
    # 若错传新版目录，单测续玩 v4 也会通过。先用空档确认兼容版新开局仍走旧规则。
    game.king("bridge")
    game.at(20)
    game.skill("m14", True, "M14")
    game.save(20, 1, None)
    print("兼容版空档新开局为 v1，保留手动 M14")


def legacy(game: Visitor, rollback: str) -> None:
    # 旧包亲自产生 v1 和 v2，中间交给新版继续一段，再交回旧包出招。
    game.king("old")
    game.at(20)
    first = game.save(20, 1, None)
    game.resume("new", first)
    game.skill("m14", True, "M14")
    game.at(22)
    first = game.save(22, 1, None, first)
    game.resume("old", first)
    game.click(BUTTON)
    game.at(24)
    game.impact("m14", "M14 · 命中 1 只 · 28 伤害")
    second = game.save(24, 2, None, first)

    game.resume("new", second)
    game.skill("awm", False, "24s")
    game.click("#cycle")
    game.target(1, 37)
    game.shot("legacy-preselect")
    fourth = game.save(24, 4, None, second)
    game.resume(rollback, fourth)
    game.at(402)
    game.target(1, 37)
    fourth = game.save(402, 4, None, fourth)
    game.resume("new", fourth)
    game.target(1, 37)
    game.at(830)
    expect(game.find("#wave")).to_have_text("第 2 / 10 波")
    game.skill("awm", True, "AWM")
    game.click(BUTTON)
    game.at(832)
    game.impact("awm", "AWM 首击 · 40 伤害")
    game.at(844)
    game.impact("awm", "AWM 追击 · 合计 65 伤害")
    game.skill("m14", False, "24s")
    game.shot("legacy-chase")
    game.save(844, 4, None, fourth)
    print("旧包 v1 经新版续玩仍为 v1，旧包 M14 写出 v2，提前点名转 v4 guardian=null，保留 37 血和旧 AWM 追击")


def guardian(game: Visitor, rollback: str, old: bool) -> None:
    # 不建塔，第一只紫绒球进入终点射程时的掉血只能来自 M14。
    game.king("new")
    game.at(20)
    game.click("#cycle")
    game.at(400)
    game.target(1, 65)
    game.at(402)
    game.target(1, 57)
    game.skill("awm", True, "AWM")
    assert "M14 步枪自动守灯" in game.find(BUTTON).get_attribute("title")
    game.shot("m14")
    basic = game.save(402, 4, "king")
    assert [row["command"]["op"] for row in json.loads(basic)["record"]] == ["launch", "focus", "pause"]
    game.click(HEROES)
    game.click("[data-act=leader-pick][data-hero=guo]")
    game.click("[data-act=leader-equip]")
    expect(game.find(NOTE)).to_contain_text("本局魔王郭已普攻，唐王郭下局出战")
    game.shot("locked-king")
    game.click(CLOSE)
    expect(game.find(HEROES)).to_have_attribute("data-hero", "guo")
    expect(game.find(START)).to_contain_text("魔王郭")
    assert game.raw() == basic
    game.resume("new", basic)
    game.target(1, 57)
    game.click("#cycle")
    game.target(2, 65)
    game.click(BUTTON)
    game.skill("awm", False, "24s")
    # 出招当步保存，狙击尚未结算。回退后应命中第二只，第一只仍由 M14 拦截。
    fired = game.save(402, 4, "king", basic)
    if old:
        game.open("old", fired)
        expect(game.find("#announcements")).to_contain_text("已保留原档")
        game.shot("old-retained")
        game.click(START)
        game.field("guo")
        game.launch()
        game.at(20)
        game.leave()
        assert game.raw() == fired, "旧包开新局覆盖了 v4"
    game.resume(rollback, fired)
    game.skill("awm", False, "24s")
    game.target(2, 65)
    game.shot(f"{rollback}-aim")
    game.at(404)
    expect(game.find(CARD)).to_be_hidden()
    expect(game.find("#cash")).to_have_text("187")
    game.click("#cycle")
    game.target(1, 57)
    game.at(418)
    game.target(1, 49)
    continued = game.save(418, 4, "king", fired)
    game.resume("new", continued)
    game.target(1, 49)
    game.at(432)
    game.target(1, 41)
    game.skill("awm", False, "23s")
    game.page.keyboard.press("j")
    game.shot("upgraded")
    final = game.save(432, 4, "king", continued)
    casts = [row for row in json.loads(final)["record"] if row["command"]["op"] == "hero"]
    assert casts == [{"tick": 402, "command": {"op": "hero", "hero": "king"}}]
    print(f"魔王郭首礼、普攻锁人、2× 续玩，新版 402 → {rollback} 418 → 新版 432 步，"
          "M14 扣至 41 血，AWM 击倒第二只且冷却 23 秒")


def resting(game: Visitor, rollback: str) -> None:
    game.open("new")
    game.click(".home [data-act=medals]")
    game.click(".medal-filters [data-filter=prism]")
    game.click(f"[data-act=medal-detail][data-medal={PRISM}]")
    game.click(f"[data-act=medal-play][data-track={PRISM}]")
    game.field("guo")
    game.launch()
    game.skill("egg", False, "休战", locked=True)
    game.at(20)
    game.click("#cycle")
    game.at(402)
    game.target(1, 65)
    saved = game.save(402, 4, "guo")
    game.resume(rollback, saved, "guo")
    expect(game.find(WATCH)).to_have_attribute("data-state", "tracking")
    game.skill("egg", False, "禁用" if rollback == "bridge" else "休战", locked=True)
    game.click(BUTTON)
    expect(game.find("#announcements")).to_contain_text("追踪炫彩时英雄休战")
    game.at(416)
    game.target(1, 65)
    game.shot("prism-resting")
    game.command({"op": "pause"})
    game.find("#watch-choice").select_option(value="honey-harvest")
    game.command({"op": "resume"})
    game.at(418)
    game.target(1, 49)
    active = game.save(418, 4, "guo", saved)
    orders = [row["command"] for row in json.loads(active)["record"]]
    assert not any(cmd["op"] == "hero" for cmd in orders)
    assert [cmd["resting"] for cmd in orders if cmd["op"] == "guard"] == [True, False]
    game.resume("new", active, "guo")
    game.target(1, 49)
    game.skill("egg", True, "出招")
    expect(game.find(WATCH)).to_have_attribute("data-state", "tracking")
    expect(game.find(WATCH)).to_contain_text("打碎蜜晶")
    game.shot("prism-released")
    print("炫彩休战续玩至 416 步仍为 65 血，改追普通奖章后普攻扣至 49 血，续玩保留蜜晶目标")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST, help="新版普通 Web 包，默认 dist")
    parser.add_argument("--old", type=Path, help="可生成 v1/v2 的旧版普通 Web 包")
    parser.add_argument("--bridge", type=Path, help="可续玩 v4 的兼容回退版普通 Web 包")
    parser.add_argument("--out", type=Path, default=ROOT / "test-results" / "rc080" / "recovery")
    args = parser.parse_args()
    paths = {"new": args.dist, "old": args.old, "bridge": args.bridge}
    builds = {key: path.resolve() for key, path in paths.items() if path}
    for name, folder in builds.items():
        if not (folder / "index.html").is_file():
            parser.error(f"{name} 缺少 index.html，请传入普通 Web 包目录")
    if not args.old:
        print("未提供 --old，未测旧版 v1/v2 升级和旧包保留 v4")
    if not args.bridge:
        print("未提供 --bridge，未测兼容版回退，仅重载新版")
    rollback = "bridge" if args.bridge else "new"
    errors = []

    # 同源隔离游客。只从所选 Web 目录响应页面和静态资源，不启动服务器或访问网络。
    def serve(route: Route) -> None:
        request = route.request
        name, _, relative = urlsplit(request.url).path.lstrip("/").partition("/")
        root = builds.get(name)
        if root and request.method == "GET" and request.url.startswith(ORIGIN):
            path = (root / (relative or "index.html")).resolve()
            if path.is_relative_to(root) and path.is_file():
                route.fulfill(path=path)
                return
        errors.append("请求超出普通 Web 包或资源缺失")
        route.abort()

    scenarios = []
    if args.bridge:
        scenarios.append((bridge_start,))
    if args.old:
        scenarios.append((legacy, rollback))
    scenarios.append((guardian, rollback, bool(args.old)))
    scenarios.append((resting, rollback))
    args.out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw, pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
        print(f"Chromium {browser.version}，1366×768，无头静音，受控帧，独立空白游客")
        for scenario, *params in scenarios:
            with browser.new_context(viewport={"width": 1366, "height": 768}, service_workers="block") as ctx:
                ctx.route("**/*", serve)
                ctx.add_init_script(FRAMES)
                page = ctx.new_page()
                page.set_default_timeout(7500)
                page.on("pageerror", lambda _: errors.append("页面脚本异常"))
                game = Visitor(page, args.out)
                try:
                    scenario(game, *params)
                    assert not errors, errors
                except Exception:
                    game.shot(f"{scenario.__name__}-failure")
                    raise


if __name__ == "__main__":
    if sys.platform == "win32":
        for stream in (sys.stdout, sys.stderr):
            if not stream.isatty():
                stream.reconfigure(encoding="utf-8", line_buffering=True)
    main()
