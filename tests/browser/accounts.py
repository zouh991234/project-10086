"""先构建 Web 与账号服务，再执行 python -B tests/browser/accounts.py。只使用临时回环站和内存库。"""

import os
import queue
import re
import secrets
import subprocess
import sys
import threading
import traceback
from collections.abc import Iterator
from contextlib import contextmanager
from urllib.parse import urlsplit

from play import FRAMES, ROOT, Meadow
from playwright.sync_api import Browser, BrowserContext, expect, sync_playwright

ACCOUNT = ".home [data-act=account]"
SHEET = "#panel .account-sheet"
SUBMIT = "#panel form button[type=submit]"
NOTICE = "#account-notice"


@contextmanager
def local_site() -> Iterator[str]:
    if not all((ROOT / name).is_file() for name in ("dist/index.html", "dist-server/account.mjs")):
        raise RuntimeError("请先执行 npm run build 和 node tools/account-build.mjs")
    with subprocess.Popen(
        ["node", "tools/account-local.mjs", "--port", "0"], cwd=ROOT,
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        text=True, encoding="utf-8", creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    ) as process:
        try:
            # 启动失败或超时也回收本站，不能靠扫描端口寻找其他进程。
            assert process.stdout
            lines = queue.Queue()
            threading.Thread(target=lambda: lines.put(process.stdout.readline()), daemon=True).start()
            try:
                url = lines.get(timeout=15).strip()
            except queue.Empty:
                raise RuntimeError("回环测试站启动超时") from None
            if not re.fullmatch(r"http://127\.0\.0\.1:\d+/play/", url) or not urlsplit(url).port:
                raise RuntimeError("未收到预期的回环测试地址")
            yield url
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait(timeout=5)


@contextmanager
def stage(label: str) -> Iterator[None]:
    # 默认的浏览器异常会附带页面快照和输入值。失败仅返回步骤、源码位置和异常类型。
    try:
        yield
    except Exception as error:
        frames = [f for f in traceback.extract_tb(error.__traceback__) if f.filename == __file__]
        line = frames[-1].lineno if frames else "?"
        raise AssertionError(f"{label}失败，accounts.py 第 {line} 行，{type(error).__name__}") from None
    print(f"{label}通过", flush=True)


