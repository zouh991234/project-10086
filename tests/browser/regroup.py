"""真实点按预告里的塔位，古树失守后回到末波。先 npm run balance:relay，再运行此脚本。"""

import argparse
import json
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

import arsenal
import medals
from play import DIST, ROOT

SIZES = ["1366x768", "390x844", "844x390", "320x568", "320x320"]
SCOUT = '#panel button[data-act="scout-site"]'
MENU = '#panel .scout-sheet'
OUT = ROOT / "test-results" / "regroup"


def photo(game, size, name):
    game.page.screenshot(path=arsenal.OUT / f"{size}-{name}.png", animations="disabled", scale="css")


def check_jump(browser, size):
    with arsenal.battle(browser, size, 0) as game:
        game.click(".wave-plaque")
        expect(game.find(SCOUT)).to_have_attribute("data-pin", "2")
        expect(game.find(SCOUT + " .scout-price")).to_have_text("90 金")
        game.click("#panel .close")
        mark = game.find("#targets [data-scout-pin]")
        expect(mark).to_have_attribute("data-site", "2")
        expect(mark).to_have_attribute("data-scout-pin", "3")
        expect(game.find("#build-picker")).to_be_hidden()
        expect(game.find("#cash")).to_have_text("180")
        photo(game, size, "locate")
        game.click(".wave-plaque")
        game.click(SCOUT + " .scout-price")
        expect(mark).to_have_count(0)
        expect(game.find("#build-picker")).to_have_attribute("data-anchor", "2")
        expect(game.find("#build-picker [data-scouted]")).to_have_attribute("data-kind", "pod")
        expect(game.find("#cash")).to_have_text("180")
        assert game.stored("run") is None
        arsenal.shot(game, "open-site")

    with arsenal.battle(browser, size, 9, resume=(5, 2625, arsenal.SANCTUM)) as game:
        for site in (1, 3):
            game.command({"op": "sell", "site": site})
        game.until(180)
        game.page.keyboard.press("q")
        before = game.stored("run")
        cash = int(game.find("#cash").inner_text())
        for _ in range(2):
            game.click(".wave-plaque")
            expect(game.find(SCOUT)).to_have_attribute("data-pin", "1")
            expect(game.find(SCOUT)).to_have_attribute("data-pick", "pod")
            assert "还差" not in game.find(MENU).inner_text()
            photo(game, size, "flight-briefing")
            game.click(SCOUT + " .scout-note strong")
            expect(game.find(MENU)).to_have_count(0)
            expect(game.find("#build-picker")).to_have_attribute("data-anchor", "1")
            expect(game.find("#target-card")).to_contain_text("露珠医")
            expect(game.find("#cash")).to_have_text(str(cash))
            assert [e for e in game.stored("run")["record"] if e["command"]["op"] not in ("pause", "resume")] == before["record"]
        arsenal.shot(game, "ready-to-buy")
        game.click("#build-picker [data-scouted]")
        expect(game.find("#cash")).to_have_text(str(cash - 90))
        expect(game.find("#target-card")).to_contain_text("等入射程")
        assert game.stored("run")["record"][-1]["command"] == {"op": "build", "site": 1, "kind": "pod"}


def check_retry(browser, size):
    plans = ROOT / "test-results" / "chapter-relay"
    bad = json.loads((plans / "sanctum-a-450-miss.json").read_text(encoding="utf-8"))
    good = json.loads((plans / "sanctum-a-450.json").read_text(encoding="utf-8"))
    assert bad["phase"] == "lost" and good["stars"] == 3
    assert bad["record"][:-1] == good["record"][:-1]
    resume = 5, bad["beforeTick"], [(e["tick"], e["command"]) for e in bad["record"][:-1]]
    with arsenal.battle(browser, size, 9, resume=resume) as game:
        game.command(bad["record"][-1]["command"])
        elapsed = bad["endTick"] - bad["beforeTick"]
        game.until(elapsed, result=True)
        expect(game.find(".lost")).to_contain_text("蛾王冲到了古树")
        expect(game.find(".last-stand")).to_contain_text("剩")
        retry = ".lost [data-act=retry-wave]"
        expect(game.find(retry)).to_contain_text("重打第 10 波")
        # 先量首次出现的位置，不能让自动滚动遮住原本不易发现的操作。
        expect(game.find(retry)).to_be_in_viewport(ratio=1)
        assert game.find(retry).evaluate("""el => {
            const r = el.getBoundingClientRect();
            return r.height >= 44 && [0.2, 0.5, 0.8].every(
              f => el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height*f)));
        }"""), "未滑动前重打按钮被挡"
        photo(game, size, "breach")
        game.click(retry)
        expect(game.find(MENU)).to_be_visible()
        expect(game.find(".rush-line")).to_contain_text("第 9 波已结束")
        saved = game.stored("run")
        assert saved["version"] == 5 and saved["guardian"] == "guo"
        assert saved["record"][-1]["command"] == {"op": "pause"}
        assert saved["record"][:-1] == [r for r in good["record"] if r["tick"] < saved["tick"]]
        expect(game.find("#life")).to_have_text("10")
        # 末波已拿到的 175 金不能带回第九波结束时。
        assert saved["tick"] == good["waveStart"] - medals.LEVELS[9]["breakTicks"]
        expect(game.find("#cash")).to_have_text("278")
        expect(game.find("#charge")).to_have_text("2")
        photo(game, size, "regroup")
        game.click('[data-act="launch-next"]')
        game.page.evaluate("renderStart()")
        expect(game.find("#wave")).to_have_text("第 10 / 10 波")
        game.until(elapsed + good["offset"])
        game.command(good["record"][-1]["command"])
        game.until(elapsed + good["endTick"] - good["waveStart"], result=True)
        expect(game.find(".won .earned")).to_have_count(3)
        photo(game, size, "rescued")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", type=Path, default=DIST)
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--sizes", nargs="+", default=SIZES)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    with (patch.object(medals, "DIST", args.dist.resolve()), patch.object(arsenal, "OUT", args.out),
          sync_playwright() as p, p.chromium.launch(headless=True, args=["--mute-audio"]) as browser):
        for size in args.sizes:
            check_jump(browser, size)
            check_retry(browser, size)
            print(size, "预告查位、两次查看不扣费、确认补塔、古树失守退回末波改点三星通过", flush=True)


if __name__ == "__main__":
    main()
