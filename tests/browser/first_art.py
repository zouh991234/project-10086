"""升级图迟到时的首塔、开战和续局。python -B tests/browser/first_art.py [--dist dist] [--engine chromium]"""

import argparse
import sys
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import Browser, Page, Route, expect, sync_playwright

import play
from key_repeat import checkpoint
from medals import initial_state
from shortcuts import START, THIRD

UPGRADE = "[data-act=upgrade]"
LAUNCH = "#launch"
BUSY = ".hud [aria-busy=true]"
NOTICE = "#announcements.bad"


def hold_ranks(page: Page, url: str) -> tuple[list[Route], list[str]]:
    ranks: list[Route] = []
    errors: list[str] = []

    def intercept(route: Route) -> None:
        request = route.request
        if request.method != "GET" or not request.url.startswith(url):
            errors.append("出现非本机构建请求")
            route.abort()
        elif request.url.partition("?")[0] == url + "art/ranks.webp":
            ranks.append(route)
        else:
            route.continue_()

    page.context.route("**/*", intercept)
    page.on("pageerror", lambda error: errors.append(str(error)))
    return ranks, errors


def sanctum_preload(browser: Browser, url: str) -> None:
    # 前九关各一星，没有续局。营地推荐的第十关同时用到夜间木台、新塔和新敌人。
    state = initial_state()
    state["origins"][0]["origin"] = url.rstrip("/")
    with browser.new_context(storage_state=state, service_workers="block", reduced_motion="reduce") as context:
        context.set_default_timeout(7500)
        page = context.new_page()
        game = play.Meadow(page, False)
        ranks, errors = hold_ranks(page, url)
        completed: list[str] = []
        page.on("requestfinished", lambda request: completed.append(request.url.removeprefix(url)))
        with page.expect_request(url + "art/ranks.webp"):
            page.goto(url, wait_until="domcontentloaded")
        required = {"art/sanctum.webp", "art/relays.webp", "art/actors.webp", "art/visitors.webp"}
        missing = required.difference(completed)
        expect(game.find(START)).to_have_attribute("data-route", "第一章 · 第 10 关")
        game.click(START)
        expect(game.find("#location")).to_have_text("星灯古树")
        game.site(2)
        game.click("[data-kind=prism]")
        expect(game.find(THIRD)).to_have_attribute("aria-label", "3 号逐光盏 1 级")
        expect(game.find("#cash")).to_have_text("215")
        ranks[0].continue_()
        page.wait_for_load_state("networkidle")
        assert not errors, errors
        assert not missing, f"营地预读升级图时，布阵还缺 {sorted(missing)}"
        assert "art/branches.webp" not in completed, "古树新塔池无需提前加载棘羽、电萤和蜜蜡"
        assert len(ranks) == 1, "进入布阵应复用营地的升级图请求"
        assert all(completed.count(name) == 1 for name in required), "进入布阵不应重取已到的图"
        print("通过 第十关营地先取齐布阵图，升级图挂起时仍能建造逐光盏")


