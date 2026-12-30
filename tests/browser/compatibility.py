"""在 WebKit、Firefox 独立上下文实玩晴风草甸。也可用 --engine chromium 单测原生触摸拖放。"""

import argparse
import hashlib
import json
import shutil
import sys
from pathlib import Path
from unittest.mock import patch

import play
from campaign import Campaign
from playwright.sync_api import Browser, Page, Route, expect, sync_playwright

OUTPUT = play.ROOT / "test-results" / "compatibility"
PORTRAIT = (390, 844)
ENGINES = ("webkit", "firefox")


def fingerprint(root: Path) -> str:
    if not (root / "index.html").is_file():
        raise FileNotFoundError(root / "index.html")
    digest = hashlib.sha256()
    for path in sorted(root.rglob("*")):
        if path.is_file():
            digest.update(path.relative_to(root).as_posix().encode())
            digest.update(hashlib.sha256(path.read_bytes()).digest())
    return digest.hexdigest()


def freeze(source: Path) -> Path:
    # 同时有其他构建时，只让浏览器访问内容已经核对过的副本。
    checksum = fingerprint(source)
    target = OUTPUT / checksum[:16] / "dist"
    if not target.exists():
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(source, target)
    if fingerprint(target) != checksum:
        raise RuntimeError("静态包复制前后不一致，请在构建完成后重新运行")
    return target


# 只观察浏览器交付给画布的可信输入，不派发事件，不接触存档或模拟状态。
POINTER = """
addEventListener('pointerdown', e => {
  if (e.isTrusted && e.target.id === 'world') window.fieldPointer = e.pointerType;
  if (e.isTrusted && e.target.closest('#wings')) window.sparkPointer = e.pointerType;
}, true);
"""

# 浮层打开时，底下的战场本就不可点。长列表允许在纸页内滚动，不能水平裁切。
BOUNDS = """
() => {
  const panel = document.querySelector('#panel[open]');
  const root = panel ?? document.querySelector('#ui');
  if (scrollX || scrollY) throw Error('页面发生滚动');
  const paper = root.querySelector('.paper');
  if (paper && paper.scrollWidth > paper.clientWidth + 1) throw Error('弹窗横向溢出');
  const forecast = root.querySelector('#forecast.solo');
  if (innerHeight > innerWidth && forecast?.offsetWidth) {
    const icon = forecast.querySelector('.pic');
    const wave = root.querySelector('#wave').getBoundingClientRect();
    const plaque = root.querySelector('.wave-plaque').getBoundingClientRect();
    if (icon?.offsetWidth && icon.getBoundingClientRect().left < wave.right - 1)
      throw Error('预告图标遮住波次文字');
    if (forecast.getBoundingClientRect().left < plaque.right - 1)
      throw Error('预告按钮与波次牌重叠');
  }
  for (const e of root.querySelectorAll('button, input, #panel-title, #life, #cash, #charge, .build-card .price')) {
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const label = e.id || e.dataset.act || e.innerText;
    if (e.matches('.build-card') && Math.min(r.width, r.height) < 43.9)
      throw Error('建造触点不足 44px ' + e.dataset.kind);
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
      throw Error(label + ' 超出窗口 ' + JSON.stringify(r));
    if (!e.matches('button:enabled, input')) continue;
    if (e.closest('.wave-actions') && root.querySelector('#spark-drag:not([hidden])') &&
        (innerWidth <= 960 || innerHeight * 10 >= innerWidth * 11)) {
      if (getComputedStyle(e).visibility !== 'hidden') throw Error('窄屏瞄准时仍在显示波次操作')
      continue;
    }
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!e.contains(hit)) throw Error(label + ' 中心被遮挡 ' + hit?.tagName);
  }
}
"""


