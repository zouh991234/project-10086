"""营地头像、关卡挑战、战报和奖章特写的实际用图。只在本机普通 Web 构建运行。"""

import argparse
import json
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import Browser, Locator, Page, expect, sync_playwright

import medals
import play
from campaign import Campaign, FRAMES
from shortcuts import START

LAMP = "art/thumbs/medal-lamp.webp"
SMALL = "art/thumbs/medals.webp"
FULL = "art/medals.webp"
AWARDS = {"first-light": 1, "first-trio": 3, "two-crowns": 2, **{f"prism-{key}": 1 for key in medals.NAMES}}


def wearing(url: str, award: str) -> dict:
    # 合成游客只带一枚佩戴记录，不生成服务器验证标记。十关均通关，选关页可检查全部挑战。
    state = medals.initial_state()
    origin = state["origins"][0]
    origin["origin"] = url.rstrip("/")
    profile = origin["localStorage"][0]
    profile["value"] = json.dumps({**json.loads(profile["value"]), "stars": {lv["id"]: 3 for lv in medals.LEVELS}})
    album = dict(version=1, medals={award: {"value": AWARDS[award]}}, equipped=award, proofs={}, pinChanged=True)
    origin["localStorage"].append({"name": "project10086.medals", "value": json.dumps(album)})
    return state


def traffic(page: Page, root: Path, *sheets: str) -> dict:
    page.wait_for_load_state("networkidle")
    rows = page.evaluate("""() => performance.getEntriesByType('resource')
        .filter(r => r.name.endsWith('.webp'))
        .map(r => [new URL(r.name).pathname.slice(1), r.encodedBodySize])""")
    for name, size in rows:
        assert size == (root / name).stat().st_size > 0, name
    badges = [name for name, _ in rows if name in (LAMP, SMALL, FULL)]
    assert sorted(badges) == sorted({LAMP, *sheets}), f"奖章图片缺失或重复下载 {badges}"
    return {"badges": {n: size for n, size in rows if n in badges}, "webpBytes": sum(size for _, size in rows)}


def sprite(container: Locator, sheet: str) -> str:
    image = container.locator(".pic > i")
    expect(image).to_be_visible()
    source, crop = image.evaluate("""el => {
        const style = getComputedStyle(el)
        return [style.backgroundImage, style.backgroundPosition + '/' + style.backgroundSize]
    }""")
    assert source.endswith(f'/{sheet}")'), (sheet, source)
    return crop


def check_map(game: Campaign, sheet: str, root: Path, out: Path, award: str) -> dict:
    game.click(".home [data-act=levels]")
    sprite(game.find(".trials-link"), sheet)
    if not game.touch:
        sprite(game.find(".trail-note"), sheet)
    game.find(".journey-corner").screenshot(path=out / f"{award}-map.png", animations="disabled")
    game.click(".trials-link")
    lamp = game.find('.trial:has([data-track="prism-meadow"]) .medal-badge')
    sprite(lamp, sheet)
    expect(lamp.locator(".medal-flares" if award == "prism-meadow" else ".medal-lock")).to_be_visible()
    game.find(".trial:has([data-track='prism-meadow'])").screenshot(path=out / f"{award}-trial.png")
    result = traffic(game.page, root, sheet)
    game.click(".trial-back")
    game.click("#panel .close")
    return result


def win(game: Campaign, plan: dict) -> None:
    # 从空档直进首关，不经过收藏室或地图，避免提前加载奖章图集。
    game.click(START)
    expect(game.find("#launch")).to_be_visible()
    game.page.evaluate("renderStart()")
    for entry in plan["record"]:
        tick = entry["tick"]
        assert game.page.evaluate("n => playUntil([n,0,0,0])", tick) == [tick, ""]
        game.command(entry["command"])
    assert game.page.evaluate("n => playUntil([n,0,0,0])", plan["tick"]) == [plan["tick"], "result"]
    expect(game.find(".prize-strip")).to_have_attribute("data-medal", "prism-meadow")
    expect(game.find(".prize-strip .medal-flares")).to_be_visible()


