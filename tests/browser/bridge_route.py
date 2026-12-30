"""先运行 npm run campaign，再检查第二关战报的普通入口与「三哨守双桥」挑战。"""

import argparse
import json
from pathlib import Path
from unittest.mock import patch

import medals
from campaign import FRAMES, Campaign, check_lineup_text
from play import DIST, ROOT
from playwright.sync_api import Browser, expect, sync_playwright

OUT = ROOT / "test-results" / "bridge-route"
INVITE = '.bridge-route .bridge-invite[data-medal="bridge-watch"]'
NEXT = ".bridge-route [data-act=next]"
NAME = "三哨守双桥"
LIMIT = "挑战最多建 3 座塔"

# 第三关相对步数。塔位按指令从 0 起算，只在波间操作。
STEPS: list[tuple[int, dict]] = [
    (0, {"op": "build", "site": 2, "kind": "nut"}),
    (0, {"op": "build", "site": 4, "kind": "pod"}),
    (0, {"op": "launch"}),
    (385, {"op": "focus", "target": {"type": "crystal", "site": 6}}),
    (925, {"op": "build", "site": 1, "kind": "quill"}),
    (955, {"op": "focus", "target": {"type": "crystal", "site": 7}}),
    (1530, {"op": "upgrade", "site": 2}),
    (1560, {"op": "focus", "target": {"type": "crystal", "site": 8}}),
    (2132, {"op": "upgrade", "site": 2}),
    (2162, {"op": "upgrade", "site": 4}),
    (2192, {"op": "focus", "target": {"type": "crystal", "site": 9}}),
    (2702, {"op": "upgrade", "site": 4}),
    (3311, {"op": "upgrade", "site": 1}),
    (4007, {"op": "upgrade", "site": 1}),
]


def guest() -> dict:
    mill = json.loads((ROOT / "test-results/campaign.json").read_text(encoding="utf-8-sig"))["runs"][1]
    plan = mill["attempts"][0]
    assert (mill["id"], plan["seed"], plan["stars"]) == ("mill", 10086, 3)
    state = medals.initial_state()
    local = state["origins"][0]["localStorage"]
    profile = json.loads(local[0]["value"])
    profile.update(stars={"meadow": 3}, taught=True)
    local[0]["value"] = json.dumps(profile)
    # 战役主案按纯塔模拟，守灯人留空。只差最后一步，判奖和解锁由浏览器完成。
    run = dict(version=5, guardian=None, levelId="mill", seed=plan["seed"], speed=1,
               tick=plan["ticks"] - 1, record=plan["record"])
    local.append({"name": "project10086.run", "value": json.dumps(run)})
    return state


def shot(game: Campaign, name: str) -> None:
    device = "touch" if game.touch else "mouse"
    game.page.screenshot(path=OUT / f"{device}-{name}.png", animations="disabled", scale="css")


def enter(game: Campaign, challenge: bool) -> None:
    page, find = game.page, game.find
    page.goto(medals.ORIGIN, wait_until="networkidle")
    expect(find(".home [data-act=start]")).to_contain_text("继续第 8 波")
    game.click(".home [data-act=start]")
    expect(find("#location")).to_have_text("风车麦丘")
    page.evaluate("renderStart()")
    result = page.evaluate("playUntil([1, 0, 0, 0])")
    assert result == [1, "result"], result
    expect(find(".outcome .earned")).to_have_count(3)
    stars = page.evaluate("JSON.parse(localStorage.getItem('project10086.profile')).stars")
    assert stars == {"meadow": 3, "mill": 3}, stars
    expect(find(INVITE)).to_be_visible()
    expect(find(NEXT)).to_have_attribute("aria-label", "下一关，莓溪双桥，换下霜铃花，换上爆栗炮")
    if challenge and game.touch:
        original = page.viewport_size
        for width, height in (
            (320, 320), (320, 439), (320, 440), (320, 561), (320, 568),
            (375, 667), (435, 810), (436, 810), (480, 320), (568, 320),
        ):
            page.set_viewport_size({"width": width, "height": height})
            shot(game, f"invite-{width}x{height}")
            check_lineup_text(find(NEXT + " small"), "爆栗炮替下霜铃花")
            overflow = find(".result-body").evaluate("el => el.scrollHeight - el.clientHeight")
            assert overflow <= 1, (width, height, "战报需滚动", overflow)
            for action in (NEXT, INVITE):
                assert find(action).evaluate("""el => {
                  const r = el.getBoundingClientRect()
                  return r.height >= 48 && el.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2))
                }"""), (width, height, action)
        page.set_viewport_size(original)
    check_lineup_text(find(NEXT + " small"), "爆栗炮替下霜铃花")
    if challenge:
        shot(game, "invite")
    game.click(INVITE)
    expect(find(".medal-detail h3")).to_have_text(NAME)
    expect(find(".medal-detail")).to_have_attribute("data-earned", "false")
    expect(find(medals.PLAY)).to_have_attribute("data-level", "brook")
    expect(find(medals.PLAY)).to_have_attribute("data-track", "bridge-watch")
    if challenge:
        game.click(medals.PLAY)
    else:
        page.keyboard.press("Escape")
        expect(find(".outcome h3")).to_have_text("风车麦丘")
        expect(find(INVITE)).to_be_visible()
        # 连续关闭同一个原生弹层时，浏览器可能在 cancel 时不允许拦截。
        for _ in range(3):
            game.click(INVITE)
            expect(find(".medal-detail h3")).to_have_text(NAME)
            page.keyboard.press("Escape")
            expect(find(INVITE)).to_be_visible()
        game.click(NEXT)
    expect(find("#location")).to_have_text("莓溪双桥")
    expect(find("#launch")).to_have_text("开始战斗")
    page.evaluate("renderStart()")
    if not challenge:
        expect(find("#medal-watch")).to_be_hidden()
        game.click("[data-act=pause]")
        expect(find("#watch-choice")).to_have_value("")


