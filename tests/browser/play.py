"""通过构建产物实玩晴风草甸。先 npm run build，再 npm run test:e2e。"""

import sys
from collections.abc import Iterator
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import Browser, Page, expect, sync_playwright

from spark_input import SparkInput

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / "dist"
FIRST = '[data-act="stage"][data-index="0"]'


class StaticFiles(SimpleHTTPRequestHandler):
    def copyfile(self, source, outputfile):
        try:
            super().copyfile(source, outputfile)
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            # 重载和关闭页面会取消尚未用到的预读。仍记录具体资源，缺图由页面断言检出。
            print(f"浏览器中止传输 {self.path}", file=sys.stderr)

    def log_request(self, code: int | str = "-", size: int | str = "-") -> None:
        if isinstance(code, int) and code >= 400:
            super().log_request(code, size)


@contextmanager
def serve_build() -> Iterator[str]:
    if not (DIST / "index.html").is_file():
        raise FileNotFoundError("找不到 dist/index.html，请先执行 npm run build")
    handler = partial(StaticFiles, directory=str(DIST))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        worker = Thread(target=server.serve_forever)
        worker.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/"
        finally:
            server.shutdown()
            worker.join()


# 只推进浏览器帧时间，保留应用自己的固定步长、绘制和事件处理。
# 每帧 250 ms，与宿主接收的最大帧间隔一致。动画和声音的实时表现另测。
FRAMES = """
(() => {
  const queue = new Map();
  let id = 0, now = 0;
  window.requestAnimationFrame = callback => {
    queue.set(++id, callback);
    return id;
  };
  window.cancelAnimationFrame = key => queue.delete(key);
  // 拖到塔上后，画布与提示牌须在同一战斗步取样。
  window.renderCurrentFrame = () => {
    for (const key of [...queue.keys()]) {
      const callback = queue.get(key);
      queue.delete(key);
      callback?.(now);
    }
  };
  window.advanceFrames = ([limit, selector, minimum]) => {
    for (let frame = 0; frame <= limit; frame++) {
      if (selector) {
        const node = document.querySelector(selector);
        if (node && (minimum === null || Number(node.textContent) >= minimum)) return;
      }
      if (frame === limit || queue.size === 0) break;
      now += 250;
      window.renderCurrentFrame();
    }
    if (selector) throw Error('未等到 ' + selector + ' ' + (minimum ?? '') +
      '，当前界面 ' + document.querySelector('#game').innerText);
  };
})();
"""