class Opening(play.Meadow):
    def __init__(self, page: Page, url: str) -> None:
        super().__init__(page, False)
        self.ranks, self.errors = hold_ranks(page, url)
        # 只控制模拟帧。请求、操作等待上限和浏览器输入都走真实时钟。
        page.add_init_script(play.FRAMES)
        page.goto(url, wait_until="domcontentloaded")
        self.click(START)
        self.ready()
        self.site(2)
        expect(self.find("#tip")).to_contain_text("选一种塔")
        self.click("[data-kind=pod]")
        self.site(2)
        self.before_action()

    def before_action(self) -> None:
        expect(self.find(THIRD)).to_have_attribute("aria-label", "3 号豆荚连射 1 级")
        expect(self.find("#cash")).to_have_text("90")
        expect(self.find(LAUNCH)).to_have_text("开始战斗")
        expect(self.find(LAUNCH)).to_be_visible()
        assert self.page.evaluate("localStorage.getItem('project10086.run') === null"), "布阵时已开战"

    def blur(self) -> None:
        assert self.page.evaluate("""() => {
          window.dispatchEvent(new Event('blur'))
          return !document.hidden
        }"""), "此处只模拟窗口失焦，页面仍应可见"

    def refocus(self) -> None:
        self.page.evaluate("window.dispatchEvent(new Event('focus'))")

    def wait_for_art(self, button: str, keyboard: bool) -> None:
        assert len(self.ranks) == 1, "进入布阵应只有一次未完成的升级图请求"
        keys = self.page.keyboard
        key = "u" if button == UPGRADE else "Enter"
        if keyboard:
            keys.press("u" if button == UPGRADE else "Shift+Enter")
        else:
            self.click(button)
        expect(self.find(button)).to_have_attribute("aria-busy", "true")
        # 同一键的第二个 down 会带 repeat，再单击按钮也只能执行一次。
        if button == LAUNCH:
            keys.down("Shift")
        keys.down(key)
        keys.down(key)
        keys.up(key)
        if button == LAUNCH:
            keys.up("Shift")
        self.click(button)
        expect(self.find(button)).to_have_attribute("aria-busy", "true")
        self.before_action()
        assert len(self.ranks) == 1, "重复操作不应重复请求"

    def deliver(self, count: int = 1, *, failed: bool = False) -> None:
        assert len(self.ranks) == count, f"预期 {count} 次升级图请求，实际 {len(self.ranks)}"
        if failed:
            self.ranks[-1].fulfill(status=503, headers={"Cache-Control": "no-store"}, body="")
        else:
            self.ranks[-1].continue_()
        self.page.wait_for_load_state("networkidle")
        self.advance(1)
        expect(self.find(BUSY)).to_have_count(0)
        assert not self.errors, self.errors

    def launched_once(self, upgraded: bool) -> None:
        if upgraded:
            expect(self.find("#cash")).to_have_text("10")
            expect(self.find(THIRD)).to_have_attribute("aria-label", "3 号豆荚连射 2 级")
            self.click(LAUNCH)
        expect(self.find(LAUNCH)).to_be_hidden()
        expect(self.find("#cash")).to_have_text("10" if upgraded else "90")
        expect(self.find(NOTICE)).to_be_hidden()
        actions = [entry["command"]["op"] for entry in checkpoint(self)["record"]]
        assert actions == (["build", "upgrade", "launch"] if upgraded else ["build", "launch"]), actions


def cancel(game: Opening, reason: str) -> None:
    if reason == "改选":
        game.site(1)
        expect(game.find("#build-picker")).to_be_visible()
    elif reason == "暂停":
        game.click("[data-act=pause]")
        expect(game.find("#panel")).to_be_visible()
        game.page.keyboard.press("Escape")
        expect(game.find("#panel")).to_be_hidden()
    elif reason == "卖出":
        game.click("[data-act=sell]")
        game.click("[data-act=sell-now]")
    elif reason == "失焦":
        game.blur()
    else:
        game.leave()
        expect(game.find(START)).to_have_text("开始守护")
    expect(game.find(BUSY)).to_have_count(0)
    game.deliver()
    if reason == "回营":
        expect(game.find(START)).to_have_text("开始守护")
        game.click(START)
    if reason in ("卖出", "回营"):
        game.ready()
    else:
        game.before_action()
        if reason == "失焦":
            game.refocus()
            game.before_action()
            game.click(LAUNCH)
            game.launched_once(False)


