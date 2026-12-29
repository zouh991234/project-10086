"""构建 Web 和账号服务后运行 python -B tests/browser/camp_accounts.py [--dist 普通Web目录]。"""

import argparse
import os
import secrets
import sys
import traceback
from contextlib import contextmanager
from pathlib import Path

from account_switch import CLOSE, RESUME, START
from accounts import AccountGame, local_site
from play import DIST, FRAMES
from playwright.sync_api import Browser, BrowserContext, Route, expect, sync_playwright
from startup import MIME, bundle

HEROES = ".home [data-act=heroes]"
CONFIRM = "#panel [data-act=charge-confirm]"
PROFILE = '{"version":1,"music":false,"sfx":false,"stars":{"meadow":2}}'
API = {"GET": {"session", "save"}, "POST": {"register", "login", "logout", "delete"}, "PUT": {"save"}}


@contextmanager
def client(browser: Browser, url: str, files: dict[str, bytes], *, scored=False, broken=False):
    # 每个上下文只在本次回环站放入合成游客旧档。不同页共享存储，不同上下文互相隔离。
    records = []
    if scored:
        records.append({"name": "project10086.profile", "value": PROFILE})
    if broken:
        records.append({"name": "project10086.camp", "value": "{"})
    origin = {"origin": url.removesuffix("/play/"), "localStorage": records}
    errors = []

    def serve(route: Route):
        # 只向内存服务发送已知的账号操作。冻结包的静态请求直接从内存应答。
        request = route.request
        if request.url.startswith(url):
            path = request.url[len(url):].split("?", 1)[0] or "index.html"
            if path.startswith("api/v1/") and path[7:] in API.get(request.method, set()):
                return route.continue_()
            if request.method == "GET" and path in files:
                return route.fulfill(body=files[path], content_type=MIME[Path(path).suffix])
        errors.append("非预期请求")
        route.abort()

    with browser.new_context(
        viewport={"width": 1366, "height": 768}, service_workers="block", reduced_motion="reduce",
        storage_state={"cookies": [], "origins": [origin]},
    ) as context:
        context.on("weberror", lambda _: errors.append("页面异常"))
        context.set_default_timeout(10000)
        context.route("**/*", serve)
        context.add_init_script(FRAMES)
        yield context
        assert not errors


def open_game(context: BrowserContext, url: str) -> AccountGame:
    page = context.new_page()
    page.goto(url, wait_until="networkidle")
    game = AccountGame(page, touch=False)
    expect(game.find(START)).to_be_visible()
    return game


def team(game: AccountGame, hero: str, *, personal: bool) -> list[int] | None:
    expect(game.find(HEROES)).to_have_attribute("data-hero", hero)
    # 玩家编号和存档原文只在页面内核对。返回摘要供退出、重载、合并、注销前后逐字比对。
    return game.page.evaluate("""async ([hero, personal]) => {
        const id = localStorage.getItem('project10086.current')
        if (Boolean(id) !== personal) throw Error()
        const key = id ? 'project10086.player.' + id + '.camp' : 'project10086.camp'
        const raw = localStorage.getItem(key)
        if (raw === null && hero === 'guo') return null
        const c = JSON.parse(raw)
        if (c.version !== 1 || c.hero !== hero || c.firstGift !== (hero === 'king') ||
            !Number.isSafeInteger(c.points) || (c.firstGift ? c.points <= 0 : c.points !== 0)) throw Error()
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))))
    }""", [hero, personal])


def open_gift(game: AccountGame):
    game.click(".home [data-act=festival]")
    game.click("#panel [data-act=first-gift]")
    expect(game.find(CONFIRM)).to_be_enabled()


def login(game: AccountGame, name: str, password: str):
    game.account()
    game.login(name, password)
    game.status(name, 2)
    game.click(CLOSE)


def delete_elsewhere(game: AccountGame, context: BrowserContext, url: str, name: str, password: str,
                     guest: list[int]):
    open_gift(game)
    # 在旧页处理登录标记变化之前，尝试按下原确认按钮，覆盖通知与点击相邻的时序。
    game.find(CONFIRM).evaluate("""button => {
        window.triedOldConfirmation = false
        window.addEventListener('storage', event => {
            if (event.key !== 'project10086.current' || event.newValue !== null) return
            button.click()
            window.triedOldConfirmation = true
        }, {capture: true})
    }""")
    other = open_game(context, url)
    team(other, "xu", personal=True)
    other.account()
    other.status(name, 2)
    other.click("#panel [data-act=delete]")
    other.fill("password", password)
    other.consent("confirmDelete", "delete")
    expect(game.find(CONFIRM)).to_be_visible()
    other.submit("delete")
    other.guest()
    other.click(CLOSE)
    game.page.wait_for_function("window.triedOldConfirmation", polling=100)
    for reload in (False, True):
        for tab in (game, other):
            if reload:
                tab.page.reload(wait_until="networkidle")
            expect(tab.find("#panel")).to_be_hidden()
            expect(tab.find(".player-name b")).to_have_text("游客")
            expect(tab.find("[data-act=levels] .camp-stars")).to_have_text("2/30")
            assert team(tab, "king", personal=False) == guest
            assert tab.page.evaluate("""() => !Object.keys(localStorage).some(
                key => key.startsWith('project10086.player.'))""")