class AccountGame(Meadow):
    def account(self):
        self.click(ACCOUNT)
        expect(self.find(SHEET)).to_be_visible()

    def guest(self):
        expect(self.find("#panel [data-act=register]")).to_be_visible()
        expect(self.find("#panel [data-act=login]")).to_be_visible()
        expect(self.find("#panel [data-act=logout]")).to_have_count(0)

    def status(self, name: str, stars: int, earned: int | None = None) -> int:
        expect(self.find(f"{SHEET} .account-name")).to_have_text(name)
        expect(self.find(f"{SHEET} .account-stars")).to_have_text(re.compile(rf"^\D*{stars}(?!\d)"))
        table = self.find(f"{SHEET} .account-earned")
        if earned is not None:
            expect(table).to_have_text(re.compile(rf"^\D*{earned}(?!\d)"))
        else:
            expect(table).to_have_text(re.compile(r"^\D*[1-9]\d*"))
        return int(re.search(r"\d+", table.inner_text()).group())

    def fill(self, field: str, value: str):
        self.find(f"#panel form input[name={field}]").fill(value)

    def submit(self, endpoint: str, status: int = 200, control: str = SUBMIT, method: str = "POST"):
        # 仅核对操作对应的 HTTP 状态，不读取响应体、请求内容和会话头。
        with self.page.expect_response(
            lambda response: response.request.method == method
            and urlsplit(response.url).path.endswith(f"/api/v1/{endpoint}"),
            timeout=15000,
        ) as received:
            self.click(control)
        assert received.value.status == status

    def consent(self, field: str, endpoint: str):
        box = self.find(f"#panel form input[name={field}]")
        expect(box).not_to_be_checked()
        calls = []

        def watch(request):
            if request.method == "POST" and urlsplit(request.url).path.endswith(f"/api/v1/{endpoint}"):
                calls.append(True)

        self.page.on("request", watch)
        try:
            if self.find(SUBMIT).is_enabled():
                self.click(SUBMIT)
                expect(box).not_to_be_checked()
                assert box.evaluate("e => !e.validity.valid") or self.find(NOTICE).inner_text().strip()
            assert not calls
        finally:
            self.page.remove_listener("request", watch)
        box.check()
        expect(box).to_be_checked()

    def register(self, name: str, password: str, *, duplicate: bool = False):
        self.guest()
        self.click("#panel [data-act=register]")
        self.fill("name", name)
        self.fill("password", password)
        self.fill("confirm", password)
        self.consent("consent", "register")
        self.submit("register", 409 if duplicate else 200)
        if duplicate:
            expect(self.find(NOTICE)).to_contain_text(re.compile("已被使用|已存在|已注册|占用"))
        else:
            self.status(name, 0, 0)

    def login(self, name: str, password: str, *, rejected: bool = False):
        self.guest()
        self.click("#panel [data-act=login]")
        self.fill("name", name)
        self.fill("password", password)
        self.submit("login", 401 if rejected else 200)
        if rejected:
            expect(self.find(NOTICE)).to_contain_text(re.compile("不正确|密码错误|口令错误"))

    def reopen_guest(self):
        self.page.reload(wait_until="networkidle")
        self.account()
        self.guest()

    def check_journey(self):
        self.click("#panel .close")
        self.click(".home [data-act=medals]")
        for medal in ("first-light", "first-trio"):
            expect(self.find(f'.medal-slot[data-medal="{medal}"]')).to_have_attribute("data-earned", "true")
        self.click("#panel .close")
        self.account()

    def privacy_request(self):
        self.click("#panel [data-act=contact]")
        self.submit("privacy", control="#panel [data-act=request][data-kind=access]")
        expect(self.find("#panel .request-view")).to_contain_text("查阅我的信息")
        self.click("#panel .account-body [data-act=account]")

    def withdraw_request(self):
        self.click("#panel [data-act=contact]")
        expect(self.find("#panel .request-view")).to_contain_text("查阅我的信息")
        self.click("#panel [data-act=withdraw]")
        self.submit("privacy", control="#panel [data-act=request-cancel]")
        expect(self.find("#panel .request-kinds")).to_be_visible()
        self.click("#panel .account-body [data-act=account]")


def exercise(desktop: AccountGame, phone: AccountGame) -> None:
    """两端均已进入一个独立空档，密码只在这次操作的内存里存在。"""
    name = "qa_" + secrets.token_hex(6)
    password, replacement = secrets.token_urlsafe(24), secrets.token_urlsafe(24)
    with stage("游客从空档完成晴风草甸三星"):
        desktop.page.bring_to_front()
        desktop.perfect()
        expect(desktop.find("[data-act=levels] .camp-stars")).to_have_text("3/30")
        desktop.account()
    with stage("同意后注册，账号初始为空"):
        desktop.register(name, password)
    with stage("确认合并后同步游客星级和旅程奖章"):
        desktop.click("#panel [data-act=adopt]")
        desktop.submit("save", control="#panel [data-act=adopt-now]", method="PUT")
        earned = desktop.status(name, 3)
        assert earned >= 2
        desktop.check_journey()
    with stage("退出后游客进度仍在，重新登录与重载后恢复账号"):
        desktop.submit("logout", control="#panel [data-act=logout]")
        desktop.guest()
        desktop.click("#panel .close")
        expect(desktop.find("[data-act=levels] .camp-stars")).to_have_text("3/30")
        desktop.account()
        desktop.login(name, password)
        desktop.status(name, 3, earned)
        desktop.page.reload(wait_until="networkidle")
        desktop.account()
        desktop.status(name, 3, earned)
    with stage("本地测试账号提交隐私查阅请求"):
        desktop.privacy_request()
    with stage("第二设备拒绝重名注册和错误口令"):
        phone.page.bring_to_front()
        phone.account()
        phone.register(name, password, duplicate=True)
        phone.reopen_guest()
        phone.login(name, replacement, rejected=True)
        phone.reopen_guest()
    with stage("触控登录取得相同成绩和奖章"):
        phone.login(name, password)
        phone.status(name, 3, earned)
        phone.check_journey()
    with stage("第二台设备查看并撤回同一隐私请求"):
        phone.withdraw_request()
    with stage("改密成功后原设备同步提示重新登录"):
        phone.click("#panel [data-act=password]")
        phone.fill("password", password)
        phone.fill("newPassword", replacement)
        if phone.find("#panel form input[name=confirm]").count():
            phone.fill("confirm", replacement)
        phone.submit("password")
        phone.status(name, 3, earned)
        desktop.page.bring_to_front()
        desktop.submit("save", 401, "#panel [data-act=sync]", "GET")
        expect(desktop.find(NOTICE)).to_contain_text("重新登录")
        desktop.guest()
    with stage("改密后旧口令失效，新口令保留进度"):
        phone.page.bring_to_front()
        phone.submit("logout", control="#panel [data-act=logout]")
        phone.guest()
        phone.click("#panel .close")
        expect(phone.find("[data-act=levels] .camp-stars")).to_have_count(0)
        phone.account()
        phone.login(name, password, rejected=True)
        phone.reopen_guest()
        phone.login(name, replacement)
        phone.status(name, 3, earned)
    with stage("显式二次确认注销，重载后账号无法登录"):
        phone.click("#panel [data-act=delete]")
        phone.fill("password", replacement)
        phone.consent("confirmDelete", "delete")
        phone.submit("delete")
        phone.guest()
        phone.reopen_guest()
        phone.login(name, replacement, rejected=True)