def retry(game: Opening, button: str, reason: str) -> None:
    if reason == "失败":
        game.deliver(failed=True)
    expect(game.find(NOTICE)).to_be_visible(timeout=5500)
    expect(game.find(NOTICE)).to_contain_text("点原按钮重试")
    expect(game.find(BUSY)).to_have_count(0)
    game.before_action()
    if reason in ("超时", "挂起"):
        duration = game.page.evaluate("window.busyDuration")
        assert duration is not None and 3900 <= duration <= 5500, f"等待时长异常 {duration} ms"
        print(f"按钮等待 {duration:.0f} ms")
    if reason == "超时":
        game.deliver()
        game.before_action()
        game.click(button)
        assert len(game.ranks) == 1, "重试前已到达的升级图应直接复用"
    else:
        # 挂起时始终不放行第一张图，只有玩家再次点击才能触发新的网络请求。
        suffix = "?retry=1" if reason == "挂起" else ""
        with game.page.expect_request("**/art/ranks.webp" + suffix):
            game.click(button)
        expect(game.find(button)).to_have_attribute("aria-busy", "true")
        game.before_action()
        if reason == "挂起":
            assert len(game.ranks) == 2
            game.ranks[1].continue_()
            expect(game.find(BUSY)).to_have_count(0)
        else:
            game.deliver(2)
    game.launched_once(button == UPGRADE)
    if reason == "挂起":
        game.ranks[0].abort()


def wait_for_restore(game: Opening) -> None:
    game.advance(4)
    game.leave()
    game.page.reload(wait_until="domcontentloaded")
    expect(game.find(START)).to_contain_text("继续第 1 波")
    game.click(START)
    # 等其他静态图均已返回，确认拦住的是升级图，不是更早的请求。
    # WebKit 复用预载图时可能上报零字节。先确认真实请求已结束，再对这类图逐个解码。
    game.page.wait_for_function("""async () => {
      const urls = ['actors', 'tokens', 'thumbs/guardians', 'meadow']
        .map(name => new URL('art/' + name + '.webp', document.baseURI).href)
      const loaded = urls.map(url => performance.getEntriesByName(url).find(entry => entry.responseEnd))
      if (!loaded.every(Boolean)) return false
      for (const entry of loaded) {
        if (entry.decodedBodySize > 0) continue
        const image = new Image()
        image.src = entry.name
        await image.decode()
        if (!image.naturalWidth) return false
      }
      return true
    }""", polling=25)
    expect(game.find("#ui .loading[role=status]")).to_be_visible()
    expect(game.find("#field")).to_be_hidden()


def restore_retry(game: Opening) -> None:
    wait_for_restore(game)
    previous = checkpoint(game)
    assert len(game.ranks) == 3
    expect(game.find("[data-act=retry-art]")).to_be_visible(timeout=11000)
    assert checkpoint(game) == previous and len(game.ranks) == 3
    issued = []
    game.page.on("request", lambda request: issued.append(request.url.split("/")[-1]))
    with game.page.expect_request("**/art/ranks.webp?retry=1"):
        game.click("[data-act=retry-art]")
    assert issued == ["ranks.webp?retry=1"], "续玩只需重取尚未到达的升级图"
    expect(game.find("#field")).to_be_hidden()
    assert checkpoint(game) == previous
    # 旧请求仍被拦截，WebKit 不会到达 networkidle。先确认重取的图已能独立恢复战场。
    assert len(game.ranks) == 4
    game.ranks[3].continue_()
    expect(game.find(THIRD)).to_have_attribute("aria-label", "3 号豆荚连射 2 级")
    game.ranks[2].abort()
    game.advance(1)
    assert not game.errors, game.errors
    expect(game.find("#cash")).to_have_text("10")
    expect(game.find(LAUNCH)).to_be_hidden()
    assert checkpoint(game) == previous, "补图不能改变原有战斗记录"
    print("通过 续玩等待八秒后原地补图，未刷新，未重复取图，断点与二级塔保持")


def restore_blurred(game: Opening) -> None:
    wait_for_restore(game)
    tick = checkpoint(game)["tick"]
    game.blur()
    game.deliver(2)
    expect(game.find("#panel-title")).to_have_text("第 1 关 · 晴风草甸")
    expect(game.find("#panel")).to_be_visible()
    paused = checkpoint(game)
    assert paused["tick"] == tick and paused["record"][-1]["command"]["op"] == "pause"
    game.advance(100)
    assert checkpoint(game) == paused, "失焦后补齐图片仍在推进战斗"
    game.refocus()
    game.advance(10)
    expect(game.find("#panel")).to_be_visible()
    assert checkpoint(game) == paused, "窗口重新获得焦点后自动恢复了战斗"
    game.page.keyboard.press("Escape")
    expect(game.find("#panel")).to_be_hidden()
    game.advance(6)
    game.click("[data-act=pause]")
    assert checkpoint(game)["tick"] > tick, "主动恢复后战斗没有继续"