def sample(browser: Browser, url: str, root: Path, out: Path, sheet: str, award: str, plan: dict) -> dict:
    touch = award != "first-light"
    width, height = (390, 844) if touch else (1366, 768)
    with browser.new_context(
        viewport={"width": width, "height": height}, device_scale_factor=2, reduced_motion="reduce",
        has_touch=touch, is_mobile=touch, service_workers="block", storage_state=wearing(url, award) if award else None,
    ) as context:
        context.route("**/*", lambda r: r.continue_() if r.request.method == "GET" and r.request.url.startswith(url)
                      else r.abort())
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda _: errors.append("脚本异常"))
        page.on("requestfailed", lambda _: errors.append("请求失败"))
        page.on("response", lambda r: errors.append(r.status) if r.status >= 400 else None)
        page.set_default_timeout(10000)
        if not award:
            page.add_init_script(FRAMES)
        page.goto(url, wait_until="networkidle")
        game = Campaign(page, touch)
        expect(game.find(START)).to_be_enabled()
        expect(game.find(".medal-door img")).to_have_attribute("src", "./" + LAMP)
        result = {"camp": traffic(page, root, sheet) if award else traffic(page, root)}
        if award:
            badge = game.find(".player-card .medal-badge")
            expect(badge).to_have_attribute("data-earned", "true")
            if award.startswith("prism-"):
                expect(badge.locator(".medal-flares")).to_be_visible()
            crop = sprite(badge, sheet)
            game.find(".player-card").screenshot(path=out / f"{award}-camp.png")
            if award == "first-light":
                game.click(".player-card")
                expect(game.find(".account-name")).to_have_text("游客")
                assert sprite(game.find(".identity .medal-badge"), sheet) == crop
                assert sprite(game.find(".account-earned"), sheet) == crop
                game.find(".identity").screenshot(path=out / "guest-card.png")
                game.click("#panel .close")
            if award in ("first-light", "prism-meadow"):
                result["mapAndTrials"] = check_map(game, sheet, root, out, award)
            game.click(medals.GALLERY)
            slot = game.find(f'.medal-slot[data-medal="{award}"]')
            expect(slot).to_have_attribute("data-equipped", "true")
            assert sprite(slot, FULL) == crop
            slot.click()
        else:
            win(game, plan)
            crop = sprite(game.find(".prize-strip"), sheet)
            result["prize"] = traffic(page, root, sheet)
            game.find(".prize-strip").screenshot(path=out / "prize.png", animations="disabled")
            game.click(".prize-strip")
        detail = game.find(".medal-detail")
        expect(detail).to_have_attribute("data-earned", "true")
        assert sprite(detail.locator(".medal-badge"), FULL) == crop, "详情和缩略图裁片不同"
        result["detail"] = traffic(page, root, sheet, FULL)
        result["crop"] = crop
        detail.locator(".medal-portrait").screenshot(path=out / f"{award or 'prize'}-detail.png")
        assert not errors, errors
        return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=play.DIST)
    parser.add_argument("--baseline", type=Path, help="对照仍在营地加载完整图集的旧包")
    parser.add_argument("--output", type=Path, default=play.ROOT / "test-results" / "medal-loading")
    args = parser.parse_args()
    plan = medals.proofs()[0]
    builds = [("baseline", args.baseline, FULL), ("candidate", args.dist, SMALL)]
    with sync_playwright() as driver, driver.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
        for label, root, sheet in builds:
            if not root:
                continue
            out = args.output / label
            out.mkdir(parents=True, exist_ok=True)
            with patch.object(play, "DIST", root.resolve()), play.serve_build() as url:
                rows = {key or "blank": sample(browser, url, root, out, sheet, key, plan) for key in ["", *AWARDS]}
            assert len({rows[key]["crop"] for key in AWARDS}) == len(AWARDS)
            assert rows["blank"]["crop"] == rows["prism-meadow"]["crop"]
            report = {"chromium": browser.version, "dpr": 2, "samples": rows}
            (out / "summary.json").write_text(json.dumps(report, indent=2), encoding="utf8")
            print(label, browser.version, len(AWARDS), "枚奖章和空档首关通过", rows["first-light"]["camp"]["badges"])


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("请开启 Python 断言")
    main()