class Compatibility(Campaign):
    def __init__(self, page: Page, touch: bool, directory: Path) -> None:
        super().__init__(page, touch)
        self.directory = directory

    def shot(self, name: str) -> None:
        self.page.screenshot(path=self.directory / f"{name}.png", animations="disabled", scale="css")
        self.page.evaluate(BOUNDS)

    def click(self, selector: str) -> None:
        if not self.touch and selector == "#music-volume":
            # 桌面 WebKit 的 55% 滑块覆盖了轨道中点，先点左侧，再按正式用例点回中点。
            self.find(selector).click(position={"x": 20, "y": 9})
            assert int(self.find(selector).input_value()) < 25
        if selector == "[data-act=retry]" and self.find(".outcome.lost").is_visible():
            self.shot("lost")
        super().click(selector)
        if selector in (".middle", "#panel .close"):
            expect(self.find("#panel")).to_be_hidden()
        if selector == ".menu-row [data-act=home]":
            expect(self.find(".home [data-act=start]")).to_be_visible()
            self.page.wait_for_load_state("networkidle")

    def light(self, index: int, count: int | None = None) -> None:
        def preview():
            expected = "touch" if self.spark.touch else "mouse"
            assert self.page.evaluate("window.sparkPointer") == expected, "萤火键未收到预期的可信指针事件"
            self.page.evaluate("renderCurrentFrame()")
            # 等破晶飞入动画自然结束，避免 WebKit 截图强制结束动画时把萤火留在左上角。
            expect(self.find(".spark-flight")).to_have_count(0)
            self.shot("light")

        self.spark.drop(index, count, preview=preview)
        expect(self.find(".wave-actions")).to_be_visible()
        self.page.evaluate(BOUNDS)

    def win(self, stars: int) -> None:
        if self.touch:
            # 两位数波次和混合敌群预告同时出现时，核对窄屏两个入口仍能分开点击。
            self.advance(until="#threat:not([hidden])")
            self.resize(320, 568)
            self.click("#threat")
            expect(self.find("#threat")).to_have_attribute("aria-pressed", "true")
            expect(self.find("#target-card")).to_contain_text("暮冠兽")
            self.shot("boss-320x568")
            self.click("#target-card")
            expect(self.find("#target-card")).to_be_hidden()
            self.click("#cycle")
            expect(self.find("#target-card")).to_be_visible()
            self.click("#target-card")
            expect(self.find("#target-card")).to_be_hidden()
            self.resize(*PORTRAIT)
        super().win(stars)
        self.shot(f"won-{stars}")

    def resize(self, width: int, height: int) -> None:
        self.page.set_viewport_size({"width": width, "height": height})
        self.page.wait_for_function("""([w,h]) => {
          const canvas = document.querySelector('#world');
          return innerWidth === w && innerHeight === h &&
            canvas.width === w * devicePixelRatio && canvas.height === h * devicePixelRatio;
        }""", arg=[width, height], polling=50)

    def viewport(self, width: int, height: int) -> None:
        self.resize(width, height)
        self.check_sites()
        self.shot(f"field-{width}x{height}")

    def rotate_and_resume(self, stale: Page, camp: Page) -> None:
        # 先用原生帧逐一轻触最矮横屏的七个空位，转回竖屏建造，再横屏点名清障。
        self.click(".home [data-act=start]")
        expect(self.find("#world")).to_be_visible()
        for size in ((320, 568), (360, 640), (568, 320)):
            self.viewport(*size)
        for site in range(7):
            self.site(site)
            expect(self.find("#tip")).to_contain_text("选一种塔")
            expect(self.find("#build-picker")).to_be_visible()
            expect(self.find("#build-picker .build-card")).to_have_count(3)
            self.page.evaluate(BOUNDS)
            self.site(site)
            expect(self.find("#build-picker")).to_be_hidden()
            expect(self.find("#tip")).to_contain_text("建塔")
        self.site(2)
        self.resize(320, 568)
        expect(self.find("#build-picker")).to_be_visible()
        self.shot("picker-rotated")
        self.site(2)
        expect(self.find("#build-picker")).to_be_hidden()
        self.viewport(*PORTRAIT)
        # 宿主调整容器时窗口大小未必变化。缩短战场后直接用画布建塔，恢复高度再查触点。
        self.page.evaluate("document.querySelector('#game').style.height='760px'")
        self.page.wait_for_function("""() => ['#terrain', '#world'].every(id =>
            document.querySelector(id).height === 760 * devicePixelRatio)""", polling=50)
        self.check_sites()
        self.site(2)
        self.click("[data-kind=pod]")
        expect(self.find("#cash")).to_have_text("90")
        self.page.evaluate("document.querySelector('#game').style.removeProperty('height')")
        self.page.wait_for_function("""() => ['#terrain', '#world'].every(id =>
            document.querySelector(id).height === 844 * devicePixelRatio)""", polling=50)
        self.check_sites()
        self.viewport(844, 390)
        self.site(8)
        expect(self.find("#target-card")).to_contain_text("128/128")
        self.click("[data-act=speed]")
        self.click("#launch")
        expect(self.find("#charge")).to_have_text("1", timeout=15000)
        # 首次击杀也可能已到账。精确清障金额另由受控帧的 perfect 核对。
        assert int(self.find("#cash").inner_text()) >= 135
        self.click("[data-act=pause]")
        expect(self.find(".menu-row [data-act=home]")).to_have_text("保存回营")
        self.shot("pause")
        self.click(".menu-row [data-act=home]")
        expect(self.find(".home [data-act=start]")).to_contain_text("继续第 1 波")

        # 营地尚未进入布阵时，第一次按旧的「开始守护」只更新续玩提示。
        original = self.page.evaluate("localStorage.getItem('project10086.run')")
        assert original
        camp.bring_to_front()
        lobby = Compatibility(camp, True, self.directory)
        expect(lobby.find(".home [data-act=start]")).to_have_text("开始守护")
        lobby.click(".home [data-act=start]")
        expect(lobby.find(".home [data-act=start]")).to_contain_text("继续第 1 波")
        expect(lobby.find("#field")).to_be_hidden()
        assert camp.evaluate("localStorage.getItem('project10086.run')") == original
        # 另一页在新档产生之前就已进入布阵。即使点开波，也不能覆盖已保存的豆荚。
        stale.bring_to_front()
        other = Compatibility(stale, True, self.directory)
        if other.find("#panel").is_visible():
            other.click("#panel .middle")
        expect(other.find("#cash")).to_have_text("45")
        other.click("#launch")
        other.click("[data-act=pause]")
        expect(other.find(".save-warning")).to_contain_text("其他页面已更新战斗进度")
        other.shot("conflict")
        other.click(".menu-row [data-act=home]")
        assert stale.evaluate("localStorage.getItem('project10086.run')") == original
        self.page.bring_to_front()
        self.page.set_viewport_size({"width": PORTRAIT[0], "height": PORTRAIT[1]})
        self.page.reload(wait_until="networkidle")
        expect(self.find(".home [data-act=start]")).to_contain_text("晴风草甸")
        self.shot("checkpoint")
        self.click(".home [data-act=start]")
        expect(self.find("#speed")).to_have_text("2×")
        expect(self.find("#charge")).to_have_text("1")
        expect(self.find('[data-site="0"]')).to_have_attribute("aria-label", "1 号空塔位")
        expect(self.find('[data-site="2"]')).to_have_attribute("aria-label", "3 号豆荚连射 1 级")
        expect(self.find('[data-site="8"]')).to_have_attribute("aria-label", "9 号空塔位")
        self.shot("resumed")
        self.click("[data-act=pause]")
        self.click("[data-act=retry]")
        expect(self.find("#cash")).to_have_text("180")
        self.leave()
        expect(self.find(".home [data-act=start]")).to_have_text("开始守护")

    def forecast_rotation(self) -> None:
        self.click(".home [data-act=start]")
        self.click(".wave-plaque")
        last = self.find(".forecasts article").last
        expect(last).to_contain_text("暮冠兽")
        last.scroll_into_view_if_needed()
        expect(last).to_be_in_viewport(ratio=0.99)
        self.shot("forecast-portrait")
        self.resize(844, 390)
        self.shot("forecast-landscape")
        expect(last).to_be_in_viewport(ratio=0.99)
        self.click("#panel .close")
        self.leave()


