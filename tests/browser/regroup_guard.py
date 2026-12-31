"""古树取消炫彩追踪后重打末波，预告保存失败也能按首次断点续玩。"""

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

import arsenal
import medals
import regroup
from play import DIST, ROOT
from tracking import CHOICE, START, WATCH

OUT = ROOT / "test-results" / "rc0100" / "regroup-guard"
SIZE = "1366x768"
BREAK, CANCEL, LOST = 6205, 6355, 6975
RELEASE = {"op": "guard", "resting": False}


def sanctum():
    source = """
        import {prismTrials} from './tools/achievement-trials.ts';
        const {pass} = prismTrials(10086).find(({pass}) => pass.level.id === 'sanctum');
        console.log(JSON.stringify(pass.record));
    """
    record = json.loads(subprocess.check_output(
        ["node", "--import", "tsx", "--input-type=module", "-e", source],
        cwd=ROOT, env={**os.environ, "TSX_DISABLE_CACHE": "1"},
    ))
    # 末波开场后不执行达标路线的两次点灯，让蛾王自然越线。
    assert all(e["tick"] < BREAK for e in record[:-2])
    assert all(e["tick"] > CANCEL and e["command"]["op"] == "light" for e in record[-2:])
    entries = [(0, {"op": "guard", "resting": True})]
    entries.extend((e["tick"], e["command"]) for e in record[:-2])
    return 5, CANCEL, entries


# 失守清档后才安装。第一次写入后从游客档回读原文，只让预告暂停触发的第二次写入失败。
REFUSE_SECOND = """
() => {
    const save = Storage.prototype.setItem;
    const probe = window.regroupGuard = {first: null, refused: null};
    Storage.prototype.setItem = function(key, value) {
        if (this !== localStorage || key !== 'project10086.run') return save.call(this, key, value);
        if (probe.first !== null) {
            Storage.prototype.setItem = save;
            probe.refused = value;
            throw new DOMException('测试容量不足', 'QuotaExceededError');
        }
        save.call(this, key, value);
        probe.first = this.getItem(key);
    };
}
"""


def check_retry(browser, resume):
    with arsenal.battle(browser, SIZE, 9, resume=resume) as game:
        page, find = game.page, game.find
        initial = game.stored("run")
        expect(find("#wave")).to_have_text("第 10 / 10 波")
        expect(find(WATCH)).to_be_visible()
        expect(find(WATCH)).to_have_attribute("data-state", "tracking")
        game.skill("egg", False, "休战", locked=True)
        game.command({"op": "pause"})
        expect(find(CHOICE)).to_have_value("prism-sanctum")
        find(CHOICE).select_option(value="")
        expect(find(CHOICE)).to_have_value("")
        cancelled = game.stored("run")
        assert cancelled["tick"] == CANCEL
        assert cancelled["record"][-1] == {"tick": CANCEL, "command": RELEASE}
        game.command({"op": "resume"})
        expect(find(WATCH)).to_be_hidden()

        # 一帧可推进多步，先停在失守前一步，避免把更早的败局算作第 6975 步。
        game.until(LOST - CANCEL - 1)
        game.until(LOST - CANCEL, result=True)
        expect(find(".lost")).to_contain_text("蛾王冲到了古树")
        retry = ".lost [data-act=retry-wave]"
        expect(find(retry)).to_contain_text("重打第 10 波")
        assert game.stored("run") is None
        page.evaluate(REFUSE_SECOND)
        game.click(retry)
        expect(find(regroup.MENU)).to_be_visible()
        expect(find(".rush-line")).to_contain_text("第 9 波已结束")
        writes = page.evaluate("window.regroupGuard")
        assert writes["first"] and writes["refused"], "未观测到重打保存和预告暂停的两次写入"
        (arsenal.OUT / "first-run.json").write_text(writes["first"], encoding="utf-8")
        first = json.loads(writes["first"])
        expected = [*initial["record"], {"tick": BREAK, "command": RELEASE}]
        assert first == {**initial, "tick": BREAK, "record": expected}, "首次保存没有按当前选择解除休战"
        pause = {"tick": BREAK, "command": {"op": "pause"}}
        assert json.loads(writes["refused"]) == {**first, "record": [*expected, pause]}
        assert game.stored("run") == first, "预告保存失败后未保留首次断点"

        page.reload(wait_until="networkidle")
        expect(find(START)).to_contain_text("继续第 10 波")
        assert page.evaluate("localStorage.getItem('project10086.run')") == writes["first"]
        assert page.evaluate("localStorage.getItem('project10086.watch')") is None
        game.click(START)
        expect(find("#wave")).to_have_text("下波 10 / 10")
        page.evaluate("renderStart()")
        expect(find(WATCH)).to_be_hidden()
        game.skill("egg", False, "技能")
        game.command({"op": "pause"})
        expect(find(CHOICE)).to_have_value("")
        assert game.stored("run") == {**first, "record": [*expected, pause]}
        regroup.photo(game, SIZE, "untracked")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args()
    dist = args.dist.resolve()
    if not (dist / "index.html").is_file():
        parser.error("--dist 需指向普通 Web 构建目录")
    resume = sanctum()
    args.out.mkdir(parents=True, exist_ok=True)
    with (patch.object(medals, "DIST", dist), patch.object(arsenal, "OUT", args.out),
          sync_playwright() as pw, pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser):
        check_retry(browser, resume)
        print(f"Chromium {browser.version}，{SIZE} 离线游客，古树 {CANCEL} 步取消追踪、{LOST} 步失守，"
              f"重打首存 {BREAK} 步已解除休战，预告保存失败后重载仍未追踪", flush=True)


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    main()
