"""首礼换人与旧局续玩。由 tests/browser/continuity.py 在本机回环站运行。"""

from unittest.mock import patch

import hero_skills
import play
from camp_race import CLAIM, FESTIVAL, HEROES
from festival import CHECK
from hero_skills import BUTTON, START, HeroGame, visitor
from nobility import CLOSE, CONFIRM
from playwright.sync_api import Browser, expect

OUT = play.ROOT / "test-results" / "leader-resume"
LEAD = "#panel [data-act=leader-play]"
NOTE = "#panel .roster .squad-note"
FRESH = "#panel [data-act=fresh]"
EQUIP_KING = "#panel [data-act=king-equip]"


def check_layout(game: HeroGame, *, panel: bool) -> None:
    # 沿用首礼页的 44 px 触点、相交和中心命中判断。另核对续局说明实际占用的每行文字。
    issues = game.page.evaluate(CHECK, panel)
    assert not issues, (game.page.viewport_size, issues)
    for selector in (NOTE, LEAD) if panel else (START + " span",):
        text = game.find(selector)
        expect(text).to_be_visible()
        fits = text.evaluate("""el => {
            const box = (el.closest('button') || el).getBoundingClientRect()
            const range = document.createRange()
            range.selectNodeContents(el)
            return [...range.getClientRects()].every(r =>
                r.left >= box.left-1 && r.right <= box.right+1 &&
                r.top >= box.top-1 && r.bottom <= box.bottom+1 &&
                r.top >= 0 && r.bottom <= innerHeight)
        }""")
        assert fits, (game.page.viewport_size, selector, text.inner_text())


def equip_king(game: HeroGame, *, cast: bool, legacy_gift: bool = False, price_label: bool = False) -> None:
    game.click(FESTIVAL)
    game.click(CLAIM)
    expect(game.find(CONFIRM)).to_have_text("免费领取" if legacy_gift else "确认入队")
    expect(game.find("#panel .gift-cost")).to_contain_text("¥0.00" if price_label else "无需付款")
    game.click(CONFIRM)
    expect(game.find(EQUIP_KING)).to_have_text("下局出战" if cast else "设为出战")
    camp = game.stored("camp")
    assert camp and camp["firstGift"] and camp["hero"] == "guo"
    game.click(EQUIP_KING)
    expect(game.find("#panel .roster")).to_have_attribute("data-hero", "king")
    expect(game.find("#panel .pick-leader[data-hero=king]")).to_have_attribute(
        "aria-label", "魔王郭，下局出战" if cast else "魔王郭，出战中",
    )
    camp = game.stored("camp")
    assert camp and camp["hero"] == "king"


def change_after_gift(game: HeroGame, label: str, *, cast: bool) -> None:
    game.page.emulate_media(reduced_motion="reduce")
    game.click(START)
    game.field("guo")
    game.command({"op": "launch"})
    # 第 0 步还没有小兽。点过头像但出招失败，不能把唐王郭锁在本局。
    game.click(BUTTON)
    expect(game.find("#announcements")).to_contain_text("等小兽出现")
    assert game.checkpoint(5, []) == 0
    game.until(120)
    game.skill("egg", True, "出招")
    if cast:
        game.click(BUTTON)
        game.skill("egg", False, "24s")
    game.until(150)
    expect(game.find("#life")).to_have_text("10")
    game.leave()
    assert game.checkpoint(5, [(120, "guo")] if cast else []) == 150
    old = game.stored("run")
    equip_king(game, cast=cast)
    expect(game.find(LEAD)).to_have_text("选关开局" if cast else "继续本局")
    if cast:
        expect(game.find(NOTE)).to_contain_text("本局唐王郭已出招，魔王郭下局出战")
        check_layout(game, panel=True)
    else:
        expect(game.find(NOTE)).not_to_contain_text("已出招")
    game.shot(f"{label}-roster")
    game.click(CLOSE)
    expect(game.find(HEROES)).to_have_attribute("data-hero", "king")
    expect(game.find(HEROES)).to_have_attribute("aria-label", "英雄与成长，下局出战魔王郭" if cast else "英雄与成长，当前出战魔王郭")
    start = game.find(START)
    for value in ("继续第 1 波", "晴风草甸", "灯火", "10"):
        expect(start).to_contain_text(value, use_inner_text=True)
    if cast:
        expect(start).to_contain_text("唐王郭", use_inner_text=True)
    else:
        expect(start).not_to_contain_text("唐王郭")
    check_layout(game, panel=False)
    game.shot(f"{label}-camp")
    assert game.stored("run") == old, "领取首礼和换人不得修改战斗断点"

    if not cast:
        if game.touch:
            game.click(HEROES)
            game.click(LEAD)
        else:
            game.click(START)
        game.field("king")
        expect(game.find("#launch")).to_be_hidden()
        game.skill("awm", True, "AWM")
        game.click(BUTTON)
        assert game.checkpoint(5, [(150, "king")]) == 150
        game.skill("awm", False, "24s")
        game.shot(f"{label}-resumed")
        return

    game.click(START)
    game.field("guo")
    expect(game.find("#launch")).to_be_hidden()
    game.skill("egg", False, "23s")
    game.click(BUTTON)
    assert game.stored("run") == old, "冷却时不能再次出招"
    game.shot(f"{label}-resumed")
    game.leave()
    assert game.checkpoint(5, [(120, "guo")]) == 150
    old = game.stored("run")
    game.click(HEROES)
    expect(game.find(NOTE)).to_contain_text("本局唐王郭已出招，魔王郭下局出战")
    expect(game.find(LEAD)).to_have_text("选关开局")
    game.click(LEAD)
    expect(game.find(play.FIRST)).to_be_visible()
    game.click(play.FIRST)
    expect(game.find("#panel-title")).to_have_text("还有一局在进行")
    expect(game.find("#panel .paper")).to_contain_text("开波并保存成功后")
    expect(game.find("#panel .paper")).to_contain_text("旧局由唐王郭守灯，新局由魔王郭出战")
    assert game.stored("run") == old
    game.click(FRESH)
    game.field("king")
    game.skill("awm", False, "AWM")
    expect(game.find("#launch")).to_be_visible()
    game.command({"op": "build", "site": 2, "kind": "pod"})
    assert game.stored("run") == old, "新局布阵不得覆盖唐王郭的断点"
    game.shot(f"{label}-fresh")
    game.command({"op": "launch"})
    assert game.checkpoint(5, []) == 0
    # 页面帧计数接着上局的第 150 步，刚开的新局从第 0 步重新计时。
    game.until(151)
    game.skill("awm", True, "AWM")
    game.click(BUTTON)
    assert game.checkpoint(5, [(1, "king")]) == 1


def leader_resume(browser: Browser, url: str) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    with patch.object(hero_skills, "OUT", OUT):
        for width, height in ((1366, 768), (844, 390), (320, 568), (568, 320)):
            for cast in (True, False) if width >= 844 else (True,):
                label = f"{width}x{height}-{'cast' if cast else 'ready'}"
                with visitor(browser, url, label, (width, height), width < 1000) as game:
                    change_after_gift(game, label, cast=cast)
                print(label, "唐王郭保留冷却，魔王郭选关开局" if cast else "出招未成功，魔王郭直接续玩并出招")