def restore(game: Opening) -> None:
    wait_for_restore(game)
    game.deliver(2)
    expect(game.find("#world")).to_be_visible()
    expect(game.find(THIRD)).to_have_attribute("aria-label", "3 号豆荚连射 2 级")
    expect(game.find("#cash")).to_have_text("10")
    expect(game.find(LAUNCH)).to_be_hidden()

    # 同一页沿用开局会复用开战时已到的图。卖掉原塔再落败，检查还原的是二级塔。
    game.site(2)
    game.click("[data-act=sell]")
    game.click("[data-act=sell-now]")
    game.advance(400, until=".outcome.lost")
    game.click(".outcome [data-act=reuse]")
    expect(game.find(LAUNCH)).to_be_visible()
    expect(game.find(THIRD)).to_have_attribute("aria-label", "3 号豆荚连射 2 级")
    expect(game.find("#cash")).to_have_text("10")
    assert len(game.ranks) == 2, "沿用开局不应重取同页已到的升级图"


def run(browser: Browser, url: str) -> None:
    sanctum_preload(browser, url)
    for button in (UPGRADE, LAUNCH):
        cancellations = ("改选", "暂停") if button == UPGRADE else ("卖出", "回营", "失焦")
        for reason in ("到达", *cancellations, "失败", "超时", "挂起"):
            with browser.new_context(
                viewport={"width": 1366, "height": 768}, service_workers="block", reduced_motion="reduce",
            ) as context:
                context.set_default_timeout(7500)
                game = Opening(context.new_page(), url)
                if reason in ("超时", "挂起"):
                    # 在页面记录忙碌状态的起止，不把自动化轮询间隔计入四秒等待。
                    game.find(button).evaluate("""button => {
                      let start
                      const watch = new MutationObserver(() => {
                        if (button.getAttribute('aria-busy') === 'true') start ??= performance.now()
                        else {
                          window.busyDuration = performance.now() - start
                          watch.disconnect()
                        }
                      })
                      watch.observe(button, {attributes: true, attributeFilter: ['aria-busy']})
                    }""")
                game.wait_for_art(button, keyboard=reason == "到达")
                if reason == "到达":
                    game.deliver()
                    game.launched_once(button == UPGRADE)
                    if button == UPGRADE:
                        restore(game)
                        print("通过 冷启动续局等待升级图，落败后沿用二级塔开局")
                    else:
                        restore_blurred(game)
                        print("通过 续局加载中失焦，补图后暂停，主动恢复后继续")
                elif reason in cancellations:
                    cancel(game, reason)
                else:
                    retry(game, button, reason)
                    if button == UPGRADE and reason == "失败":
                        restore_retry(game)
                assert not game.errors, game.errors
                print("通过", "升级" if button == UPGRADE else "开战", reason)


def main() -> None:
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
        sys.stderr.reconfigure(encoding="utf-8")
    if not __debug__:
        raise SystemExit("请开启 Python 断言")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=play.DIST, help="普通 Web 构建目录")
    parser.add_argument("--engine", choices=("chromium", "firefox", "webkit"), default="chromium")
    args = parser.parse_args()
    dist = args.dist.resolve()
    with patch.object(play, "DIST", dist), play.serve_build() as url, sync_playwright() as driver:
        options = {"args": ["--disable-background-networking", "--mute-audio"]} if args.engine == "chromium" else {}
        with getattr(driver, args.engine).launch(headless=True, **options) as browser:
            print(f"{args.engine} {browser.version}，本机隔离游客，受控战斗帧，真实请求与超时")
            run(browser, url)


if __name__ == "__main__":
    main()
