"""空白访客实玩提前迎战并刷新续玩。可用 --old 和 --bridge 同源切换普通 Web 包。"""

import argparse
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import Route, expect, sync_playwright

from play import DIST, FRAMES, ROOT, Meadow

OUT = ROOT / "test-results" / "rush-resume"
ORIGIN = "http://rush.test/"
START = ".home [data-act=start]"
RUSH = "#panel [data-act=rush]"
WATCH = "#medal-watch"
PRISM = "prism-meadow"


class Visitor(Meadow):
    # 没有外部旧包时，从当前默认的守灯局走同一条两波合并路径。
    guarded = False

    def open(self, build: str) -> None:
        url = ORIGIN + build + "/"
        if self.page.url == url:
            self.page.reload(wait_until="networkidle")
        else:
            self.page.goto(url, wait_until="networkidle")
        expect(self.find(START)).to_be_visible()

    def stored(self) -> str:
        return self.page.evaluate("localStorage.getItem('project10086.run')")

    def check(self, version: int, previous: dict | None = None) -> dict:
        run = json.loads(self.stored())
        assert (run["levelId"], run["version"], run["speed"]) == ("meadow", 5 if self.guarded else version, 2)
        if self.guarded:
            assert run["guardian"] == "guo"
        else:
            assert "guardian" not in run
        record = run["record"]
        if previous:
            assert record[:len(previous["record"])] == previous["record"]
            assert run["tick"] >= previous["tick"]
        ops = [row["command"]["op"] for row in record]
        assert ops.count("launch") == 2 and ops.count("hero") == int(version >= 2)
        assert ops.count("rush") == int(version == 3)
        return run

    def resume(self, build: str, saved: dict) -> None:
        self.open(build)
        expect(self.find(START)).to_contain_text("继续第")
        assert json.loads(self.stored()) == saved
        self.click(START)
        expect(self.find("#speed")).to_have_text("2×")
        expect(self.find("#launch")).to_be_hidden()
        replay = [entry["command"]["op"] for entry in saved["record"]]
        if "hero" in replay:
            expect(self.find("#hero-skill")).to_have_attribute("data-hero", "guo")
            expect(self.find("#hero-skill")).to_have_attribute("data-ready", "false")
        if "rush" in replay:
            expect(self.find(WATCH)).to_contain_text("打碎蜜晶")
            expect(self.find("#charge")).to_have_text("3")
            expect(self.find("#light-time")).to_be_visible()

    def track(self, goal: str) -> None:
        self.click("[data-act=pause]")
        self.find("#watch-choice").select_option(value=goal)
        self.click("#panel .middle")

    def no_offer(self) -> None:
        expect(self.find(".rush-ready")).to_have_count(0)
        self.click(".wave-plaque")
        expect(self.find(".forecasts")).to_be_visible()
        expect(self.find(RUSH)).to_have_count(0)
        self.click("#panel .close")

    def shot(self, name: str) -> None:
        self.page.screenshot(path=OUT / f"{name}.png", animations="disabled")


