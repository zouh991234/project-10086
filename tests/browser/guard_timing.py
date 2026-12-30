"""经典 v4 守灯时机回归。合成游客档只到分歧前，随后在同源的两个普通 Web 包间实玩续局。

python -B tests/browser/guard_timing.py --dist dist --bridge outputs/v0.9.0/Web [--old-v4 <早期 v4 包>]
"""

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import Route, expect, sync_playwright

from campaign import FRAMES
from guard_resume import CARD, ORIGIN, Visitor
from hero_skills import BUTTON, NAMES, START
from play import DIST, ROOT


def resume(game: Visitor, build: str, saved: str, hearts: int) -> None:
    run = json.loads(saved)
    hero = run["guardian"]
    game.open(build, saved)
    expect(game.find(START)).to_contain_text("继续第")
    expect(game.find(START)).to_contain_text(NAMES[hero])
    game.click(START)
    expect(game.find(BUTTON)).to_have_attribute("data-hero", hero)
    expect(game.find(BUTTON)).to_have_attribute("data-locked", "false")
    expect(game.find("#speed")).to_have_text("1×")
    expect(game.find("#life")).to_have_text(str(hearts))
    game.page.evaluate("renderStart()")
    assert game.raw() == saved, f"{build} 读档未操作就改写了断点"


def target(game: Visitor, aim: str, text: str) -> None:
    expect(game.find(CARD)).to_be_visible()
    expect(game.find(CARD)).to_have_attribute("data-aim", aim)
    expect(game.find(f"{CARD} small")).to_have_text(text)


def save(game: Visitor, previous: str, tick: int, enemy: int | None = None) -> str:
    game.leave()
    raw = game.raw()
    assert raw
    prior = json.loads(previous)
    # 读档时自动继续，随后只允许实际的轮选和保存回营。普攻不该额外写指令。
    record = [*prior["record"], {"tick": prior["tick"], "command": {"op": "resume"}}]
    if enemy is not None:
        record.append({"tick": tick, "command": {"op": "focus", "target": {"type": "enemy", "id": enemy}}})
    record.append({"tick": tick, "command": {"op": "pause"}})
    assert json.loads(raw) == {**prior, "tick": tick, "record": record}, f"第 {tick} 步断点不符"
    (game.out / f"{prior['levelId']}-{tick}.json").write_text(raw, encoding="utf-8")
    return raw


