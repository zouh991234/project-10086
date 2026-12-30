"""战斗长按与单次键盘操作。python -B tests/browser/key_repeat.py [--dist dist]"""

import argparse
import sys
from collections.abc import Callable
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import Browser, expect, sync_playwright

import play

PAUSE = "[data-act=pause]"
FORECAST = ".wave-plaque"
HERO = "#hero-skill"
SPEED = "[data-act=speed]"


def checkpoint(game: play.Meadow) -> dict:
    run = game.page.evaluate("JSON.parse(localStorage.getItem('project10086.run'))")
    assert run and run["levelId"] == "meadow", run
    return run


def hold_dialog(game: play.Meadow, key: str, button: str = "") -> None:
    keyboard = game.page.keyboard
    title = "来袭预告" if button == FORECAST else "第 1 关 · 晴风草甸"
    game.advance(6)
    if button:
        # 点开一次再退出，让浏览器把焦点交还给原按钮。
        game.click(button)
        keyboard.press("Escape")
        expect(game.find(button)).to_be_focused()
    keyboard.down(key)
    expect(game.find("#panel-title")).to_have_text(title)
    paused = checkpoint(game)
    assert paused["record"][-1]["command"]["op"] == "pause"
    # 同一次按住期间第二个 down 是浏览器的 repeat，不能激活新聚焦的关闭按钮。
    keyboard.down(key)
    keyboard.up(key)
    game.advance(100)
    assert game.find("#panel").is_visible(), f"长按 {key} 意外关闭了{title}"
    expect(game.find("#life")).to_have_text("10")
    assert checkpoint(game) == paused, "暂停期间战斗仍在推进"
    keyboard.press("Escape")
    expect(game.find("#panel")).to_be_hidden()
    game.advance(6)
    keyboard.press("x")
    assert checkpoint(game)["tick"] > paused["tick"], "独立按键未恢复战斗"


def hold_hero(game: play.Meadow) -> None:
    # 第一只小兽还没出场。按住回车直到技能可用，不能替玩家放招。
    keyboard = game.page.keyboard
    game.click(HERO)
    expect(game.find(HERO)).to_be_focused()
    expect(game.find(HERO)).to_have_attribute("data-ready", "false")
    keyboard.down("Enter")
    game.advance(6)
    expect(game.find(HERO)).to_have_attribute("data-ready", "true")
    keyboard.down("Enter")
    keyboard.up("Enter")
    idle = checkpoint(game)
    assert idle["version"] == 4 and idle["guardian"] == "guo"
    assert [e["command"]["op"] for e in idle["record"]] == ["launch"], "回车重复事件自动使用了英雄技能"
    keyboard.press("Enter")
    run = checkpoint(game)
    assert run["version"] == 4 and run["guardian"] == "guo"
    assert [e["command"]["op"] for e in run["record"]] == ["launch", "hero"]


def hold_speed(game: play.Meadow, key: str) -> None:
    keyboard = game.page.keyboard
    game.click(SPEED)
    expect(game.find(SPEED)).to_be_focused()
    expect(game.find("#speed")).to_have_text("2×")
    keyboard.down(key)
    keyboard.down(key)
    if key == "Space":
        assert checkpoint(game)["speed"] == 2, "空格应在松键时确认"
    keyboard.up(key)
    assert checkpoint(game)["speed"] == 1, f"长按 {key} 应只切换一次倍速"
    keyboard.press(key)
    expect(game.find("#speed")).to_have_text("2×")


def modified_space(game: play.Meadow) -> None:
    game.click(SPEED)
    expect(game.find(SPEED)).to_be_focused()
    changed = []
    for modifier in ("Control", "Alt", "Meta"):
        before = checkpoint(game)["speed"]
        game.page.keyboard.press(f"{modifier}+Space")
        if checkpoint(game)["speed"] != before:
            changed.append(modifier)
    assert not changed, f"{'、'.join(changed)} 配合空格误切倍速"


def shortcuts(game: play.Meadow) -> None:
    press = game.page.keyboard.press
    game.advance(6)
    press("v")
    expect(game.find("#panel-title")).to_have_text("来袭预告")
    press("j")
    press("x")
    press("Escape")
    expect(game.find("#panel")).to_be_hidden()
    expect(game.find("#speed")).to_have_text("1×")
    expect(game.find(HERO)).to_have_attribute("data-ready", "true")
    press("Space")
    expect(game.find("#panel-title")).to_have_text("第 1 关 · 晴风草甸")
    press("Enter")
    expect(game.find("#panel")).to_be_hidden()
    press("j")
    assert [e["command"]["op"] for e in checkpoint(game)["record"]] == [
        "launch", "pause", "resume", "pause", "resume", "hero",
    ]


def run(browser: Browser, url: str) -> None:
    cases: dict[str, Callable[[play.Meadow], None]] = {
        "首只小兽出现时长按回车": hold_hero,
        "长按 Esc 暂停": lambda g: hold_dialog(g, "Escape"),
        "长按空格暂停": lambda g: hold_dialog(g, "Space"),
        "暂停按钮长按回车": lambda g: hold_dialog(g, "Enter", PAUSE),
        "预告按钮长按回车": lambda g: hold_dialog(g, "Enter", FORECAST),
        "倍速按钮长按回车": lambda g: hold_speed(g, "Enter"),
        "倍速按钮长按空格": lambda g: hold_speed(g, "Space"),
        "倍速按钮组合键": modified_space,
        "单次按键与弹窗内屏蔽": shortcuts,
    }
    failed = []
    for label, check in cases.items():
        errors: list[str] = []
        with browser.new_context(
            viewport={"width": 1120, "height": 720}, reduced_motion="reduce", service_workers="block"
        ) as context:
            context.route("**/*", lambda r: r.continue_() if r.request.url.startswith(url) else r.abort())
            context.add_init_script(play.FRAMES)
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(url, wait_until="networkidle")
            game = play.Meadow(page, False)
            game.click(".home [data-act=start]")
            game.click("#launch")
            try:
                check(game)
                assert not errors, errors
            except AssertionError as error:
                failed.append(f"{label}　{error}")
                print("失败", failed[-1])
            else:
                print("通过", label)
    if failed:
        raise AssertionError(f"{len(failed)}/{len(cases)} 项键盘操作失败")


def main() -> None:
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
        sys.stderr.reconfigure(encoding="utf-8")
    if not __debug__:
        raise SystemExit("请开启 Python 断言")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=play.DIST, help="普通 Web 构建目录")
    dist = parser.parse_args().dist.resolve()
    with patch.object(play, "DIST", dist), play.serve_build() as url, sync_playwright() as driver:
        with driver.chromium.launch(headless=True, args=["--disable-background-networking"]) as browser:
            print(f"Chromium {browser.version}，本机隔离游客，受控战斗帧")
            run(browser, url)


if __name__ == "__main__":
    main()
