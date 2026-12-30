"""0.9.0、0.10.0 与同内核回退包的真实游客续玩。三个普通 Web 包共用同源存储。

python -B tests/browser/affinity_resume.py --old outputs/v0.9.0/Web --dist dist --bridge <同内核回退包>
新旧局均从空白游客实玩，不注入断点、星级或奖章。0.9.0 只作 v4 来源与拒读 v5 的反例。
"""

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from playwright.sync_api import Route, WebSocketRoute, expect, sync_playwright

from campaign import FRAMES
from guard_resume import CARD, ORIGIN, PRISM, Visitor, guardian, resting
from hero_skills import START, WATCH
from meadow_retry import REST
from play import DIST, ROOT
from startup import MIME, bundle
from tracking import open_goal

OUT = ROOT / "test-results" / "rc0100" / "generation" / "affinity"
MARK = "localStorage.getItem('project10086.watch')"


def meadow_plan() -> dict:
    # 两代实玩完全相同的 0.9.0 购买、清障和点灯操作，不随现行攻略调平。
    source = """
        import {classicPrisms} from './tests/classic-records.ts';
        console.log(JSON.stringify(classicPrisms.find(plan => plan.id === 'prism-meadow')));
    """
    plan = json.loads(subprocess.check_output(
        ["node", "--import", "tsx", "--input-type=module", "-e", source],
        cwd=ROOT, env={**os.environ, "TSX_DISABLE_CACHE": "1"},
    ))
    assert (plan["levelId"], plan["seed"], plan["tick"]) == ("meadow", 10086, 6133)
    return plan


def handoff(game: Visitor, build: str, version: int, tick: int, orders: list[dict]) -> None:
    game.leave()
    orders.append({"tick": tick, "command": {"op": "pause"}})
    raw = game.raw()
    assert raw and json.loads(raw) == {
        "version": version, "levelId": "meadow", "seed": 10086, "guardian": "guo",
        "tick": tick, "speed": 1, "record": orders,
    }, f"v{version} 第 {tick} 步，回营后的阵容或指令不符"
    watch = game.page.evaluate(MARK)
    assert watch and watch.startswith(f"meadow:{PRISM}:10086:")
    game.open(build, raw)
    wave = 10 if tick == 5776 else 9
    expect(game.find(START)).to_contain_text(f"继续第 {wave} 波")
    game.click(START)
    game.field("guo")
    expect(game.find("#wave")).to_have_text(f"第 {wave} / 10 波")
    expect(game.find("#speed")).to_have_text("1×")
    expect(game.find("#life")).to_have_text("10")
    expect(game.find("#charge")).to_have_text("3" if wave == 10 else "4")
    expect(game.find(WATCH)).to_have_attribute("data-state", "tracking")
    expect(game.find(WATCH)).to_contain_text("一萤守草甸")
    game.skill("egg", False, "休战", locked=True)
    assert game.raw() == raw and game.page.evaluate(MARK) == watch, f"{build} 未操作就改写了断点或追踪"
    orders.append({"tick": tick, "command": {"op": "resume"}})


def turtle(game: Visitor, version: int) -> None:
    # 同一只岩甲龟，旧局只有护甲，新局另有 20% 物抗。核对实扣，避免只校验版本号。
    expect(game.find(CARD)).to_have_attribute("data-aim", "active")
    health = "106/310" if version == 4 else "86/248"
    expect(game.find(CARD + " small")).to_have_text(f"岩甲龟 {health}")
    if version == 4:
        expect(game.find(CARD)).not_to_contain_text("物抗")
    else:
        expect(game.find(CARD)).to_contain_text("物抗 20%")


