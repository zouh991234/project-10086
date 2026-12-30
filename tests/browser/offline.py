"""实测独立试玩包。先 npm run build，再执行 python -B tests/browser/offline.py。"""

import json
import os
import shutil
import subprocess
import tempfile
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

import fieldbook
from play import DIST, ROOT, Meadow
from playwright.sync_api import BrowserContext, Page, expect, sync_playwright

PRIMARY = "/garden/play/"
OTHER = "/garden/play-next/"
OUTPUT = ROOT / "test-results" / "offline"
START = ".home [data-act=start]"


def build_versions(folder: Path) -> None:
    # 两个版本使用同一套战斗规则，单独改变页面、静态文件和脚本路径。
    source = folder / "source"
    shutil.copytree(DIST, source)
    html = (source / "index.html").read_text(encoding="utf-8")
    for version in ("one", "two"):
        if version == "two":
            # 替换一张缩略图，验证同名资源只有在内容匹配时才能复用。
            thumbs = source / "art" / "thumbs"
            shutil.copyfile(thumbs / "brook.webp", thumbs / "mill.webp")
            script = next((source / "assets").glob("index-*.js"))
            replacement = script.with_name("index-candidate.js")
            script.rename(replacement)
            html = html.replace(script.name, replacement.name)
            # 图鉴反向引用入口。保留图鉴的文件名，让两版同一地址对应不同脚本。
            book, = (source / "assets").glob("fieldbook-*.js")
            content = book.read_bytes()
            assert script.name.encode() in content
            book.write_bytes(content.replace(script.name.encode(), replacement.name.encode()))
            with (source / "sprig.svg").open("a", encoding="utf-8") as icon:
                icon.write("<!-- two -->")
        tag = f'<meta name="test-version" content="{version}">'
        (source / "index.html").write_text(html.replace("</head>", tag + "</head>"), encoding="utf-8")
        subprocess.run(
            ["node", "tools/offline.mjs", source, folder / version, version], cwd=ROOT, check=True
        )
    assert not (source / "sw.js").exists()
    assert "offline.js" not in (source / "index.html").read_text(encoding="utf-8")


class Trial(SimpleHTTPRequestHandler):
    def do_GET(self):
        fault = self.server.fault
        if fault == "offline" or (fault == "no-worker" and self.path.endswith("/sw.js")):
            self.send_error(503)
            return
        # 两个相邻目录独立换包。站点根也提供同样的文件，验证误部署时不会全站注册。
        if self.path.startswith(PRIMARY):
            directory = self.server.version
            self.path = self.path[len(PRIMARY) - 1:]
            self.server.requests.append(self.path.lstrip("/"))
            # 模拟已缓存的同名旧样式。第一次页面加载能拿到它，安装离线包时必须重新校验。
            if fault == "stale-style" and self.path.endswith(".css"):
                self.server.fault = None
                self.send_response(200)
                self.send_header("Content-Type", "text/css")
                self.send_header("Cache-Control", "max-age=300")
                super().end_headers()
                self.wfile.write(b":root{--old-style:1}")
                return
            # 坏包只发布一次。另一轮自动检查可能已发出，但在 installing 出现前无法察觉。
            if self.path == "/sw.js" and fault == "wrong-picture" and directory == "two":
                directory = next(self.server.broken_release, "one")
        elif self.path.startswith(OTHER):
            directory = "one"
            self.path = self.path[len(OTHER) - 1:]
        else:
            directory = "one"
        self.directory = str(Path(self.directory) / directory)
        if fault == "wrong-picture" and self.path == "/art/thumbs/mill.webp":
            self.path = "/art/thumbs/ruins.webp"
        try:
            super().do_GET()
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            # 故意替换图片触发完整性校验失败后，浏览器会取消其余并发下载。
            if fault != "wrong-picture":
                raise

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *_):
        pass


@contextmanager
def serve(folder: Path):
    handler = partial(Trial, directory=str(folder))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        server.version = "one"
        server.requests = []
        server.fault = None
        worker = Thread(target=server.serve_forever)
        worker.start()
        try:
            yield server, f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            worker.join()


def open_game(context: BrowserContext, url: str, version: str, *, offline=False) -> Page:
    page = context.new_page()
    response = page.goto(url, wait_until="networkidle")
    assert response and response.ok and (not offline or response.from_service_worker)
    expect(page).to_have_title("保卫郭郭")
    expect(page.locator(START)).to_be_visible()
    expect(page.locator('[name="test-version"]')).to_have_attribute("content", version)
    return page