def prepare(context: BrowserContext, url: str, *, touch: bool) -> AccountGame:
    # 实测只走本次临时站点，禁止误连生产账号与外部资源。
    context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
    page = context.new_page()
    page.set_default_timeout(10000)
    if not touch:
        page.add_init_script(FRAMES)
    page.goto(url, wait_until="networkidle")
    game = AccountGame(page, touch)
    expect(game.find(".home [data-act=start]")).to_have_text("开始守护")
    return game


def run(browser: Browser, url: str) -> None:
    if not re.fullmatch(r"http://127\.0\.0\.1:\d+/play/", url):
        raise ValueError("仅支持本机临时站点")
    with browser.new_context(
        viewport={"width": 1366, "height": 768}, service_workers="block",
    ) as pc, browser.new_context(
        viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True,
        device_scale_factor=2, service_workers="block",
    ) as mobile:
        errors = []
        for context in (pc, mobile):
            context.on("weberror", lambda _: errors.append(True))
        with stage("独立空档及触屏注册表单"):
            desktop = prepare(pc, url, touch=False)
            phone = prepare(mobile, url, touch=True)
            phone.account()
            phone.click("#panel [data-act=register]")
            phone.click("#panel [data-act=privacy]")
            expect(phone.find(".privacy-text")).to_contain_text("注销")
            expect(phone.find(".privacy-text")).to_contain_text("同步")
            phone.click("#panel .middle[data-act=privacy-back]")
            expect(phone.find("input[name=consent]")).not_to_be_checked()
            # 只在首次登录前截取无任何账号、口令及游戏进度的空白表单。
            fields = phone.find("#panel form input:not([type=checkbox])")
            expect(fields.first).to_be_visible()
            assert fields.evaluate_all("items => items.every(input => !input.value)")
            phone.page.screenshot(path=ROOT / "test-results" / "accounts" / "register-empty.png",
                                  animations="disabled")
            phone.page.reload(wait_until="networkidle")
        exercise(desktop, phone)
        assert not errors, "页面出现未处理异常"


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    if os.environ.get("DEBUG") or os.environ.get("PWDEBUG"):
        raise SystemExit("请在关闭调试日志后运行本地账号验收")
    with local_site() as base, sync_playwright() as driver, driver.chromium.launch(headless=True) as chromium:
        print(f"Chromium {chromium.version} 本机内存库，桌面受控帧与独立模拟触屏")
        run(chromium, base)
