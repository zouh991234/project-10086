"""构建 Web 与账号服务后执行。临时内存站验证同机续局、设置隔离和多标签注销。"""

import os
import secrets
import sys
import traceback

from accounts import AccountGame, local_site, prepare
from play import FRAMES
from playwright.sync_api import Browser, BrowserContext, expect, sync_playwright

START = ".home [data-act=start]"
CLOSE = "#panel .close"
SETTINGS = ".home [data-act=settings]"
RESUME = "继续第 1 波"


def sound(game: AccountGame, *, personal: bool) -> None:
    game.click(SETTINGS)
    expect(game.find("#music-volume")).to_have_value("50" if personal else "55")
    expect(game.find("#sfx-volume")).to_have_value("50" if personal else "75")
    expect(game.find("[data-act=toggle-music]")).to_have_attribute("aria-pressed", "false" if personal else "true")
    game.click(CLOSE)


def save_run(game: AccountGame) -> None:
    game.click(SETTINGS)
    game.click("#music-volume")
    game.click("#sfx-volume")
    game.click("[data-act=toggle-music]")
    game.click(CLOSE)
    sound(game, personal=True)
    game.click(START)
    game.ready()
    game.purchase(2, 90, build="pod")
    game.click("[data-act=speed]")
    game.click("#launch")
    game.advance(3)
    game.click("[data-act=pause]")
    home = ".menu-row [data-act=home]"
    expect(game.find(home)).to_have_text("保存回营")
    game.click(home)
    expect(game.find(START)).to_contain_text(RESUME)
    # 确认要验证的两个键确实存在。只将布尔值送出页面。
    assert game.page.evaluate("""() => {
      const prefix = 'project10086.player.' + localStorage.getItem('project10086.current') + '.';
      return ['run', 'profile'].every(key => localStorage.getItem(prefix + key) !== null);
    }""")


def resume(game: AccountGame) -> None:
    expect(game.find(START)).to_contain_text(RESUME)
    game.click(START)
    expect(game.find("#wave")).to_have_text("第 1 / 10 波")
    expect(game.find("#speed")).to_have_text("2×")
    expect(game.find("#launch")).to_be_hidden()
    expect(game.find('[data-site="2"]')).to_have_attribute("aria-label", "3 号豆荚连射 1 级")
    expect(game.find("#cash")).to_have_text("90")


def empty_guest(game: AccountGame) -> None:
    expect(game.find("#panel")).to_be_hidden()
    expect(game.find("#field")).to_be_hidden()
    expect(game.find("#targets button")).to_have_count(0)
    expect(game.find(".player-name b")).to_have_text("游客")
    expect(game.find(START)).to_have_text("开始守护")
    game.account()
    game.guest()
    game.status("游客", 0, 0)
    game.click(CLOSE)
    sound(game, personal=False)
    assert game.page.evaluate("""() => !localStorage.getItem('project10086.current')
      && !localStorage.getItem('project10086.run')""")


def cleared(game: AccountGame) -> None:
    empty_guest(game)
    assert game.page.evaluate("""() => !Object.keys(localStorage).some(
        key => key.startsWith('project10086.player.'))""")


def relogin(game: AccountGame, name: str, password: str) -> None:
    game.account()
    game.submit("logout", control="#panel [data-act=logout]")
    game.guest()
    game.click(CLOSE)
    empty_guest(game)
    game.page.reload(wait_until="networkidle")
    game.account()
    game.login(name, password)
    game.status(name, 0, 0)
    game.click(CLOSE)
    sound(game, personal=True)
    resume(game)