def run(browser: Browser, url: str, directory: Path, mode: str, expected_title: str) -> None:
    touch = mode != "mouse"
    directory = directory / mode
    directory.mkdir(parents=True, exist_ok=True)
    width, height = PORTRAIT if touch else (1366, 768)
    context = browser.new_context(
        viewport={"width": width, "height": height},
        device_scale_factor=2 if touch else 1, has_touch=touch,
        is_mobile=touch and browser.browser_type.name != "firefox",
    )
    errors: list[str] = []

    def local_only(route: Route) -> None:
        if route.request.url.startswith(url):
            route.continue_()
        else:
            errors.append("页面请求非测试站点资源")
            route.abort()

    context.set_default_timeout(20000)
    context.on("page", lambda tab: tab.on("pageerror", lambda error: errors.append(str(error))))
    context.route("**/*", local_only)
    page = context.new_page()
    try:
        page.add_init_script(POINTER)
        game = Compatibility(page, touch, directory)
        if mode == "touch":
            # 预加载和插画库可能各发一次请求，直到玩家重试前都应模拟资源不可用。
            title = url + "art/title.webp"
            page.route(title, lambda r: r.fulfill(status=503, headers={"Cache-Control": "no-store"}, body=""))
            page.goto(url, wait_until="networkidle")
            expect(game.find("[role=alert]")).to_contain_text("无法载入插画 title")
            game.shot("unavailable")
            page.unroute(title)
            with page.expect_event("load"):
                game.click("[data-act=reload]")
            page.wait_for_load_state("networkidle")
        else:
            page.goto(url, wait_until="networkidle")
        expect(page).to_have_title(expected_title)
        expect(game.find("main#game")).to_have_accessible_name(expected_title)
        expect(game.find(".home h1 img")).to_have_attribute("alt", expected_title)
        expect(game.find("html")).to_have_attribute("lang", "zh-CN")
        expect(game.find(".home [data-act=start]")).to_have_text("开始守护")
        if mode == "forecast":
            game.forecast_rotation()
            assert not errors, errors
            print(f"{directory.parent.name} 来袭预告转屏后保留第 10 波通过")
            return
        game.shot("camp")
        game.camp()
        game.click("[data-act=settings]")
        expect(game.find("#panel-title")).to_have_text("声音设置")
        game.shot("settings")
        game.click("#panel .close")
        if touch:
            with context.new_page() as camp, context.new_page() as stale:
                camp.goto(url, wait_until="networkidle")
                stale.goto(url, wait_until="networkidle")
                stale.bring_to_front()
                other = Compatibility(stale, True, directory)
                other.click(".home [data-act=start]")
                expect(other.find("#world")).to_be_visible()
                other.site(0)
                other.click("[data-kind=nut]")
                expect(other.find("#cash")).to_have_text("45")
                page.bring_to_front()
                game.rotate_and_resume(stale, camp)
        print(f"{directory.parent.name} {mode} 中文营地、图鉴、设置与原生帧操作通过")
        page.add_init_script(play.FRAMES)
        page.goto(url, wait_until="networkidle")
        game.shop()
        assert page.evaluate("window.fieldPointer") == mode, "画布未收到预期的可信指针事件"
        game.perfect()
        expect(game.find(".camp-stars")).to_contain_text("3/")
        game.lose()
        expect(game.find("#panel")).to_be_hidden()
        print(f"{directory.parent.name} {mode} 三星全清、失败重试及最高星保持通过")
        assert not errors, errors
    except Exception:
        page.screenshot(path=directory / "failure.png", animations="disabled", scale="css")
        raise
    finally:
        context.close()