class Meadow:
    def __init__(self, page: Page, touch: bool) -> None:
        self.page = page
        self.touch = touch
        self.find = page.locator
        self.spark = SparkInput(page, touch)

    def click(self, selector: str) -> None:
        control = self.find(selector)
        if self.touch:
            control.tap()
        else:
            control.click()

    def try_unaffordable(self, selector: str, price: int) -> None:
        # Playwright 会等待禁用按钮恢复。直接点按钮中心，核对实际命中、原价和余额。
        control = self.find(selector)
        expect(control).to_be_disabled()
        expect(control).to_contain_text(str(price))
        assert "差" not in (control.get_attribute("aria-label") or "")
        cash = self.find("#cash").inner_text()
        x, y = control.evaluate("""button => {
            const r = button.getBoundingClientRect();
            const x = r.x + r.width / 2, y = r.y + r.height / 2;
            if (!getComputedStyle(button).filter.includes('grayscale(')) throw Error('余额不足时按钮未置灰');
            if (!button.contains(document.elementFromPoint(x, y))) throw Error('灰色按钮中心被遮挡');
            return [x, y];
        }""")
        if self.touch:
            self.page.touchscreen.tap(x, y)
        else:
            self.page.mouse.click(x, y)
        # 立即检查，不能等错误提示自行消失后再判定。
        notice = self.find("#announcements")
        assert not notice.is_visible(), notice.inner_text()
        expect(self.find("#cash")).to_have_text(cash)
        expect(control).to_be_disabled()
        expect(control).not_to_contain_text("差")
        expect(self.find("#tip")).not_to_contain_text("差")

    def site(self, index: int) -> None:
        # 塔位按钮用于键盘和无障碍定位。指针必须经过实际画布的命中判断。
        box = self.find(f'#targets [data-site="{index}"]').bounding_box()
        assert box, f"找不到 {index + 1} 号塔位"
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        if self.touch:
            self.page.touchscreen.tap(x, y)
        else:
            self.page.mouse.click(x, y)

    def light(self, index: int, count: int | None = None) -> None:
        # 回退与迁移用例还会实际打开旧 Web 包。须先识别旧萤火键，不能因新页面尚未加载就走旧操作。
        expect(self.find("#wings")).to_be_visible()
        legacy = self.find('#wings[aria-label="使用萤火"], #wings[aria-label*="选择点灯的塔"]')
        if not legacy.count() or self.find("#spark-drag, #spark-cancel").count():
            self.spark.drop(index, count)
            return
        charge = int(self.find("#charge").inner_text())
        self.site(index)
        button = self.find("#shop [data-act=light]")
        expect(button).to_be_visible()
        if count is not None:
            expect(self.find("#tip")).to_contain_text(f"{count} 座塔")
            if button.locator("b").count():
                expect(button).to_contain_text(f"点灯 · {count} 塔")
                expect(button).to_contain_text("双倍射速 6 秒")
            else:
                expect(self.find("#tip")).to_contain_text("双倍射速")
                expect(button).to_contain_text("6 秒")
        self.click("#shop [data-act=light]")
        expect(self.find("#charge")).to_have_text(str(charge - 1))

    def advance(self, frames: int = 120, *, until: str = "", minimum: int | None = None) -> None:
        self.page.evaluate("args => window.advanceFrames(args)", [frames, until, minimum])

    def retry_and_rotate(self, url: str) -> None:
        # 触屏先用原生帧时间验证资源重试和旋转后的画布命中。
        self.page.route("**/art/title.webp", lambda route: route.abort(), times=1)
        self.page.goto(url, wait_until="networkidle")
        expect(self.find("[role=alert]")).to_contain_text("无法载入插画 title")
        self.click("[data-act=reload]")
        self.page.wait_for_load_state("networkidle")
        self.click("[data-act=start]")
        # 小横屏下实际触摸会被相邻按钮吸附，不能只检查像素中心的 DOM 命中。
        self.page.set_viewport_size({"width": 568, "height": 320})
        self.page.wait_for_function('document.querySelector("#world").width === 568 * devicePixelRatio')
        for index in range(7):
            self.site(index)
            expect(self.find("#tip")).to_contain_text("选一种塔")
            expect(self.find("#build-picker .build-card")).to_have_count(3)
            self.site(index)
            expect(self.find("#build-picker")).to_be_hidden()
            expect(self.find("#tip")).to_contain_text("建塔")
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.page.wait_for_function('document.querySelector("#world").width === 390 * devicePixelRatio')
        self.site(2)
        self.click("[data-kind=pod]")
        expect(self.find("#cash")).to_have_text("90")
        self.page.set_viewport_size({"width": 844, "height": 390})
        self.page.wait_for_function('document.querySelector("#world").width === 844 * devicePixelRatio')
        self.site(8)
        expect(self.find("#target-card")).to_contain_text("128/128")
        self.click("[data-act=speed]")
        self.click("#launch")
        expect(self.find("#charge")).to_have_text("1")
        expect(self.find("#cash")).to_have_text("135")
        self.leave()
        expect(self.find(".home [data-act=start]")).to_contain_text("继续第 1 波")
        self.page.reload(wait_until="networkidle")
        self.click(".home [data-act=start]")
        expect(self.find("#charge")).to_have_text("1")
        expect(self.find("#speed")).to_have_text("2×")
        expect(self.find('[data-site="2"]')).to_have_attribute("aria-label", "3 号豆荚连射 1 级")
        self.click("[data-act=pause]")
        self.click("[data-act=retry]")
        expect(self.find("#cash")).to_have_text("180")
        self.leave()
        self.page.set_viewport_size({"width": 390, "height": 844})
        print("390x844 转 844x390 触屏，资源失败重试、原生帧清障、保存回营和续玩通过")

    def camp(self) -> None:
        expect(self.find(".home [data-act=start]")).to_have_text("开始守护")
        self.click(".home [data-act=guide]")
        expect(self.find(".paper")).to_contain_text("用萤火")
        for tab, entry in (("towers", "霜铃花"), ("enemies", "暮冠兽")):
            self.click(f"[data-tab={tab}]")
            expect(self.find(".paper")).to_contain_text(entry)
        self.click("#panel .close")

        self.click("[data-act=settings]")
        self.click("[data-act=toggle-music]")
        expect(self.find("[data-act=toggle-music]")).to_have_attribute("aria-pressed", "false")
        expect(self.find("[data-act=toggle-sfx]")).to_have_attribute("aria-pressed", "true")
        self.click("[data-act=toggle-sfx]")
        for channel in ("music", "sfx"):
            self.click(f"#{channel}-volume")
            expect(self.find(f'output[for="{channel}-volume"]')).to_have_text("50%")
        self.click(".middle")
        self.page.reload(wait_until="networkidle")
        self.click("[data-act=settings]")
        for channel in ("music", "sfx"):
            expect(self.find(f"[data-act=toggle-{channel}]")).to_have_attribute("aria-pressed", "false")
            expect(self.find(f"#{channel}-volume")).to_have_value("50")
        self.click(".middle")

    def ready(self) -> None:
        expect(self.find("#world")).to_be_visible()
        expect(self.find("#location")).to_have_text("晴风草甸")
        expect(self.find("#cash")).to_have_text("180")
        expect(self.find("#life")).to_have_text("10")
        expect(self.find("#charge")).to_have_text("0")
        expect(self.find("#speed")).to_have_text("1×")
        expect(self.find("#launch")).to_have_text("开始战斗")
        expect(self.find('[data-site][aria-label*="空塔位"]')).to_have_count(7)
        expect(self.find('[data-site][aria-label*="蜜晶"]')).to_have_count(4)
        expect(self.find("#target-card")).to_be_hidden()
        self.advance(1)

    def shop(self) -> None:
        self.click("[data-act=start]")
        self.ready()
        expect(self.find("#build-picker")).to_be_hidden()
        expect(self.find(".build-card:visible")).to_have_count(0)
        self.click(".wave-plaque")
        expect(self.find(".forecasts article")).to_have_count(10)
        expect(self.find(".forecasts article").first).to_contain_text("紫绒球 × 6")
        expect(self.find(".forecasts article").last).to_contain_text("暮冠兽 × 1")
        self.click("#panel .close")
        self.click("#wings")
        expect(self.find("#announcements")).to_contain_text("打碎后获得萤火")
        self.site(8)
        expect(self.find("#announcements")).to_have_text("没有塔能打到这里")
        self.site(2)
        self.click("[data-kind=pod]")
        expect(self.find("#cash")).to_have_text("90")
        self.site(2)
        self.click("[data-act=upgrade]")
        expect(self.find("#cash")).to_have_text("10")
        self.try_unaffordable("[data-act=upgrade]", 125)
        expect(self.find(".tower-name")).to_contain_text("2 级")
        self.click("[data-act=sell]")
        expect(self.find(".sell-prompt")).to_contain_text("收回 170 金")
        self.click("[data-act=cancel-sell]")
        expect(self.find(".tower-name")).to_contain_text("2 级")
        self.click("[data-act=sell]")
        self.click("[data-act=sell-now]")
        expect(self.find("#cash")).to_have_text("180")
        self.site(2)
        self.click("[data-kind=pod]")
        self.site(0)
        expect(self.find("#build-picker [data-kind=pod]")).to_be_enabled()
        self.try_unaffordable("[data-kind=nut]", 135)
        expect(self.find('[data-site="0"]')).to_have_attribute("aria-label", "1 号空塔位")
        self.site(8)
        expect(self.find("#target-card")).to_contain_text("128/128")
        expect(self.find("#build-picker")).to_be_hidden()
        self.site(8)
        self.site(0)
        expect(self.find("#build-picker")).to_be_visible()
        self.click("#launch")
        expect(self.find("#build-picker")).to_be_hidden()
        self.site(2)
        self.click("[data-act=sell]")
        expect(self.find(".sell-prompt")).to_contain_text("收回 67 金")
        self.click("[data-act=sell-now]")
        expect(self.find("#cash")).to_have_text("157")
        self.click("[data-act=pause]")
        self.click("[data-act=retry]")
        self.leave()

    def leave(self) -> None:
        self.click("[data-act=pause]")
        self.click(".menu-row [data-act=home]")
        expect(self.find("#field")).to_be_hidden()
        expect(self.find("#targets button")).to_have_count(0)

    def select(self, stars: int) -> None:
        self.click("[data-act=levels]")
        expect(self.find(FIRST)).to_contain_text("晴风草甸")
        expect(self.find(f"{FIRST} .earned")).to_have_count(stars)
        self.click(FIRST)
        self.ready()

    def purchase(self, site: int, *costs: int, build: str | None = None) -> None:
        # 金币到账后再操作，逐笔核对建造和升级余额。
        for cost in costs:
            self.advance(until="#cash", minimum=cost)
            cash = int(self.find("#cash").inner_text())
            self.site(site)
            if build:
                self.click(f"[data-kind={build}]")
                build = None
            else:
                grade = int(self.find(".tower-name small").text_content().split()[0])
                self.click("[data-act=upgrade]")
                expect(self.find(".tower-name")).to_contain_text(f"{grade + 1} 级")
                if grade == 2:
                    expect(self.find("[data-act=upgrade]")).to_have_js_property("disabled", True)
                self.click("[data-act=deselect]")
            expect(self.find("#cash")).to_have_text(str(cash - cost))

    def perfect(self) -> None:
        self.select(0)
        self.purchase(2, 90, build="pod")
        self.site(3)
        self.click("[data-kind=pod]")
        expect(self.find("#cash")).to_have_text("0")
        self.site(8)
        target = self.find("#target-card")
        expect(target).to_contain_text("128/128")
        self.site(8)
        expect(target).to_be_hidden()
        self.site(8)
        self.click("#launch")
        self.advance(5)
        hp = target.inner_text()
        assert "128/128" not in hp and "/128" in hp, hp
        self.click("[data-act=pause]")
        self.advance(32)
        expect(target).to_have_text(hp)
        expect(self.find("#cash")).to_have_text("0")
        self.click(".middle")
        self.click("[data-act=speed]")
        expect(self.find("#speed")).to_have_text("2×")
        self.advance(5)  # 恢复首帧不计时，随后四帧在两倍速下推进两秒。
        expect(target).to_be_hidden()
        expect(self.find("#cash")).to_have_text("45")
        expect(self.find("#charge")).to_have_text("1")
        expect(self.find('[data-site="8"]')).to_have_attribute("aria-label", "9 号空塔位")
        self.light(2, count=2)
        expect(self.find("#charge")).to_have_text("0")

        # 首关优先清障。按玩家看到的余额和目标决定下一次点击。
        self.site(9)
        self.purchase(2, 80)
        self.purchase(0, 90, build="pod")
        self.site(7)
        self.purchase(4, 90, build="pod")
        self.site(10)
        self.purchase(3, 80)
        self.purchase(8, 135, 110, 165, build="nut")
        self.purchase(2, 125)
        self.purchase(3, 125)
        self.purchase(9, 110, 85, build="bell")
        self.purchase(1, 135, 110, 165, build="nut")
        self.win(3)
        expect(self.find(".results")).to_contain_text("4/4")
        self.click(".menu-row [data-act=home]")
        self.page.reload(wait_until="networkidle")

    def lower_score(self) -> None:
        self.select(3)
        self.purchase(2, 90, 80, build="pod")
        self.click("#launch")
        self.click("[data-act=speed]")
        self.purchase(2, 125)
        self.purchase(3, 135, 110, 165, build="nut")
        self.purchase(1, 135, 110, 165, build="nut")
        self.purchase(4, 90, 80, 125, build="pod")
        self.win(2)
        expect(self.find(".results")).to_contain_text("0/4")
        self.click(".outcome [data-act=retry]")
        self.ready()
        self.leave()
        self.page.reload(wait_until="networkidle")

    def win(self, stars: int) -> None:
        self.advance(until="#threat:not([hidden])")
        expect(self.find("#wave")).to_have_text("第 10 / 10 波")
        expect(self.find("#threat")).to_contain_text("暮冠兽")
        self.advance(until=".outcome")
        expect(self.find("#panel-title")).to_have_text("守护成功")
        expect(self.find(".outcome .earned")).to_have_count(stars)
        expect(self.find(".criterion.pass")).to_have_count(stars)
        expect(self.find(".results")).to_contain_text("10/10")

    def lose(self) -> None:
        self.select(3)
        self.click("#launch")
        self.click("[data-act=speed]")
        self.advance(until="#launch:not([hidden])")
        expect(self.find("#life")).to_have_text("4")
        self.click("#launch")
        expect(self.find("#wave")).to_have_text("第 2 / 10 波")
        self.advance(until=".outcome")
        expect(self.find("#panel-title")).to_have_text("星灯熄灭了")
        expect(self.find(".outcome.lost")).to_contain_text("坚持到第 2 波")
        expect(self.find("#life")).to_have_text("0")
        self.click("[data-act=retry]")
        self.ready()
        self.click("[data-act=pause]")
        self.click("[data-act=retry]")
        self.ready()
        self.leave()
        self.page.reload(wait_until="networkidle")
        self.select(3)
        self.leave()

    def broken_saves(self) -> None:
        # 只在隔离的测试站点注入故障样本，修改设置后原档仍须逐字保留。
        for raw in ("{", '{"version":999,"stars":{}}'):
            self.page.evaluate("v => localStorage.setItem('project10086.profile', v)", raw)
            self.page.reload(wait_until="networkidle")
            expect(self.find("#announcements")).to_contain_text("已保留原档")
            self.click("[data-act=settings]")
            self.click("[data-act=toggle-music]")
            self.click(".middle")
            assert self.page.evaluate("localStorage.getItem('project10086.profile')") == raw


