"""挂起升级图，每轮交替等待开战和升级后重开。战场应各一份，回营应各零份。

python -B tests/browser/retained_art.py [--dist dist] [--cycles 6]
"""

import argparse
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from playwright.sync_api import CDPSession, Page, expect, sync_playwright

import play
from first_art import BUSY, LAUNCH, START, UPGRADE, Opening
from heap_metrics import heap_summary


def counts(page: Page, cdp: CDPSession) -> dict[str, int]:
    page.request_gc()
    cdp.send("HeapProfiler.collectGarbage")
    return heap_summary(cdp)["instances"]


def run(page: Page, url: str, cycles: int) -> None:
    game = Opening(page, url)
    cdp = page.context.new_cdp_session(page)
    camp = {"Session": 0, "Battle": 0}
    initial = counts(page, cdp)
    # 成品属性变动时，不能将无法识别实例当作已释放。
    if initial != {"Session": 1, "Battle": 1}:
        print(json.dumps({"initial": initial}))
        raise SystemExit(1)
    samples = []
    for cycle in range(1, cycles + 1):
        if cycle > 1:
            game.site(2)
            game.click("[data-kind=pod]")
            game.site(2)
            game.before_action()
        button = LAUNCH if cycle % 2 else UPGRADE
        game.click(button)
        expect(game.find(button)).to_have_attribute("aria-busy", "true")
        game.click("[data-act=pause]")
        expect(game.find(BUSY)).to_have_count(0)
        game.click("[data-act=retry]")
        game.ready()
        if cycle in (1, cycles // 2, cycles):
            samples.append({"restart": cycle, **counts(page, cdp)})

    # 先在图未返回时取样，再单独放行同一请求，区分立即释放与等网络恢复才释放。
    game.leave()
    expect(game.find(START)).to_be_visible()
    pending = counts(page, cdp)
    game.deliver()
    delivered = counts(page, cdp)
    print(json.dumps({"initial": initial, "field": samples, "campPending": pending, "campLoaded": delivered}))
    # 全部采完再判定，失败时也只输出计数，并以非零状态通知调用方。
    single = all(item["Session"] == item["Battle"] == 1 for item in samples)
    if not single or pending != camp or delivered != camp:
        raise SystemExit(1)


def main() -> None:
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
        sys.stderr.reconfigure(encoding="utf-8")
    if not __debug__:
        raise SystemExit("请开启 Python 断言")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=play.DIST, help="普通 Web 构建目录")
    parser.add_argument("--cycles", type=int, default=6, help="重开次数，至少 2 次")
    args = parser.parse_args()
    if args.cycles < 2:
        parser.error("--cycles 至少为 2，分别覆盖开战和升级")
    with (
        TemporaryDirectory(prefix="yadeng-retained-") as temp,
        patch.dict("os.environ", TEMP=temp, TMP=temp, TMPDIR=temp),
        patch.object(play, "DIST", args.dist.resolve()),
        play.serve_build() as url,
        sync_playwright() as driver,
    ):
        with driver.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
            with browser.new_context(
                viewport={"width": 1366, "height": 768}, service_workers="block", reduced_motion="reduce"
            ) as context:
                context.set_default_timeout(7500)
                run(context.new_page(), url, args.cycles)


if __name__ == "__main__":
    main()