def check(engine: str, url: str, output: Path, expected_title: str) -> dict:
    with sync_playwright() as driver:
        browser = getattr(driver, engine).launch(headless=True)
        try:
            drag = "touch" if engine == "chromium" else "mouse"
            print(f"{engine} {browser.version} 无头模式，触屏用例点击用轻触，萤火拖放用 {drag}")
            report = {
                "engine": engine, "version": browser.version, "expectedTitle": expected_title,
                "touchCaseSparkDrag": drag, "cases": {},
            }
            for mode in ("mouse", "touch", "forecast"):
                try:
                    run(browser, url, output / engine, mode, expected_title)
                    report["cases"][mode] = "通过"
                except Exception as error:
                    report["cases"][mode] = str(error) or type(error).__name__
                    print(f"{engine} {mode} 失败 {report['cases'][mode]}", file=sys.stderr)
            return report
        finally:
            browser.close()


def main() -> None:
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
        sys.stderr.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=play.DIST, help="待复制的构建目录，默认 dist")
    parser.add_argument("--expected-title", default="保卫郭郭", help="默认核对%(default)s，复验旧包时显式指定旧名")
    parser.add_argument("--engine", choices=("chromium", *ENGINES), help="单测指定引擎，默认 WebKit 和 Firefox")
    args = parser.parse_args()
    dist = freeze(args.dist.resolve())
    print(f"本地只读副本 {dist.relative_to(play.ROOT)}，胜负用例仅加速 rAF")
    with patch.object(play, "DIST", dist), play.serve_build() as url:
        engines = (args.engine,) if args.engine else ENGINES
        reports = [check(engine, url, dist.parent, args.expected_title) for engine in engines]
    report = dist.parent / (f"results-{args.engine}.json" if args.engine else "results.json")
    report.write_text(json.dumps(reports, ensure_ascii=False, indent=2), encoding="utf-8")
    if any(result != "通过" for report in reports for result in report["cases"].values()):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