def cache_names(page: Page) -> set[str]:
    return set(page.evaluate("caches.keys()"))


def bundle_urls(page: Page) -> list[str]:
    names = cache_names(page)
    assert len(names) == 1, names
    return page.evaluate("""async name => {
        const cache = await caches.open(name)
        return (await cache.keys()).map(request => request.url)
    }""", next(iter(names)))


def check_bundle(page: Page, url: str, package: Path) -> dict:
    page.wait_for_function("!!navigator.serviceWorker.controller")
    assert page.evaluate("navigator.serviceWorker.controller.scriptURL") == url + "sw.js"
    assert page.evaluate("(async () => (await navigator.serviceWorker.ready).scope)()") == url
    actual = bundle_urls(page)
    files = [path for path in package.rglob("*") if path.is_file() and path.name != "sw.js"]
    assert sorted(actual) == sorted(url + file.relative_to(package).as_posix() for file in files)
    cdp = page.context.new_cdp_session(page)
    manifest = cdp.send("Page.getAppManifest")
    assert manifest["url"] == url + "manifest.webmanifest" and not manifest["errors"], manifest
    app = json.loads(manifest["data"])
    assert app["start_url"] == "./" and app["scope"] == "./" and "id" not in app, app
    errors = cdp.send("Page.getInstallabilityErrors")["installabilityErrors"]
    assert not errors, errors
    cdp.detach()
    print(f"安装清单与 {len(files)} 项目录资源一致，Chromium 安装条件检查通过")
    return app


def status(page: Page, message: str) -> None:
    page.locator(".home [data-act=settings]").click()
    expect(page.locator("#offline-status")).to_contain_text(message)
    expect(page.locator("#offline-status")).to_be_visible()
    page.locator(".middle").click()


def fetch_bytes(page: Page, path: str) -> bytes:
    # Chromium 调试接口会按文本重编码部分 CSS，直接比较页面从缓存取得的原始字节。
    return bytes(page.evaluate("""async path => {
        const response = await fetch(path)
        if (!response.ok) throw Error(path)
        return Array.from(new Uint8Array(await response.arrayBuffer()))
    }""", path))


def check_offline(context: BrowserContext, url: str, folder: Path) -> dict:
    context.set_offline(True)
    page = open_game(context, url, "one", offline=True)
    status(page, "已可离线游玩")
    response = page.reload(wait_until="networkidle")
    assert response and response.from_service_worker
    # 同一张图换重试序号仍应读到本版原图，不能为每次重试多存一份。
    assert page.evaluate("navigator.serviceWorker.controller.scriptURL") == url + "sw.js"
    before = bundle_urls(page)
    book = [f"assets/{file.name}" for file in (folder / "one" / "assets").glob("fieldbook-*")]
    assert len(book) == 2 and {Path(name).suffix for name in book} == {".js", ".css"}
    for path in ("art/haven.webp", "art/haven.webp?retry=1", "art/thumbs/mill.webp?retry=12",
                 *(name + "?retry=2" for name in book)):
        with page.expect_response(url + path) as pending:
            raw = fetch_bytes(page, path)
        image = pending.value
        assert image.ok and image.from_service_worker, path
        assert raw == (folder / "one" / path.partition("?")[0]).read_bytes(), path
    for path in (
        "art/haven.webp?other=1", "art/haven.webp?retry=0", "art/haven.webp?retry=01",
        "art/haven.webp?retry=-1", "art/haven.webp?retry=1&x=2", "sprig.svg?retry=1",
        book[0] + "?retry=0", book[1] + "?retry=3&x=1", "assets/fieldbook-missing.js?retry=1",
    ):
        assert not page.evaluate("path => fetch(path).then(r => r.ok, () => false)", path), path
    assert bundle_urls(page) == before
    print("断网插画重试与本版原图逐字节一致，缓存条目不变，无关查询不命中")
    # 所有图片离线解码，包括尚未解锁的关卡以及缩略图。
    paths = [file.relative_to(folder / "one").as_posix() for file in (folder / "one").rglob("*.webp")]
    page.evaluate("""paths => Promise.all(paths.map(async path => {
        const image = new Image()
        image.src = path
        await image.decode()
    }))""", paths)
    game = Meadow(page, False)
    game.click("[data-act=settings]")
    game.click("[data-act=toggle-music]")
    game.click(".middle")
    game.click(START)
    game.site(2)
    game.click("[data-kind=pod]")
    game.click("[data-act=speed]")
    game.click("#launch")
    game.leave()
    expect(page.locator(START)).to_contain_text("继续第 1 波")
    saved = page.evaluate("({...localStorage})")
    assert "project10086.run" in saved and "project10086.profile" in saved
    page.close()
    page = open_game(context, url + "index.html", "one", offline=True)
    expect(page.locator(START)).to_contain_text("继续第 1 波")
    assert page.evaluate("({...localStorage})") == saved
    page.close()
    print(f"浏览器重启后离线进入、重载、{len(paths)} 张图解码、建塔开波与保存回营通过")
    return saved