def exercise(game: Visitor, initial: str, old_v4: bool) -> None:
    run = json.loads(initial)
    level = run["levelId"]
    grotto = level == "grotto"
    hero, start, mark, handoff, end = ("wei", 5700, 5787, 5806, 5897) if grotto else ("xu", 6200, 6446, 6459, 6472)
    assert (run["version"], run["seed"], run["guardian"], run["tick"], run["speed"]) == (4, 10086, hero, start, 1)
    aim, first, after = ("waiting", "双生菇 8/120", "双生菇 8/120") if grotto else (
        "active", "岩甲龟 192/310", "岩甲龟 79/310"
    )
    hearts = 9 if grotto else 1
    resume(game, "new", initial, 9 if grotto else 6)
    expect(game.find("#location")).to_have_text("晶芽石窟" if grotto else "月莲环池")
    game.until(mark - start)
    expect(game.find("#life")).to_have_text(str(hearts))
    expect(game.find(CARD)).to_be_hidden()
    game.click("#cycle")
    target(game, aim, first)
    game.shot(f"{level}-new-{mark}")
    saved = save(game, initial, mark, 200 if grotto else 218)

    if old_v4 and not grotto:
        # 早期普攻规则在 6445 步已败，不能接管仍有一灯的 6446 步断点。
        game.open("old-v4", saved)
        expect(game.find("#announcements")).to_contain_text("已保留原档")
        expect(game.find(START)).not_to_contain_text("继续第")
        game.shot("marsh-old-v4-retained")
        assert game.raw() == saved
        print("早期 v4 包拒读并保留月莲环池 6446 步原档")

    resume(game, "bridge", saved, hearts)
    target(game, aim, first)
    game.until(handoff - mark)
    expect(game.find("#life")).to_have_text(str(hearts))
    target(game, aim, after)
    game.shot(f"{level}-bridge-{handoff}")
    continued = save(game, saved, handoff)

    resume(game, "new", continued, hearts)
    target(game, aim, after)
    if grotto:
        game.until(1)
        expect(game.find(CARD)).to_be_hidden()
        expect(game.find("#life")).to_have_text("8")
    # 末步单独送一帧，避免一次前进多步掩盖提前结算。
    game.until(end - handoff - 1)
    game.until(end - handoff, result=True)
    expect(game.find("#panel-title")).to_have_text("守护成功")
    expect(game.find(".outcome .earned")).to_have_count(2)
    expect(game.find(".outcome .results span").first).to_have_text("1/10")
    game.page.wait_for_function("() => localStorage.getItem('project10086.run') === null", polling=50)
    assert game.stored("profile")["stars"][level] == 2
    assert level in game.stored("camp")["wins"][hero]
    game.shot(f"{level}-result")
    print(f"{level} {NAMES[hero]}，合成 {start} → 新版 {mark} → 回退 {handoff} → 新版 {end}，余 1 灯两星")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    parser.add_argument("--bridge", type=Path, required=True, help="可续玩同规则 v4 的普通 Web 回退包")
    parser.add_argument("--old-v4", type=Path, help="仍按早期普攻规则复演的普通 Web 包")
    parser.add_argument("--out", type=Path, default=ROOT / "test-results" / "rc0100" / "generation" / "guard-timing")
    args = parser.parse_args()
    builds = {"new": args.dist.resolve(), "bridge": args.bridge.resolve()}
    if args.old_v4:
        builds["old-v4"] = args.old_v4.resolve()
    if len(set(builds.values())) != len(builds):
        parser.error("请分别指定不同的普通 Web 构建目录")
    for name, root in builds.items():
        if not (root / "index.html").is_file():
            parser.error(f"{name} 缺少 index.html")
    fixtures = json.loads(subprocess.check_output(
        ["node", "--import", "tsx", "tools/guard-checkpoint.ts"],
        cwd=ROOT, env={**os.environ, "TSX_DISABLE_CACHE": "1"},
    ))
    assert [json.loads(item["run"])["levelId"] for item in fixtures] == ["grotto", "marsh"]
    errors = []

    def serve(route: Route) -> None:
        request = route.request
        name, _, file = urlsplit(request.url).path.lstrip("/").partition("/")
        root = builds.get(name)
        if root and request.method == "GET" and request.url.startswith(ORIGIN):
            path = (root / (file or "index.html")).resolve()
            if path.is_relative_to(root) and path.is_file():
                route.fulfill(path=path)
                return
        errors.append("请求超出普通 Web 包或资源缺失")
        route.abort()

    args.out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw, pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
        print(f"Chromium {browser.version}，1366×768，无头静音，受控帧，独立合成游客档")
        for item in fixtures:
            local = [
                {"name": "project10086.profile", "value": json.dumps(item["profile"])},
                {"name": "project10086.run", "value": item["run"]},
            ]
            state = {"cookies": [], "origins": [{"origin": ORIGIN.rstrip("/"), "localStorage": local}]}
            with browser.new_context(viewport={"width": 1366, "height": 768}, storage_state=state,
                                     service_workers="block") as ctx:
                ctx.route("**/*", serve)
                ctx.add_init_script(FRAMES)
                page = ctx.new_page()
                page.set_default_timeout(7500)
                page.on("pageerror", lambda error: errors.append(str(error)))
                game = Visitor(page, args.out)
                try:
                    exercise(game, item["run"], bool(args.old_v4))
                    assert not errors, errors
                except Exception:
                    game.shot(f"{json.loads(item['run'])['levelId']}-failure")
                    raise


if __name__ == "__main__":
    if sys.platform == "win32":
        for stream in (sys.stdout, sys.stderr):
            if not stream.isatty():
                stream.reconfigure(encoding="utf-8", line_buffering=True)
    main()
