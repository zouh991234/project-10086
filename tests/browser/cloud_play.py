"""先构建 Web 与账号服务。用回环内存库验证首关炫彩的实玩、复算与跨设备佩戴。"""

import os
import secrets
import sys

from accounts import AccountGame, local_site, prepare, stage
from campaign import FRAMES, Campaign
from medals import EQUIP, GALLERY, NAMES, WEARING, proofs
from playwright.sync_api import Browser, expect, sync_playwright

SLOT = '.medal-slot[data-medal="prism-meadow"]'
CLOSE = "#panel .close"
LOGOUT = "#panel [data-act=logout]"


def earn(game: AccountGame, url: str, plan: dict) -> None:
    battle = Campaign(game.page, touch=False)
    battle.click(".home [data-act=start]")
    expect(battle.find("#location")).to_have_text("晴风草甸")
    expect(battle.find("#launch")).to_have_text("开始战斗")
    battle.page.evaluate("renderStart()")
    battle.check_sites()
    for entry in plan["record"]:
        tick = entry["tick"]
        assert battle.page.evaluate("n => playUntil([n, 0, 0, 0])", tick) == [tick, ""]
        battle.command(entry["command"])
        if tick == 0 and entry["command"]["op"] == "launch":
            # 首怪在入口，爆栗炮尚未覆盖它。玩家先点名，上传只应包含能实际集火的时刻。
            assert battle.page.evaluate("playUntil([22,0,0,0])") == [22, ""]
            battle.page.keyboard.press("q")
            expect(battle.find("#target-card")).to_have_attribute("data-aim", "waiting")
            assert battle.page.evaluate("playUntil([70,0,0,0])") == [70, ""]
            expect(battle.find("#target-card")).to_have_attribute("data-aim", "active")
    # 仅观察完成后的自动写入。不能预置奖章、手工提交证明或代替游戏写入进度。
    with battle.page.expect_response(
        lambda r: r.request.method == "PUT" and r.url == url + "api/v1/save",
        timeout=15000,
    ) as upload:
        assert battle.page.evaluate("n => playUntil([n, 0, 0, 0])", plan["tick"]) == [plan["tick"], "result"]
    assert upload.value.status == 200
    expect(battle.find("#panel-title")).to_have_text("守护成功")
    expect(battle.find(".criterion.pass")).to_have_count(3)
    expect(battle.find(".prize-strip")).to_have_attribute("data-medal", plan["id"])
    battle.click("[data-act=prizes]")
    expect(battle.find(".medal-detail h3")).to_have_text(NAMES["meadow"])
    game.submit("save", control=EQUIP, method="PUT")
    expect(game.find(EQUIP)).to_have_attribute("aria-pressed", "true")
    game.click(CLOSE)
    game.click(".outcome [data-act=home]")
    expect(game.find(WEARING)).to_be_visible()


def empty_guest(game: AccountGame) -> None:
    game.guest()
    game.status("游客", 0, 0)
    game.click(CLOSE)
    expect(game.find(WEARING)).to_have_count(0)
    expect(game.find(".home .camp-stars")).to_have_count(0)
    game.click(GALLERY)
    game.click("[data-filter=prism]")
    expect(game.find(SLOT)).to_have_attribute("data-earned", "false")
    expect(game.find(SLOT)).to_have_attribute("data-equipped", "false")
    game.click(CLOSE)


def run(browser: Browser, plan: dict) -> None:
    name, password = "qa_" + secrets.token_hex(6), secrets.token_urlsafe(24)
    errors = []
    with local_site() as url, browser.new_context(
        viewport={"width": 1366, "height": 768}, service_workers="block",
    ) as pc:
        pc.route("**/*", lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
        pc.on("weberror", lambda _: errors.append(True))
        page = pc.new_page()
        page.add_init_script(FRAMES)
        page.set_default_timeout(10000)
        desktop = AccountGame(page, touch=False)
        with stage("空档注册并从第一关开始"):
            page.goto(url, wait_until="networkidle")
            desktop.account()
            desktop.register(name, password)
            desktop.click(CLOSE)
        with stage("晴风草甸实玩三星、自动上传与佩戴一萤守草甸"):
            earn(desktop, url, plan)
            desktop.account()
            count = desktop.status(name, 3)
            desktop.submit("logout", control=LOGOUT)
            empty_guest(desktop)

        # 新设备在第一台已退出后才创建。不能借用原页会话、本机奖章或战斗输入。
        with browser.new_context(
            viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True,
            device_scale_factor=2, service_workers="block",
        ) as mobile:
            mobile.on("weberror", lambda _: errors.append(True))
            with stage("新设备首次登录取得相同星级、已验证炫彩及名片"):
                phone = prepare(mobile, url, touch=True)
                phone.account()
                empty_guest(phone)
                phone.account()
                phone.login(name, password)
                phone.status(name, 3, count)
                expect(phone.find(".pinned-name")).to_have_text(NAMES["meadow"])
                phone.click(CLOSE)
                expect(phone.find(WEARING)).to_be_visible()
                phone.click(GALLERY)
                phone.click("[data-filter=prism]")
                expect(phone.find(SLOT)).to_have_attribute("data-equipped", "true")
                phone.click(SLOT)
                expect(phone.find(".medal-detail h3")).to_have_text(NAMES["meadow"])
                expect(phone.find(".medal-verified")).to_have_text("服务器验证通过")
                expect(phone.find(EQUIP)).to_have_attribute("aria-pressed", "true")
                phone.click(CLOSE)
            with stage("第一章只开放前两关，退出后两端游客档仍为空"):
                phone.click(".home [data-act=levels]")
                expect(phone.find("[data-act=stage]:enabled")).to_have_count(2)
                expect(phone.find('[data-act=stage][data-index="0"] .earned')).to_have_count(3)
                expect(phone.find('[data-act=stage][data-index="1"]')).to_be_enabled()
                phone.click(CLOSE)
                phone.account()
                phone.submit("logout", control=LOGOUT)
                empty_guest(phone)
                assert not errors


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    if os.environ.get("DEBUG") or os.environ.get("PWDEBUG"):
        raise SystemExit("请在关闭调试日志后运行本地云端复算验收")
    meadow = next(run for run in proofs() if run["levelId"] == "meadow")
    with sync_playwright() as driver, driver.chromium.launch(headless=True) as chromium:
        print(f"Chromium {chromium.version} 回环内存库，{meadow['tick']} 步，{len(meadow['record'])} 条实操指令")
        run(chromium, meadow)