def reject_broken_update(page: Page, server):
    page.evaluate("""async () => {
        const registration = await navigator.serviceWorker.ready
        registration.addEventListener('updatefound', () => {
            const worker = registration.installing
            worker.onstatechange = () => { window.newState = worker.state }
        }, {once:true})
        window.newState = null
    }""")
    # 先监听再投放候选，主动和自动检查谁先到达都必须观察到本轮安装失败。
    server.requests.clear()
    server.broken_release = iter(("two",))
    server.fault = "wrong-picture"
    server.version = "two"
    page.evaluate("async () => { await (await navigator.serviceWorker.ready).update() }")
    page.wait_for_function("window.newState === 'redundant'")
    assert server.requests.count("art/thumbs/mill.webp") == 1


def check_book(page: Page, url: str, package: Path, saved: dict) -> None:
    script, = (package / "assets").glob("fieldbook-*.js")
    style, = (package / "assets").glob("fieldbook-*.css")
    with (
        page.expect_response(url + "assets/" + script.name) as js,
        page.expect_response(url + "assets/" + style.name) as css,
    ):
        page.locator(fieldbook.GUIDE).click()
    for pending, file in ((js, script), (css, style)):
        response = pending.value
        assert response.ok and response.from_service_worker, file.name
        assert fetch_bytes(page, response.url) == file.read_bytes(), file.name
    expect(page.locator(fieldbook.BOOK + " .fb-top")).to_have_css("display", "grid")
    page.locator(fieldbook.tab("enemies")).click()
    page.locator(fieldbook.entry("enemies", "moth")).click()
    expect(page.locator(fieldbook.PAPER)).to_contain_text("满灯也会落败")
    page.locator(fieldbook.BACK).click()
    page.locator(fieldbook.CLOSE).click()
    expect(page.locator(START)).to_contain_text("继续第 1 波")
    assert page.evaluate("({...localStorage})") == saved


def switch(page: Page, neighbor: Page, server, url: str, version: str, saved: dict,
           before: set[str], folder: Path) -> Page:
    assert cache_names(page) == before
    old = page.locator('[name="test-version"]').get_attribute("content")
    assert old and old != version
    # 先记录旧缓存和请求起点，再提供新文件。浏览器主动检查也属于这次升级。
    server.requests.clear()
    server.version = version
    # 由普通导航触发更新，不调用开发工具强制安装。
    response = page.reload(wait_until="networkidle")
    assert response and response.from_service_worker
    page.evaluate("async () => { window.gameRegistration = await navigator.serviceWorker.ready }")
    page.wait_for_function("window.gameRegistration.waiting?.state === 'installed'")
    status(page, "新版已就绪")
    current = cache_names(page)
    assert before < current and len(current - before) == 1, (before, current, old, version)
    expect(page.locator('[name="test-version"]')).to_have_attribute("content", old)
    # 服务器已换版，旧页第一次翻图鉴仍须从旧缓存读取自己的脚本。
    check_book(page, url, folder / old, saved)
    prior = open_game(page.context, url, old)
    assert prior.evaluate("({...localStorage})") == saved
    assert prior.evaluate("(async () => !!(await navigator.serviceWorker.ready).waiting)()")
    prior.locator(".home [data-act=settings]").click()
    prior.locator("#offline-apply").click()
    expect(prior.locator("#offline-status")).to_contain_text("请先关闭其他游戏页面")
    expect(prior.locator('[name="test-version"]')).to_have_attribute("content", old)
    page.close()
    prior.close()
    neighbor.evaluate("""async url => {
        window.trial = await navigator.serviceWorker.getRegistration(url)
    }""", url)
    neighbor.wait_for_function("!window.trial.waiting && window.trial.active?.state === 'activated'")
    fresh = open_game(neighbor.context, url, version)
    assert fresh.evaluate("({...localStorage})") == saved
    expect(fresh.locator(START)).to_contain_text("继续第 1 波")
    assert len(cache_names(fresh)) == len(before)
    return fresh