def preview_and_build(game: Campaign) -> None:
    page, find = game.page, game.find
    game.site(2)
    card = "#build-picker [data-kind=nut]"
    tip = find("#tip")
    expect(tip).to_contain_text("长按塔牌")
    cdp = page.context.new_cdp_session(page) if game.touch else None
    if cdp:
        x, y = game.spark.center(card)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        page.wait_for_timeout(400)  # 手势使用真实时钟，松手须超过 340 毫秒。
    else:
        find(card).hover()
    expect(tip).to_be_in_viewport(ratio=1)
    expect(tip).to_contain_text("能打 2 颗蜜晶")
    shot(game, "preview")
    if cdp:
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        cdp.detach()
    else:
        page.mouse.move(1, 1)
    expect(tip).to_contain_text("长按塔牌")
    expect(find("#cash")).to_have_text("225")
    expect(find('[data-site="2"]')).to_have_attribute("aria-label", "3 号空塔位")
    game.click(card)
    expect(find('[data-site="2"]')).to_have_attribute("aria-label", "3 号爆栗炮 1 级")


def check_limit(game: Campaign) -> None:
    find = game.find
    expect(find("#medal-watch")).to_contain_text("塔 3/3 · 点灯 0 次")
    game.site(0)
    expect(find("#tip")).to_contain_text(LIMIT)
    cards = find("#build-picker [data-kind]")
    expect(cards).to_have_count(3)
    # 刚买完第三塔只剩 46 金。等三种塔都买得起时，再验证限额和点击结果。
    cash = int(find("#cash").inner_text())
    for card in cards.all():
        assert cash >= int(card.locator(".price").inner_text())
        expect(card).to_be_disabled()
        expect(card).to_have_attribute("title", LIMIT)
        assert card.evaluate("b => getComputedStyle(b).filter.includes('grayscale(')")
    game.try_unaffordable("[data-kind=pod]", 90)
    expect(find('[data-site="0"]')).to_have_attribute("aria-label", "1 号空塔位")
    shot(game, "limit")
    game.site(0)
    expect(find("#build-picker")).to_be_hidden()


def defend(game: Campaign) -> None:
    page, find = game.page, game.find
    watch = find("#medal-watch")
    expect(watch).to_be_visible()
    expect(watch).to_have_attribute("data-state", "tracking")
    expect(watch).to_contain_text(NAME)
    expect(watch).to_contain_text("塔 0/3")

    def advance(tick: int, state: str = "") -> None:
        # 同一页面的受控时钟已走过第二关末尾一步，第三关从自己的第 0 步开始。
        frame = tick + 1
        actual = page.evaluate("n => playUntil([n, 0, 0, 0])", frame)
        assert actual == [frame, state], (tick, actual)

    preview_and_build(game)
    for tick, command in STEPS[1:]:
        advance(tick)
        if tick == 1530:
            check_limit(game)
        game.command(command)
    run = page.evaluate("JSON.parse(localStorage.getItem('project10086.run'))")
    assert run["levelId"] == "brook" and run["seed"] == 10086
    assert run["version"] == 5 and run["guardian"] == "guo"
    assert run["record"] == [{"tick": tick, "command": cmd} for tick, cmd in STEPS], run["record"]
    advance(4718)
    advance(4719, "result")
    expect(find(".outcome .earned")).to_have_count(3)
    expect(find(".criterion.pass")).to_have_count(3)
    expect(find(".results")).to_contain_text("10/10")
    expect(find(".results")).to_contain_text("4/4")
    expect(find(".results")).to_contain_text("拦下 159 只")
    expect(find(".medal-recap")).to_have_attribute("data-state", "achieved")
    expect(find(".medal-recap")).to_contain_text(NAME)
    expect(find(".prize-strip")).to_contain_text(NAME)
    shot(game, "won")
    game.click("[data-act=prizes]")
    expect(find(".medal-detail h3")).to_have_text(NAME)
    expect(find(".medal-detail")).to_have_attribute("data-earned", "true")
    album = page.evaluate("JSON.parse(localStorage.getItem('project10086.medals'))")
    assert album["medals"]["bridge-watch"]["value"] == 1


def verify(browser: Browser, width: int, height: int, touch: bool) -> None:
    for challenge in (False, True):
        with browser.new_context(
            viewport={"width": width, "height": height}, device_scale_factor=2 if touch else 1,
            is_mobile=touch, has_touch=touch, storage_state=guest(), service_workers="block", reduced_motion="reduce",
        ) as context:
            context.route("**/*", medals.serve)
            context.add_init_script(FRAMES)
            errors: list[str] = []
            context.on("weberror", lambda event: errors.append(str(event.error)))
            page = context.new_page()
            page.set_default_timeout(6000)
            game = Campaign(page, touch)
            enter(game, challenge)
            if challenge:
                defend(game)
            assert not errors, errors
    print(f"{width}x{height} {'模拟触控' if touch else '鼠标'}，Esc 后普通进关无追踪，挑战预览、限塔、升级、4719 步三星获章通过")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    dist = parser.parse_args().dist.resolve()
    if not (dist / "index.html").is_file():
        raise FileNotFoundError(dist / "index.html")
    OUT.mkdir(parents=True, exist_ok=True)
    with patch.object(medals, "DIST", dist), sync_playwright() as pw:
        with pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
            print(f"Chromium {browser.version}，{dist.name}，本地合成游客，第二关末尾断点，受控战斗帧")
            verify(browser, 1366, 768, False)
            verify(browser, 390, 844, True)
