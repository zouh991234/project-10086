"""构建后运行 python -B tests/browser/prize_navigation.py，核对草甸七枚奖章和遗迹战报再战。"""

import json
import os
import subprocess
from contextlib import contextmanager

from playwright.sync_api import expect, sync_playwright

from campaign import FRAMES
from first_run import START, check_controls
from medals import Collector, EQUIP, ORIGIN, PLAY, initial_state, serve
from play import ROOT

OUT = ROOT / "test-results" / "gallery53"
BATCH = ".prize-batch button"


def tower_run(source):
    run = json.loads(subprocess.check_output(
        ["node", "--import", "tsx", "--input-type=module", "-e", source], cwd=ROOT,
        env={**os.environ, "TSX_DISABLE_CACHE": "1"},
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    ))
    assert run["stars"] == 3
    return run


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
    return tower_run(source)


def ruins_guest(*, classic: bool = False) -> dict:
    # 两代分别沿用当时遗迹 A 案的塔位、升级顺序和点灯时机，只建电萤枝。浏览器完成末步判奖。
    source = """
        import {CLASSIC_LEVELS} from './src/core/content.ts';
        const level = CLASSIC_LEVELS.find(l => l.id === 'ruins');
        const order = [[2],[3],[1],[4],[2,3],[3,3],[1,3],[4,3],[5,3],[11,3]];
        const lights = [[5,120,2],[6,150,3],[8,180,2],[9,300,4]].map(([wave,offset,site]) => ({wave,offset,site}));
    """ if classic else """
        import {campaign} from './tools/campaign-plans.ts';
        import {LEVELS} from './src/core/content.ts';
        const level = LEVELS.find(l => l.id === 'ruins');
        const {purchases: sequence, lights} = campaign.ruins[0];
        const order = sequence.map(([site, , grade]) => [site, grade]);
    """
    run = tower_run(source + """
        import {simulate} from './tools/strategies.ts';
        const purchases = order.map(([site, grade]) => [site, 'volt', grade]);
        const {seed, ticks, stars, record} = simulate(level, {name:'一枝成林', clear:'break', purchases, lights});
        console.log(JSON.stringify({seed, ticks, stars, record}));
    """)
    state = initial_state()
    local = state["origins"][0]["localStorage"]
    profile = json.loads(local[0]["value"])
    del profile["stars"]["ruins"]  # 只预置前八关各一星，不预置奖章。
    local[0]["value"] = json.dumps(profile)
    generation = dict(version=1) if classic else dict(version=5, guardian=None)
    checkpoint = dict(**generation, levelId="ruins", seed=run["seed"], speed=1,
                      tick=run["ticks"] - 1, record=run["record"])
    local.append({"name": "project10086.run", "value": json.dumps(checkpoint)})
    return state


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


@contextmanager
def visitor(browser, touch, state=None):
    size = (390, 844) if touch else (1280, 720)
    with browser.new_context(storage_state=state, viewport=dict(zip(("width", "height"), size)),
                             has_touch=touch, is_mobile=touch, service_workers="block") as context:
        context.route("**/*", serve)
        page = context.new_page()
        page.set_default_timeout(7500)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script(FRAMES)
        page.goto(ORIGIN + "/", wait_until="networkidle")
        yield Collector(page, touch)
        assert not errors, errors


def verify(browser, run, touch):
    sizes = [(390, 844), (320, 568), (568, 320), (360, 780), (844, 390)] if touch else [(1280, 720)]
    with visitor(browser, touch) as game:
        win(game, run)
        for width, height in sizes:
            review(game, width, height)
        game.click("#panel .close")
        expect(game.find("#panel-title")).to_have_text("守护成功")


def check_replay(game, level, order):
    expect(game.find("#medal-stage")).to_have_value(level)
    expect(game.find(".medal-portrait > img")).to_have_attribute("src", f"./art/thumbs/{level}.webp")
    expect(game.find(PLAY)).to_have_attribute("data-track", "one-variety")
    expect(game.find(PLAY)).to_have_attribute("data-level", level)
    expect(game.find(PLAY)).to_contain_text(f"再战第 {order} 关")


def verify_replay(browser, state, touch):
    with visitor(browser, touch, state) as game:
        page = game.page
        expect(game.find(START)).to_contain_text("继续第 9 波")
        game.click(START)
        expect(game.find("#location")).to_have_text("星晷遗迹")
        page.evaluate("renderStart()")
        assert page.evaluate("playUntil([1, 0, 0, 0])") == [1, "result"]
        expect(game.find(".outcome h3")).to_have_text("星晷遗迹")
        expect(game.find(".criterion.pass")).to_have_count(3)
        expect(game.find(".prize-strip")).to_have_attribute("data-medal", "one-variety")
        game.click(".prize-strip")
        expect(game.find(".medal-detail h3")).to_have_text("一枝成林")
        check_replay(game, "ruins", 9)

        game.find("#medal-stage").select_option("mill")
        check_replay(game, "mill", 2)
        for pressed in ("true", "false"):
            game.click(EQUIP)
            expect(game.find(EQUIP)).to_have_attribute("aria-pressed", pressed)
            check_replay(game, "mill", 2)

        # 换章后重新取本局关次。同一枚奖章只因佩戴重绘时，应沿用刚才手选的关次。
        if not touch:
            game.click(BATCH + '[data-medal="honey-harvest"]')
            expect(game.find(".medal-detail h3")).to_have_text("蜜晶满筐")
            expect(game.find("#medal-stage")).to_have_value("ruins")
            game.click(BATCH + '[data-medal="one-variety"]')
            check_replay(game, "ruins", 9)
        destination = "风车麦丘" if touch else "星晷遗迹"
        game.click(PLAY)
        expect(game.find("#location")).to_have_text(destination)
        expect(game.find("#launch")).to_have_text("开始战斗")
        expect(game.find("#medal-watch")).to_be_visible()
        expect(game.find("#medal-watch")).to_contain_text("一枝成林")
        expect(game.find("#medal-watch")).to_have_attribute("data-state", "tracking")
        game.command({"op": "launch"})
        run = page.evaluate("JSON.parse(localStorage.getItem('project10086.run'))")
        assert run["version"] == 5 and run["guardian"] == "guo"
        assert run["levelId"] == ("mill" if touch else "ruins")
        size = page.viewport_size
    print(f"{size['width']}×{size['height']} 遗迹三星新获一枝成林，默认第 9 关，改选第 2 关后佩戴和卸下均保留，再战进入{destination}")


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True, parents=True)
    run = seven_prizes()
    guests = (ruins_guest(classic=True), ruins_guest())
    with sync_playwright() as driver, driver.chromium.launch(headless=True, args=["--mute-audio"]) as chromium:
        print(f"Chromium {chromium.version}，晴风草甸 {run['ticks']} 步，鼠标与模拟触屏各一局")
        for touch in (False, True):
            verify(chromium, run, touch)
            for guest in guests:
                verify_replay(chromium, guest, touch)
