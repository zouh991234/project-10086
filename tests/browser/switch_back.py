"""换局取消应恢复原挑战、奖章、滚动位置和焦点，另一页换人后仍可继续旧局。"""

import argparse
from pathlib import Path
from unittest.mock import patch

import play
from camp_race import EQUIP, choose_xu, pair
from journey import seed
from playwright.sync_api import Browser, expect, sync_playwright


def verify(browser: Browser, url: str) -> None:
    with pair(browser, url) as (game, peer):
        page, find, click = game.page, game.find, game.click
        page.set_viewport_size(dict(width=390, height=844))
        seed(page, 10, 1)
        page.evaluate(play.FRAMES)
        click(".home [data-act=levels]")
        click(play.FIRST)
        click("#launch")
        game.advance(6)
        click("#hero-skill")
        game.leave()
        old = page.evaluate("localStorage.getItem('project10086.run')")
        assert old
        click(".home [data-act=levels]")
        click(".trials-link")
        last = '.trial [data-track="prism-sanctum"]'
        find(last).scroll_into_view_if_needed()
        top = find(".chapter-trials .paper").evaluate("el => el.scrollTop")
        assert top > 0
        click(last)
        expect(find("[data-act=fresh]")).to_have_attribute("data-track", "prism-sanctum")
        choose_xu(peer)
        peer.click(EQUIP)
        peer.saved(hero="xu")
        page.bring_to_front()
        expect(find("[data-act=fresh]")).to_have_attribute("data-hero", "xu")
        page.keyboard.press("Escape")
        expect(find(last)).to_be_focused()
        assert abs(find(".chapter-trials .paper").evaluate("el => el.scrollTop") - top) < 2
        click(".chapter-trials .trial-back")
        stage = '[data-act=stage][data-index="6"]'
        click(stage)
        click("#panel .close")
        expect(find(stage)).to_be_focused()
        click("#panel .close")
        expect(find(".home [data-act=levels]")).to_be_focused()

        click(".home [data-act=medals]")
        click('[data-act=medal-filter][data-filter="challenge"]')
        slot = '.medal-slot[data-medal="one-variety"]'
        click(slot)
        find("#medal-stage").select_option("mill")
        start = ".medal-actions [data-act=medal-play]"
        click(start)
        expect(find("[data-act=fresh]")).to_have_attribute("data-index", "1")
        page.set_viewport_size(dict(width=844, height=390))
        click("#panel .close")
        expect(find("#medal-stage")).to_have_value("mill")
        expect(find(start)).to_be_focused()
        expect(find(start)).to_be_in_viewport(ratio=0.98)
        click(".medal-back")
        expect(find(slot)).to_be_focused()
        expect(find('[data-filter="challenge"]')).to_have_attribute("aria-pressed", "true")
        click("#panel .close")
        expect(find(".home [data-act=medals]")).to_be_focused()
        assert page.evaluate("localStorage.getItem('project10086.run')") == old
        click(".home [data-act=start]")
        expect(find("#hero-skill")).to_have_attribute("data-hero", "guo")
        expect(find("#launch")).to_be_hidden()
        print("挑战长卷、地图节点、收藏详情、转屏与两页换人后均保留原选择，旧局可续。")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=play.DIST)
    dist = parser.parse_args().dist.resolve(strict=True)
    with patch.object(play, "DIST", dist), play.serve_build() as url, sync_playwright() as driver:
        with driver.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
            print("Chromium", browser.version)
            verify(browser, url)
