"""构建后运行 python -B tests/browser/prize_navigation.py，离线从空档打出七枚奖章。"""

import json
import subprocess

from playwright.sync_api import expect, sync_playwright

from campaign import FRAMES
from first_run import START, check_controls
from medals import Collector, EQUIP, ORIGIN, PLAY, serve
from play import ROOT

OUT = ROOT / "test-results" / "gallery53"
BATCH = ".prize-batch button"


def seven_prizes():
    # 只建豆荚，清掉蜜晶后在 8、7 号位补塔，最后两波共点四次灯。
    source = """
        import {simulate} from './tools/strategies.ts';
        import {LEVELS} from './src/core/content.ts';
        const purchases = [[2], [3], [2,2], [0], [4], [2,3], [3,3], [8,3], [7,3], [1,3], [0,3]]
            .map(([site, grade = 1]) => [site, 'pod', grade]);
        const lights = [9,10].flatMap(wave => [150,330].map(offset => ({wave, offset, site: 2})));
        const {ticks, stars, record} = simulate(LEVELS[0], {name: '七枚奖章', purchases, lights, clear: 'break'});
        console.log(JSON.stringify({ticks, stars, record}));
    """
    run = json.loads(subprocess.check_output(
        ["node", "--import", "tsx", "--input-type=module", "-e", source], cwd=ROOT))
    assert run["stars"] == 3
    return run


def win(game, run):
    game.click(START)
    expect(game.find("#launch")).to_be_visible()
    game.page.evaluate("renderStart()")
    for entry in run["record"]:
        tick = entry["tick"]
        assert game.page.evaluate("n => playUntil([n, 0, 0, 0])", tick) == [tick, ""]
        game.command(entry["command"])
    assert game.page.evaluate("n => playUntil([n, 0, 0, 0])", run["ticks"]) == [run["ticks"], "result"]
    expect(game.find(".criterion.pass")).to_have_count(3)
    game.click(".prize-strip")
    expect(game.find(BATCH)).to_have_count(7)


def centers(game):
    check_controls(game.page, BATCH + ", .medal-back, #panel .close")
    return game.find(BATCH).evaluate_all("""buttons => {
        const title = document.querySelector('#panel-title').getBoundingClientRect();
        const nav = buttons[0].parentElement;
        if (nav.scrollLeft || nav.scrollWidth > nav.clientWidth + 1) throw Error('奖章横向溢出');
        return buttons.map(b => {
            const r = b.getBoundingClientRect();
            if (r.width < 44 || r.height < 44 || r.top < title.bottom) throw Error(b.dataset.medal);
            return [r.x + r.width / 2, r.y + r.height / 2];
        });
    }""")


def review(game, width, height):
    page = game.page
    page.set_viewport_size(dict(width=width, height=height))
    buttons = game.find(BATCH)
    points = centers(game)
    names = buttons.evaluate_all("buttons => buttons.map(b => b.getAttribute('aria-label').split('·').pop().trim())")
    # 按打开时的屏幕坐标连续点，不让定位器自动滚动到下一枚。
    press = page.touchscreen.tap if game.touch else page.mouse.click
    for index in [*range(len(points)), 5, 0]:
        press(*points[index])
        expect(buttons.nth(index)).to_have_attribute("aria-pressed", "true")
        expect(game.find(".medal-detail h3")).to_have_text(names[index])
        assert centers(game) == points, (width, height, names[index])
        assert game.find(".medal-portrait").evaluate("""portrait =>
            portrait.getBoundingClientRect().bottom <= document.querySelector('.medal-inscription').getBoundingClientRect().top
            || portrait.getBoundingClientRect().right <= document.querySelector('.medal-inscription').getBoundingClientRect().left
        """), "特写盖住奖章说明"
        if index in (2, 6):
            page.screenshot(path=OUT / f"{width}x{height}-{index}.png", animations="disabled")
    game.reachable("#medal-stage")
    game.reachable(PLAY)
    game.reachable(EQUIP)
    wearing = game.find(EQUIP).get_attribute("aria-pressed") == "true"
    game.click(EQUIP)
    expect(game.find(EQUIP)).to_have_attribute("aria-pressed", str(not wearing).lower())
    assert centers(game) == points, "佩戴后奖章移位"
    page.screenshot(path=OUT / f"{width}x{height}-wear.png", animations="disabled")
    press(*points[-1])
    expect(game.find(".medal-detail h3")).to_have_text(names[-1])
    if not game.touch:
        page.keyboard.press("Shift+Tab")
        page.keyboard.press("Enter")
        expect(buttons.nth(5)).to_be_focused()
        expect(game.find(".medal-detail h3")).to_have_text(names[5])
    print(f"{width}×{height} 七枚原坐标连续点击、佩戴与换章通过，首枚中心 {points[0]}")


def verify(browser, run, touch):
    sizes = [(390, 844), (320, 568), (568, 320), (360, 780), (844, 390)] if touch else [(1280, 720)]
    with browser.new_context(viewport=dict(zip(("width", "height"), sizes[0])),
                             has_touch=touch, is_mobile=touch, service_workers="block") as context:
        context.route("**/*", serve)
        page = context.new_page()
        page.set_default_timeout(7500)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script(FRAMES)
        page.goto(ORIGIN + "/", wait_until="networkidle")
        game = Collector(page, touch)
        win(game, run)
        for width, height in sizes:
            review(game, width, height)
        game.click("#panel .close")
        expect(game.find("#panel-title")).to_have_text("守护成功")
        assert not errors, errors


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True, parents=True)
    run = seven_prizes()
    with sync_playwright() as driver, driver.chromium.launch(headless=True) as chromium:
        print(f"Chromium {chromium.version}，晴风草甸 {run['ticks']} 步，鼠标与模拟触屏各一局")
        for touch in (False, True):
            verify(chromium, run, touch)