def prism(game: Visitor, source: str, plan: dict) -> None:
    version = 4 if source == "classic" else 5
    game.open(source)
    expect(game.find(START)).to_have_text("开始守护")
    open_goal(game)
    game.field("guo")
    orders = [REST, *plan["record"][:-1]]
    for row in orders[1:]:
        game.until(row["tick"])
        game.command(row["command"])
    game.until(4909)
    game.click("#cycle")
    orders.append({"tick": 4909, "command": {"op": "focus", "target": {"type": "enemy", "id": 96}}})
    turtle(game, version)
    handoff(game, "new", version, 4909, orders)
    turtle(game, version)
    game.shot("turtle")
    game.click(CARD)
    orders.append({"tick": 4909, "command": {"op": "focus", "target": None}})
    game.until(5200 - 4909)
    handoff(game, "rollback", version, 5200, orders)
    lamp = plan["record"][-1]
    assert lamp == {"tick": 5776, "command": {"op": "light", "site": 2}}
    game.until(5776 - 5200)
    game.command(lamp["command"])
    orders.append(lamp)
    handoff(game, "new", version, 5776, orders)
    game.until(6132 - 5776)
    game.until(6133 - 5776, result=True)
    expect(game.find(".outcome.won .earned")).to_have_count(3)
    expect(game.find(".medal-recap")).to_have_attribute("data-state", "achieved")
    game.page.wait_for_function("localStorage.getItem('project10086.run') === null", polling=25)
    assert game.page.evaluate(MARK) is None
    # 旧证明只有五个字段。两代都保留真实暂停、恢复和点名，去掉开局的英雄休战指令。
    proof = dict(id=PRISM, levelId="meadow", seed=10086, tick=6133, record=orders[1:])
    if version == 5:
        proof["version"] = 5
    assert game.stored("medals")["proofs"][PRISM] == proof
    game.shot("prism")
    game.open("rollback")
    assert game.stored("medals")["proofs"][PRISM] == proof
    assert game.stored("profile")["stars"] == {"meadow": 3}
    camp = game.stored("camp")
    assert camp["wins"]["guo"] == ["meadow"] and camp["dew"] == 2
    print(f"{source} v{version} 第 4909 步 → 新版 5200 → 回退 5776 → 新版 6133 三星，回退保留炫彩凭证和 2 星露")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--old", type=Path, default=ROOT / "outputs" / "v0.9.0" / "Web")
    parser.add_argument("--dist", type=Path, default=DIST)
    parser.add_argument("--bridge", type=Path, required=True, help="空档开 v5 且能继续 v4、v5 的回退包")
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    roots = {"classic": args.old.resolve(), "new": args.dist.resolve(), "rollback": args.bridge.resolve()}
    if not __debug__ or len(set(roots.values())) != 3:
        parser.error("请开启 Python 断言并分别指定三份普通 Web 构建目录")
    builds = {}
    for name, folder in roots.items():
        files, info = bundle(folder)
        builds[name] = files
        print(name, info["files"], str(info["sha256"])[:16])
    errors: list[str] = []

    def serve(route: Route) -> None:
        request = route.request
        key, _, path = request.url.removeprefix(ORIGIN).partition("?")[0].partition("/")
        path = path or "index.html"
        files = builds.get(key)
        if request.method == "GET" and request.url.startswith(ORIGIN) and files and path in files:
            route.fulfill(body=files[path], content_type=MIME[Path(path).suffix])
            return
        errors.append("请求超出普通 Web 包或资源缺失")
        route.abort()

    def reject_socket(socket: WebSocketRoute) -> None:
        errors.append("出现 WebSocket 请求")
        socket.close()

    win = meadow_plan()
    scenarios = (
        ("v4-prism", prism, "classic", win),
        ("v5-prism", prism, "new", win),
        ("v4-guard", guardian, "rollback", None, "classic"),
        ("v5-guard", guardian, "rollback", "classic"),
        ("rollback-start", resting, "new", "rollback"),
    )
    args.out.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=args.out.resolve()) as scratch, patch.dict(
        os.environ, {"TEMP": scratch, "TMP": scratch, "TMPDIR": scratch}
    ), sync_playwright() as pw, pw.chromium.launch(
        headless=True, args=["--mute-audio", "--disable-background-networking"]
    ) as browser:
        print(f"Chromium {browser.version}，1366×768，无头静音，同源离线拦截，受控帧")
        for label, scenario, *params in scenarios:
            folder = args.out / label
            folder.mkdir(exist_ok=True)
            with browser.new_context(viewport={"width": 1366, "height": 768}, offline=True,
                                     service_workers="block") as context:
                context.route("**/*", serve)
                context.route_web_socket("**/*", reject_socket)
                context.add_init_script("window.AudioContext = window.webkitAudioContext = undefined;\n" + FRAMES)
                context.on("weberror", lambda _: errors.append("页面脚本异常"))
                page = context.new_page()
                page.set_default_timeout(8000)
                game = Visitor(page, folder)
                try:
                    scenario(game, *params)
                    assert not errors, errors
                except Exception:
                    game.shot("failure")
                    raise


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    main()
