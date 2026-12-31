"""蜂蜜回廊分波守，早灯失守后只重打末波，等金圈再把萤火拖到 5 号炮。

python -B tests/browser/hive_light.py --dist dist --sizes 1366x768 390x844
浏览器只读取本地构建和独立游客档。控制绘制帧，鼠标和模拟触控都走实际拖放。
"""

import argparse
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

import arsenal
import medals
from first_run import check_controls
from play import DIST, ROOT
from regroup import MENU, SIZES

OUT = ROOT / "test-results" / "rc0100" / "hive-light"
START = 7184
BREAK = START - medals.LEVELS[3]["breakTicks"]
LOSS = 8309 - START
WIN = 8084 - BREAK
RETRY = ".lost [data-act=retry-wave]"
MARK = "#targets [data-hive-light]"

# 只重放玩家指令。主案 A 前五笔购买后在 9 号补一级豆荚，木台下标从 0 数。
ENTRIES = (
    (0, {"op": "build", "site": 0, "kind": "wax"}),
    (0, {"op": "build", "site": 2, "kind": "pod"}),
    (0, {"op": "launch"}),
    (916, {"op": "focus", "target": {"type": "crystal", "site": 6}}),
    (1246, {"op": "upgrade", "site": 2}),
    (2120, {"op": "focus", "target": {"type": "crystal", "site": 7}}),
    (2540, {"op": "build", "site": 4, "kind": "nut"}),
    (2810, {"op": "upgrade", "site": 0}),
    (3229, {"op": "focus", "target": {"type": "crystal", "site": 8}}),
    (3320, {"op": "build", "site": 8, "kind": "pod"}),
    (3320, {"op": "focus", "target": {"type": "crystal", "site": 9}}),
)
PREFIX = [{"tick": tick, "command": cmd} for tick, cmd in ENTRIES]


def photo(game, size, name):
    # 三颗星依次入场，结算图留在全部点亮时。战场仍按设置显示萤火动效。
    game.page.screenshot(path=arsenal.OUT / f"{size}-{name}.png", scale="css",
                         animations="disabled" if name == "rescued" else "allow")


def quiet(game):
    expect(game.find("[data-hive-light]")).to_have_count(0)
    expect(game.find("#wings[aria-description]")).to_have_count(0)
    expect(game.find("#tip")).not_to_contain_text("拖萤火到金圈")


def cue(game, reduced):
    expect(game.find(MARK)).to_have_attribute("data-site", "4")
    expect(game.find("#wings[data-hive-light]")).to_have_accessible_description("拖到 5 号塔，2 座塔射速翻倍")
    tip = game.find("#tip[data-hive-light]")
    expect(tip).to_have_text("拖萤火到金圈 · 2 塔射速翻倍")
    expect(tip).to_be_in_viewport(ratio=1)
    expect(game.find("#charge")).to_have_text("4")
    expect(game.find("#light-time")).to_be_hidden()
    check_controls(game.page, "#wings, #hero-skill, .wave-plaque, #cycle")
    # 两个亮圈不截留点击。飞行终点跟随真实投影，低动态只剩静态描边。
    assert game.find(MARK).evaluate("""(target, reduced) => {
        const lamp = document.querySelector('#wings')
        const a = lamp.getBoundingClientRect(), b = target.getBoundingClientRect()
        const x = b.x + b.width / 2, y = b.y + b.height / 2
        const delta = name => parseFloat(lamp.style.getPropertyValue(name))
        const ring = el => getComputedStyle(el, '::before')
        return document.elementFromPoint(x, y)?.id === 'world'
          && Math.abs(a.x + a.width / 2 + delta('--hive-x') - x) < 1
          && Math.abs(a.y + a.height / 2 + delta('--hive-y') - y) < 1
          && [target, lamp].every(el => parseFloat(ring(el).borderTopWidth) >= 2
            && ring(el).pointerEvents === 'none' && (ring(el).animationName === 'none') === reduced)
          && (getComputedStyle(lamp, '::after').animationName === 'none') === reduced
    }""", reduced), (game.page.viewport_size, reduced)


def drop(game, size, tick, name):
    before = game.stored("run")

    def preview():
        quiet(game)
        expect(game.find("[data-boost-site]")).to_have_count(2)
        for index in (4, 8):
            tag = game.find(f'[data-boost-site="{index}"]:not(.relay)')
            expect(tag).to_have_text("×2")
            expect(tag).to_be_in_viewport(ratio=1)
        assert game.stored("run") == before
        game.page.evaluate("renderStart()")
        photo(game, size, name)

    game.spark.drop(4, 2, preview=preview)
    expect(game.find("#light-time")).to_have_attribute("data-count", "2")
    expected = {"tick": tick, "command": {"op": "light", "site": 4}}
    assert game.stored("run") == {**before, "tick": tick, "record": [*before["record"], expected]}