def run(browser: Browser, url: str, *, touch: bool) -> None:
    width, height = (390, 844) if touch else (1366, 768)
    label = f"{width}x{height}-{'touch' if touch else 'mouse'}"
    context = browser.new_context(
        viewport={"width": width, "height": height},
        device_scale_factor=2 if touch else 1, has_touch=touch, is_mobile=touch,
    )
    page = context.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(5000)
    game = Meadow(page, touch)
    try:
        if touch:
            game.retry_and_rotate(url)
        page.add_init_script(FRAMES)
        page.goto(url, wait_until="networkidle")
        game.camp()
        game.shop()
        game.perfect()
        if not touch:
            game.lower_score()
        game.lose()
        game.broken_saves()
        assert not errors, errors
        result = "三星通关" if touch else "三星通关后两星重玩"
        print(f"{label} 晴风草甸{result}、失败重试、最高星和坏档保护通过")
    except Exception:
        page.screenshot(path=ROOT / "test-results" / "browser" / f"{label}.png")
        raise
    finally:
        context.close()


def main() -> None:
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    with serve_build() as url, sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        try:
            print(f"Chromium {browser.version} 无头模式，dist，控制 rAF 加速，战斗通过界面操作")
            run(browser, url, touch=False)
            run(browser, url, touch=True)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