def verify(folder: Path, server, origin: str):
    url = origin + PRIMARY
    errors = []
    with sync_playwright() as p:
        def launch():
            context = p.chromium.launch_persistent_context(folder / "profile", headless=True)
            context.on("weberror", lambda error: errors.append(str(error.error)))
            context.set_default_timeout(12000)
            return context

        with p.chromium.launch(headless=True) as browser, browser.new_context() as context:
            server.fault = "stale-style"
            page = context.new_page()
            page.set_default_timeout(12000)
            page.goto(url, wait_until="networkidle")
            assert page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--old-style')") == "1"
            page.wait_for_function("!!navigator.serviceWorker.controller")
            css = next((folder / "one" / "assets").glob("index-*.css"))
            assert server.requests.count("assets/" + css.name) == 2
            context.set_offline(True)
            response = page.reload(wait_until="networkidle")
            assert response and response.from_service_worker
            expect(page.locator(START)).to_be_visible()
            actual = page.evaluate("file => fetch(file).then(r => r.text())", "assets/" + css.name)
            assert actual.encode("utf-8") == css.read_bytes()
            print("首次安装拒绝同名旧样式，恢复联网原文，断网重开与样式成品逐字节一致")
        server.requests.clear()

        with launch() as context:
            print("Chromium", context.browser.version)
            server.fault = "no-worker"
            first = open_game(context, url, "one")
            assert first.evaluate("navigator.serviceWorker.controller === null")
            assert not cache_names(first)
            status(first, "离线包未就绪")
            server.fault = None
            first.reload(wait_until="networkidle")
            # 跨版本回退也会调用 check_bundle，只有这里的两个临时包都来自当前构建。
            app = check_bundle(first, url, folder / "one")
            assert app["name"] == app["short_name"] == "保卫郭郭", app
            status(first, "已可离线游玩")
            first.close()

        server.fault = "offline"
        with launch() as context:
            saved = check_offline(context, url, folder)
            server.fault = None
            context.set_offline(False)
            root = open_game(context, origin + "/", "one")
            assert root.evaluate("navigator.serviceWorker.controller === null")
            assert root.evaluate("(async () => !(await navigator.serviceWorker.getRegistration()))()")
            root.close()
            page = open_game(context, url, "one")
            neighbor = open_game(context, origin + OTHER, "one")
            neighbor.wait_for_function("!!navigator.serviceWorker.controller")
            assert neighbor.evaluate("navigator.serviceWorker.controller.scriptURL") == origin + OTHER + "sw.js"
            neighbor.evaluate("caches.open('unrelated')")
            before = cache_names(page)
            assert len(before) == 3
            # 返回 200 和另一张有效 WebP，不能替换旧包。
            reject_broken_update(page, server)
            assert cache_names(page) == before
            assert page.evaluate("fetch('sprig.svg').then(r => r.text()).then(s => !s.includes('two'))")
            assert page.evaluate("fetch('sprig.svg?other').then(r => r.text()).then(s => s.includes('two'))")
            assert page.evaluate("fetch('missing.html').then(r => r.status)") == 404
            assert page.evaluate("fetch('index.html', {method:'POST'}).then(r => r.status)") == 501
            # 先撤下被拒绝的版本。注入损坏样本期间，后台自动检查只能看到当前版本。
            server.version = "one"
            page.wait_for_function("async () => !(await navigator.serviceWorker.ready).installing")
            assert cache_names(page) == before
            server.fault = None
            # 即便活动包中的某张图损坏，也只能用通过校验的网络版本修复候选包。
            page.evaluate("""async () => {
                const name = (await caches.keys()).find(n => n.startsWith(
                    'yadeng-offline:' + encodeURIComponent(location.href) + ':'))
                const cache = await caches.open(name)
                const url = new URL('./art/thumbs/ruins.webp', location.href)
                const response = await cache.match(url)
                await cache.put(url, new Response(new Uint8Array([0]), {headers: response.headers}))
            }""")
            page = switch(page, neighbor, server, url, "two", saved, before, folder)
            art = sorted(p for p in server.requests if p.endswith(".webp"))
            assert art == ["art/thumbs/mill.webp", "art/thumbs/ruins.webp"], art
            files = [p for p in server.requests if p and p != "sw.js" and (folder / "two" / p).is_file()]
            total = sum(p.stat().st_size for p in (folder/"two").rglob("*") if p.is_file() and p.name != "sw.js")
            actual = sum((folder / "two" / p).stat().st_size for p in files)
            print(f"换一张图并损坏一张旧图，实际请求 {len(files)} 个文件、{actual} 字节，完整清单 {total} 字节")
            assert actual < total / 10
            for path in art:
                body = page.evaluate(
                    "async p => Array.from(new Uint8Array(await (await fetch(p)).arrayBuffer()))", path,
                )
                assert bytes(body) == (folder / "two" / path).read_bytes()
            assert page.evaluate("fetch('sprig.svg').then(r => r.text()).then(s => s.includes('two'))")
            context.set_offline(True)
            check_book(page, url, folder / "two", saved)
            game = Meadow(page, False)
            game.click(START)
            expect(game.find("#speed")).to_have_text("2×")
            expect(game.find('[data-site="2"]')).to_have_attribute("aria-label", "3 号豆荚连射 1 级")
            expect(game.find("#launch")).to_be_hidden()
            page.wait_for_timeout(280)
            game.leave()
            previous = json.loads(saved["project10086.run"])
            saved = page.evaluate("({...localStorage})")
            resumed = json.loads(saved["project10086.run"])
            assert previous["version"] == resumed["version"] == 5
            assert previous["guardian"] == resumed["guardian"] == "guo"
            assert resumed["record"][:len(previous["record"])] == previous["record"]
            assert resumed["tick"] > previous["tick"]
            print("更新等待期间与换版断网后首开图鉴，脚本和样式分别命中本版，查看蛾王后继续原局并保存 v5")
            context.set_offline(False)
            server.version = "one"
            # 同一作用域只剩当前页时，通过设置中的按键换包；相邻试玩不受影响。
            page.reload(wait_until="networkidle")
            page.evaluate("async () => { window.gameRegistration = await navigator.serviceWorker.ready }")
            page.wait_for_function("window.gameRegistration.waiting?.state === 'installed'")
            page.locator(".home [data-act=settings]").click()
            page.screenshot(path=OUTPUT / "update.png", animations="disabled")
            page.evaluate("""() => {
                // 同一任务内追加两种关闭动作，避免等待换包时退回旧版再开战。
                const button = document.querySelector('#offline-apply')
                button.addEventListener('click', () => {
                    const panel = document.querySelector('#panel')
                    panel.querySelector('.middle').click()
                    panel.dispatchEvent(new Event('cancel', { cancelable: true }))
                    if (!panel.open) throw Error('切换中离开了旧设置')
                }, {once: true})
            }""")
            with page.expect_event("load"):
                page.locator("#offline-apply").click()
            expect(page.locator('[name="test-version"]')).to_have_attribute("content", "one")
            expect(page.locator(START)).to_contain_text("继续第 1 波")
            assert page.evaluate("({...localStorage})") == saved
            assert cache_names(page) == before
            print("多窗口拒绝强制更新，单窗口从营地更新并自动重载，存档保持")
            context.set_offline(True)
            for current in (page, neighbor):
                response = current.reload(wait_until="networkidle")
                assert response and response.from_service_worker
                expect(current.locator(START)).to_contain_text("继续第 1 波")
            page.locator(START).click()
            expect(page.locator("#speed")).to_have_text("2×")
            expect(page.locator('[data-site="2"]')).to_have_attribute("aria-label", "3 号豆荚连射 1 级")
            assert not errors, errors
            print("损坏包拦截、双页关闭后升级与回退、相邻站点隔离、旧局断网续玩通过")


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=OUTPUT) as work:
        os.environ["TEMP"] = os.environ["TMP"] = work
        directory = Path(work)
        build_versions(directory)
        with serve(directory) as (host, base):
            verify(directory, host, base)