def isolation(browser: Browser, url: str, files: dict[str, bytes]):
    name, password = "qa_" + secrets.token_hex(6), secrets.token_urlsafe(24)
    with client(browser, url, files, scored=True) as context:
        game = open_game(context, url)
        team(game, "guo", personal=False)
        open_gift(game)
        game.click(CONFIRM)
        game.click("#panel [data-act=king-equip]")
        game.click("#panel [data-act=close]")
        guest = team(game, "king", personal=False)
        assert guest
        game.page.reload(wait_until="networkidle")
        assert team(game, "king", personal=False) == guest
        game.account()
        game.status("游客", 2)
        game.register(name, password)
        game.click(CLOSE)
        team(game, "guo", personal=True)
        print("游客模拟首礼与出战重载保留，注册账号独立起步通过", flush=True)

        game.click(HEROES)
        game.click("#panel [data-act=leader-pick][data-hero=xu]")
        game.click("#panel [data-act=leader-equip]")
        if game.find("#panel").is_visible():
            game.click("#panel [data-act=close]")
        personal = team(game, "xu", personal=True)
        assert personal
        game.account()
        game.click("#panel [data-act=adopt]")
        game.submit("save", control="#panel [data-act=adopt-now]", method="PUT")
        game.status(name, 2)
        game.click(CLOSE)
        assert team(game, "xu", personal=True) == personal
        with client(browser, url, files) as separate:
            fresh = open_game(separate, url)
            login(fresh, name, password)
            team(fresh, "guo", personal=True)
        print("确认合并保留账号出战，独立浏览器档只同步星级和奖章通过", flush=True)

        game.page.bring_to_front()
        game.account()
        game.submit("logout", control="#panel [data-act=logout]")
        game.guest()
        game.click(CLOSE)
        assert team(game, "king", personal=False) == guest
        game.page.reload(wait_until="networkidle")
        login(game, name, password)
        assert team(game, "xu", personal=True) == personal
        game.page.reload(wait_until="networkidle")
        assert team(game, "xu", personal=True) == personal
        print("退出恢复游客，重新登录与重载恢复本人小队通过", flush=True)
        delete_elsewhere(game, context, url, name, password, guest)
        print("另一页注销后旧确认失效，两页均无账号副本且保留游客小队通过", flush=True)


def broken_camp(browser: Browser, url: str, files: dict[str, bytes]):
    with client(browser, url, files, scored=True, broken=True) as context:
        game = open_game(context, url)
        game.account()
        game.status("游客", 2)
        game.click(CLOSE)
        game.select(2)
        game.purchase(2, 90, build="pod")
        game.click("#launch")
        game.advance(4)
        game.leave()
        game.page.reload(wait_until="networkidle")
        expect(game.find(START)).to_contain_text(RESUME)
        expect(game.find("[data-act=levels] .camp-stars")).to_have_text("2/30")
        game.click(START)
        expect(game.find('[data-site="2"]')).to_have_attribute("aria-label", "3 号豆荚连射 1 级")
        assert game.page.evaluate("localStorage.getItem('project10086.camp') === '{'")
    print("损坏小队档保留原文，旧成绩、建塔开波和重载续局通过", flush=True)


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
        sys.stderr.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST, help="指定普通 Web 构建目录，默认 dist")
    args = parser.parse_args()
    if not __debug__ or os.environ.get("DEBUG") or os.environ.get("PWDEBUG"):
        raise SystemExit("请开启 Python 断言并关闭调试日志")
    try:
        assets, info = bundle(args.dist.resolve())
        html = assets["index.html"]
        assert html.count(b"</head>") == 1 and b"<base" not in html.lower()
        assets["index.html"] = html.replace(b"</head>", b'<meta name="game-api" content="./api/v1/" /></head>')
        with local_site() as base, sync_playwright() as driver, driver.chromium.launch(
            headless=True, args=["--disable-background-networking"],
        ) as chromium:
            print(f"Chromium {chromium.version}，回环内存库，Web {info['sha256'][:16]}", flush=True)
            isolation(chromium, base, assets)
            broken_camp(chromium, base, assets)
    except Exception as error:
        # 浏览器报错可能附带表单字段。只报告本脚本的位置和异常类型。
        frames = [f for f in traceback.extract_tb(error.__traceback__) if f.filename == __file__]
        line = frames[-1].lineno if frames else "?"
        raise SystemExit(f"小队账号验收失败，camp_accounts.py 第 {line} 行，{type(error).__name__}") from None