def play(game: Visitor, builds: dict[str, Path]) -> None:
    # 第一波真等到波间再按开波。新版读取旧档后应从普通第二波开始。
    initial = next(key for key in ("old", "bridge", "new") if key in builds)
    game.guarded = initial == "new"
    game.open(initial)
    expect(game.find(START)).to_have_text("开始守护")
    game.click(START)
    game.ready()
    game.click("[data-act=speed]")
    game.purchase(2, 90, 80, build="pod")
    game.click("#launch")
    game.site(8)
    game.purchase(0, 90, build="pod")
    game.site(7)
    game.advance(until="#launch:not([hidden])")
    game.click("#launch")
    game.leave()
    first = game.check(1)
    game.resume("new", first)
    expect(game.find("#wave")).to_have_text("第 2 / 10 波")
    game.purchase(3, 135, build="nut")
    game.site(9)
    game.advance(until="#charge", minimum=3)
    game.purchase(4, 90, build="pod")
    game.site(10)
    game.purchase(3, 110)
    game.advance(240, until="#forecast.rush-ready")
    expect(game.find("#charge")).to_have_text("4")
    wave = game.find("#wave").inner_text()
    current = int(wave.split()[1])
    game.track(PRISM)
    expect(game.find(WATCH)).to_have_attribute("data-state", "tracking")
    game.no_offer()
    game.track("")
    expect(game.find(".wave-plaque.rush-ready")).to_be_visible()
    game.click("#hero-skill")
    game.leave()
    second = game.check(2, first)

    # 保持同一战斗步，先让兼容包在真正符合合波条件时打开预告。
    for build in ("old", "bridge"):
        if build in builds:
            game.resume(build, second)
            expect(game.find("#wave")).to_have_text(wave)
            game.no_offer()
            game.leave()
            resumed = game.check(2, second)
            assert resumed["tick"] == second["tick"]
            second = resumed
    game.resume("new", second)
    game.click("#forecast")
    expect(game.find(RUSH)).to_be_visible()
    game.shot("offer")
    game.click(RUSH)
    merged = f"{current}、{current + 1} 波同守"
    expect(game.find("#wave")).to_have_text(merged)
    third = game.check(3, second)
    assert third["tick"] == second["tick"]
    assert third["record"][-1]["command"] == {"op": "rush"}
    game.advance(2)
    game.light(2)
    game.track(PRISM)
    expect(game.find(WATCH)).to_have_attribute("data-state", "missed")
    expect(game.find(WATCH)).to_contain_text("已提前迎战")
    game.shot("missed")
    game.track("honey-harvest")
    game.leave()
    saved = game.check(3, third)
    assert any(row["command"]["op"] == "light" for row in saved["record"][len(third["record"]):])
    game.resume("new", saved)
    expect(game.find("#wave")).to_have_text(merged)
    game.leave()
    saved = game.check(3, saved)

    if "old" in builds:
        raw = game.stored()
        game.open("old")
        expect(game.find("#announcements")).to_contain_text("已保留原档")
        assert game.stored() == raw
        game.shot("old")
        game.click(START)
        game.click("#launch")
        game.advance(3)
        game.leave()
        assert game.stored() == raw, "旧版开新局后覆盖了 v3"

    for build in ("bridge", "new"):
        if build not in builds:
            continue
        game.resume(build, saved)
        expected = merged if build == "new" else f"第 {current + 1} / 10 波"
        expect(game.find("#wave")).to_have_text(expected)
        game.shot(build)
        game.advance(3)
        game.leave()
        updated = game.check(3, saved)
        assert updated["tick"] > saved["tick"]
        print(f"{build} 续玩 {merged}，v{updated['version']} 从 {saved['tick']} 步推进到 {updated['tick']} 步")
        saved = updated


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    parser.add_argument("--old", type=Path, help="仅支持 v1/v2 的旧版 Web 包")
    parser.add_argument("--bridge", type=Path, help="可续玩 v3、不发起合波的过渡版 Web 包")
    args = parser.parse_args()
    paths = {"new": args.dist, "old": args.old, "bridge": args.bridge}
    builds = {key: path.resolve() for key, path in paths.items() if path}
    for folder in builds.values():
        if not (folder / "index.html").is_file():
            raise FileNotFoundError(folder / "index.html")
    errors = []

    # 三个目录共用同一来源的访客存储。所有资源从磁盘响应，不监听端口。
    def serve(route: Route) -> None:
        request = route.request
        name, _, relative = urlsplit(request.url).path.lstrip("/").partition("/")
        if request.method == "GET" and request.url.startswith(ORIGIN) and name in builds:
            path = (builds[name] / (relative or "index.html")).resolve()
            if path.is_relative_to(builds[name]) and path.is_file():
                route.fulfill(path=path)
                return
        errors.append("请求超出普通 Web 包或资源缺失")
        route.abort()

    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as driver, driver.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
        with browser.new_context(viewport={"width": 1366, "height": 768}, service_workers="block") as context:
            context.route("**/*", serve)
            context.add_init_script(FRAMES)
            page = context.new_page()
            page.set_default_timeout(6000)
            page.on("pageerror", lambda error: errors.append(str(error)))
            game = Visitor(page, False)
            print(f"Chromium {browser.version}，空白访客，受控帧，{', '.join(builds)}")
            try:
                play(game, builds)
                assert not errors, errors
            except Exception:
                game.shot("failure")
                print(errors, file=sys.stderr)
                raise


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    main()