def retry(browser, size):
    with arsenal.battle(browser, size, 3, resume=(5, START, ENTRIES)) as game:
        find = game.find
        game.page.evaluate("""() => {
            window.hiveDrops = []
            addEventListener('pointerdown', e => {
              if (e.isTrusted && e.target.closest('#wings')) hiveDrops.push(e.pointerType)
            }, true)
        }""")
        expect(find("#wave")).to_have_text("第 8 / 8 波")
        expect(find("#medal-watch")).to_be_hidden()
        expect(find('#targets [data-site="4"]')).to_have_attribute("aria-label", "5 号爆栗炮 1 级")
        expect(find('#targets [data-site="8"]')).to_have_attribute("aria-label", "9 号豆荚连射 1 级")
        game.until(300)
        quiet(game)
        assert game.stored("run")["record"] == PREFIX
        drop(game, size, START + 300, "early")
        game.until(660)
        quiet(game)
        game.until(LOSS - 1)
        game.until(LOSS, result=True)
        expect(find(".lost .last-stand")).to_contain_text("坚持到第 8 波")
        expect(find(RETRY)).to_contain_text("重打第 8 波")
        expect(find(RETRY)).to_contain_text("保留前 7 波")
        expect(find(RETRY)).to_be_in_viewport(ratio=1)
        check_controls(game.page, RETRY)
        photo(game, size, "lost")
        game.click(RETRY)

        # 重打回到第七波结束时，清掉上一轮用灯指令和末波赚到的金币。
        expect(find(MENU)).to_be_visible()
        expect(find(".rush-line")).to_contain_text("第 7 波已结束")
        quiet(game)
        saved = game.stored("run")
        assert saved["version"] == 5 and saved["guardian"] == "guo" and saved["tick"] == BREAK
        assert saved["record"] == [*PREFIX, {"tick": BREAK, "command": {"op": "pause"}}]
        expect(find("#cash")).to_have_text("943")
        expect(find("#life")).to_have_text("10")
        expect(find("#charge")).to_have_text("4")
        photo(game, size, "regroup")
        game.click('#panel [data-act="launch-next"]')
        expect(find("#panel")).to_be_hidden()
        expect(find("#wave")).to_have_text("第 8 / 8 波")
        game.page.evaluate("renderStart()")
        # 波次播报按真实时间消失，不能把跳过的绘制帧当作已经看完播报。
        expect(find("#announcements")).to_be_hidden()
        record = [*saved["record"], *({"tick": BREAK, "command": {"op": op}} for op in ("resume", "launch"))]
        assert game.stored("run")["record"] == record
        game.until(LOSS + 300)
        quiet(game)
        game.until(LOSS + 660)
        assert game.stored("run")["record"] == record
        cue(game, True)
        photo(game, size, "reduced")
        game.page.emulate_media(reduced_motion="no-preference")
        cue(game, False)
        photo(game, size, "cue")
        drop(game, size, BREAK + 660, "aim")
        assert game.page.evaluate("hiveDrops") == ["touch" if game.touch else "mouse"] * 2
        game.until(LOSS + 661)
        quiet(game)
        photo(game, size, "lit")
        game.until(LOSS + WIN - 1)
        game.until(LOSS + WIN, result=True)
        expect(find(".won .earned")).to_have_count(3)
        expect(find(".won .results > span").first).to_have_text("10/10")
        expect(find(".won .results")).to_contain_text("拦下 199 只")
        photo(game, size, "rescued")


def interrupt(browser, size, forecast):
    with arsenal.battle(browser, size, 3, resume=(5, START + 540, ENTRIES)) as game:
        game.until(120)
        cue(game, True)
        if forecast:
            game.click(".wave-plaque")
            expect(game.find(MENU)).to_be_visible()
            quiet(game)
            game.click("#panel .close")
            expect(game.find("#panel")).to_be_hidden()
            game.page.evaluate("renderStart()")
        else:
            game.site(4)
            expect(game.find("#shop .manage")).to_be_visible()
            quiet(game)
            game.click("[data-act=deselect]")
        game.until(210)
        quiet(game)
        expect(game.find("#charge")).to_have_text("4")
        assert [row for row in game.stored("run")["record"] if row["command"]["op"] not in ("pause", "resume")] == PREFIX


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=DIST)
    parser.add_argument("--sizes", nargs="+", default=SIZES)
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    dist, out = args.dist.resolve(), args.out.resolve()
    if not (dist / "index.html").is_file():
        raise FileNotFoundError(dist / "index.html")
    if not out.is_relative_to((ROOT / "test-results").resolve()):
        parser.error("--out 应位于 test-results 下")
    out.mkdir(parents=True, exist_ok=True)
    with (patch.object(medals, "DIST", dist), patch.object(arsenal, "OUT", out),
          sync_playwright() as p, p.chromium.launch(headless=True, args=["--mute-audio"]) as browser):
        for size in args.sizes:
            retry(browser, size)
            interrupt(browser, size, forecast=True)
            interrupt(browser, size, forecast=False)
            print(size, "第八波早灯失守、重打等金圈、5 和 9 号联亮三星、低动态、预告与选塔让位通过", flush=True)


if __name__ == "__main__":
    main()