def delete_in_other_tab(game: AccountGame, context: BrowserContext, url: str, name: str, password: str,
                        *, playing: bool, refuse_marker: bool = False) -> None:
    # 与原页共享本站的本地存储及正常登录状态。注销前先确认第二页加载的确实是同一局。
    page = context.new_page()
    page.set_default_timeout(10000)
    page.add_init_script(FRAMES)
    page.goto(url, wait_until="networkidle")
    other = AccountGame(page, touch=False)
    other.account()
    other.status(name, 0, 0)
    other.click(CLOSE)
    expect(other.find(START)).to_contain_text(RESUME)
    if playing:
        resume(other)
        other.advance(3)
    else:
        other.click(SETTINGS)
        expect(other.find("#music-volume")).to_have_value("50")

    game.page.bring_to_front()
    game.account()
    game.click("#panel [data-act=delete]")
    game.fill("password", password)
    game.consent("confirmDelete", "delete")
    if refuse_marker:
        game.page.evaluate("""() => {
          const remove = Storage.prototype.removeItem
          Storage.prototype.removeItem = function(key) {
            if (key === 'project10086.current') throw Error('模拟禁止删除登录标记')
            remove.call(this,key)
          }
        }""")
    game.submit("delete")
    game.guest()
    if refuse_marker:
        assert game.page.evaluate("localStorage.getItem('project10086.current') === ''")
        expect(game.find("#account-notice")).to_have_text("账号和关联数据已删除")
    game.click(CLOSE)
    # 两页先验证即时失效，再验证重载，不能靠刷新第一页带动另一页恢复。
    for tab in (other, game):
        tab.page.bring_to_front()
        cleared(tab)
        tab.advance(3)
    for tab in (game, other):
        tab.page.bring_to_front()
        tab.page.reload(wait_until="networkidle")
        cleared(tab)


def failed_cleanup(game: AccountGame, password: str) -> None:
    # 只对当前页拒绝两次登录标记清理和一个档案键。关闭上下文时移除整个临时存储。
    game.account()
    game.click("#panel [data-act=delete]")
    game.fill("password", password)
    game.consent("confirmDelete", "delete")
    game.page.evaluate("""() => {
      const proto = Storage.prototype, put = proto.setItem, remove = proto.removeItem
      proto.removeItem = function(key) {
        if (key === 'project10086.current' || key.endsWith('.profile')) throw Error('模拟删除受阻')
        remove.call(this, key)
      }
      proto.setItem = function(key, value) {
        if (key === 'project10086.current') throw Error('模拟清空受阻')
        put.call(this, key, value)
      }
    }""")
    game.submit("delete")
    game.guest()
    warning = game.find("#account-notice")
    expect(warning).to_contain_text("云端账号已删除")
    expect(warning).to_contain_text("未能清理原账号的离线记录")
    expect(warning).to_contain_text("请关闭其他游戏页面")
    assert game.page.evaluate("""() => {
        const remaining = Object.keys(localStorage).filter(k=>k.startsWith('project10086.player.'))
        return remaining.length===1 && remaining[0].endsWith('.profile')
    }""")


def run(browser: Browser, url: str, case: str) -> None:
    name, password = "qa_" + secrets.token_hex(6), secrets.token_urlsafe(24)
    with browser.new_context(viewport={"width": 1366, "height": 768}, service_workers="block") as context:
        errors = []
        context.on("weberror", lambda _: errors.append(True))
        game = prepare(context, url, touch=False)
        game.account()
        game.register(name, password)
        game.click(CLOSE)
        save_run(game)
        if case == "relogin":
            relogin(game, name, password)
        elif case == "refused":
            failed_cleanup(game, password)
        else:
            delete_in_other_tab(game, context, url, name, password, playing=case != "settings",
                                refuse_marker=case == "marker")
        assert not errors


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    if os.environ.get("DEBUG") or os.environ.get("PWDEBUG"):
        raise SystemExit("请在关闭调试日志后运行本地账号验收")
    failures = []
    with local_site() as base, sync_playwright() as driver, driver.chromium.launch(headless=True) as chromium:
        print(f"Chromium {chromium.version}，回环内存库，受控帧，每组使用独立上下文")
        for key, label in (("relogin", "退出重登后续局与音量"),
                           ("settings", "注销后另一页关闭声音面板并回游客"),
                           ("battle", "注销后另一页停止战斗并回游客"),
                           ("marker", "登录标记删除受阻时清空标记，另一页仍立即退出"),
                           ("refused", "标记删除与清空均受阻，提示关闭其他页面并清掉其余档案")):
            try:
                run(chromium, base, key)
            except Exception as error:
                # 浏览器异常可能带有页面表单或账号信息，只报步骤、行号和类型。
                frames = [f for f in traceback.extract_tb(error.__traceback__) if f.filename == __file__]
                line = frames[-1].lineno if frames else "?"
                failures.append(f"{label}失败，account_switch.py 第 {line} 行，{type(error).__name__}")
            else:
                print(f"{label}通过")
    if failures:
        raise SystemExit("\n".join(failures))
