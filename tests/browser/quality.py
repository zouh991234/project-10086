"""用独立 Chromium 上下文验证预览、点名、预告和存储故障。先构建，再运行 python -B tests/browser/quality.py。"""

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit

from campaign import FRAMES, Campaign, stage
from play import DIST, ROOT
from playwright.sync_api import Browser, Route, expect, sync_playwright

OUTPUT = ROOT / "test-results" / "quality"
URL = "http://quality.test/"

# 只提供合成的解锁进度。故障仅作用于本页的游戏存档，不改变读档值或战斗状态。
PROFILE = """
(() => {
  const key = 'project10086.profile';
  if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
    version: 2, taught: true,
    stars: {meadow:1, mill:1, brook:1, hive:1, falls:1, nocturne:1, grotto:1, marsh:1, ruins:1},
    settings: {music:false, sfx:false, musicVolume:.55, sfxVolume:.75}
  }));
  const save = Storage.prototype.setItem;
  Storage.prototype.setItem = function(k, value) {
    if (window.failWrite && k === key) throw new DOMException('测试容量不足', 'QuotaExceededError');
    save.call(this, k, value);
  };
})();
"""

# 在内存中生成与战役回归相同的输入记录。浏览器只接收鼠标、触控和帧时间。
PLANS = """
import { LEVELS } from './src/core/content.ts'
import { campaign } from './tools/campaign-plans.ts'
import { simulate } from './tools/strategies.ts'
const runs = LEVELS.filter(l => ['meadow','falls','sanctum'].includes(l.id)).map(l => {
  const { record, waves, ticks } = simulate(l, campaign[l.id][0])
  return [l.id, { record, last: waves.at(-1).start, ticks }]
})
console.log(JSON.stringify(Object.fromEntries(runs)))
"""

# 从透明前景层读取绿色半透明填充。双桥第 1、3 号位沿行进方向相距 299 个设计像素。
RADIUS = """
canvas => {
  const {width, height} = canvas;
  const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  const vertical = height > width;
  const origin = canvas.getBoundingClientRect();
  const axis = i => {
    const r = document.querySelector('[data-site="' + i + '"]').getBoundingClientRect();
    return vertical ? (r.y - origin.y + r.height / 2) * height / canvas.clientHeight
                    : (r.x - origin.x + r.width / 2) * width / canvas.clientWidth;
  };
  const center = axis(2), scale = Math.abs(center - axis(0)) / 299;
  let radius = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const [r,g,b,a] = [pixels[i], pixels[i+1], pixels[i+2], pixels[i+3]];
    if (a < 48 || a > 58 || r > 24 || g < 125 || g > 155 || b < 80 || b > 108) continue;
    const along = vertical ? Math.floor(i / 4 / width) : (i / 4) % width;
    radius = Math.max(radius, Math.abs(along - center));
  }
  return Math.round(radius / scale);
}
"""


class Quality(Campaign):
    def shot(self, name: str) -> None:
        device = "touch" if self.touch else "mouse"
        self.page.screenshot(path=OUTPUT / f"{device}-{name}.png", animations="disabled", timeout=20000)

    def enter(self, index: int, name: str) -> None:
        self.page.goto(URL, wait_until="networkidle")
        self.focus = None
        self.click("[data-act=levels]")
        self.click(stage(index))
        expect(self.find("#world")).to_be_visible()
        expect(self.find("#location")).to_have_text(name)
        self.page.evaluate("renderStart()")

    def until_tick(self, tick: int) -> None:
        # 不在首尾波自动停帧，改在指定操作前停止。
        reached, _ = self.page.evaluate("n => playUntil([n, 0, 0, 0])", tick)
        assert reached == tick, (reached, tick)

    def sell(self) -> None:
        self.site(2)
        self.click("[data-act=sell]")
        # 确认按钮会替换整个底栏，直接点屏幕坐标，避免定位器先把游戏容器滚到边缘。
        box = self.find("[data-act=sell-now]").bounding_box()
        assert box
        tap = self.page.touchscreen.tap if self.touch else self.page.mouse.click
        tap(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        expect(self.find('[data-site="2"]')).to_have_attribute("aria-label", "3 号空塔位")

    def sell_focus(self) -> None:
        self.enter(0, "晴风草甸")
        self.command({"op": "build", "site": 2, "kind": "pod"})
        expect(self.find("#cash")).to_have_text("90")
        self.site(8)
        expect(self.find("#target-card")).to_contain_text("128/128")
        self.click("#launch")
        self.until_tick(25)
        card = self.find("#target-card")
        expect(card).to_contain_text("/128")
        expect(card).not_to_contain_text("128/128")
        self.shot("focus")
        if self.touch:
            # 开波通知与集火卡各占一半，均不得往上盖住守护点。
            target = card.bounding_box()
            note = self.find("#announcements").bounding_box()
            assert target and note
            assert target["x"] + target["width"] <= note["x"]
            assert abs(target["y"] - note["y"]) < 15
        self.sell()
        expect(card).to_be_hidden()
        self.until_tick(90)
        expect(card).to_be_hidden()
        expect(self.find("#tip")).not_to_contain_text("正在清障")
        expect(self.find("#cash")).to_have_text("157")
        expect(self.find("#charge")).to_have_text("0")
        self.shot("sold")
        self.click("[data-act=pause]")
        self.click("[data-act=retry]")
        expect(self.find("#launch")).to_have_text("开始战斗")

    def preview(self) -> None:
        self.enter(2, "莓溪双桥")
        world = self.find("#world")
        cdp = self.page.context.new_cdp_session(self.page) if self.touch else None
        measured = []
        for tick, kind, radius, price in [(1, "pod", 235, 90), (46, "quill", 280, 120)]:
            self.site(2)
            # 在布阵期等售塔返金动效结束，避免遮住下一座塔的预览。
            self.until_tick(tick)
            expect(self.find("#tip")).to_contain_text("选一种塔")
            assert world.evaluate(RADIUS) == 0, "选空位时不应预设塔种射程"
            self.shot(f"{kind}-empty")
            card = self.find(f"[data-kind={kind}]")
            if cdp:
                box = card.bounding_box()
                assert box
                point = {"x": box["x"] + box["width"] / 2, "y": box["y"] + box["height"] / 2}
                cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [point]})
            else:
                card.hover()
            value = world.evaluate(RADIUS)
            assert abs(value - radius) <= 6, (kind, value, radius)
            expect(self.find("#tip")).to_contain_text("快速单攻" if kind == "pod" else "直线穿透")
            measured.append(value)
            expect(self.find("#cash")).to_have_text("225")
            expect(self.find('[data-site="2"]')).to_have_attribute("aria-label", "3 号空塔位")
            self.shot(f"{kind}-preview")
            if cdp:
                self.page.wait_for_timeout(370)
                cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
                expect(self.find("#cash")).to_have_text("225")
                expect(self.find('[data-site="2"]')).to_have_attribute("aria-label", "3 号空塔位")
                card.tap()
            else:
                card.click()
            expect(self.find("#cash")).to_have_text(str(225 - price))
            self.site(6)  # 距离 245.51，豆荚够不到，棘羽矢能点名。
            if kind == "pod":
                expect(self.find("#announcements")).to_have_text("没有塔能打到这里")
                expect(self.find("#target-card")).to_be_hidden()
                self.sell()
                expect(self.find("#cash")).to_have_text("225")
            else:
                expect(self.find("#target-card")).to_contain_text("185/185")
        if cdp:
            cdp.detach()
        print(f"双桥射程填充半径（设计像素） 豆荚 {measured[0]}，棘羽矢 {measured[1]}")

    def forecast(self, plan: dict) -> None:
        self.enter(9, "星灯古树")
        for action in plan["record"]:
            if action["tick"] >= plan["last"]:
                break
            self.until_tick(action["tick"])
            self.command(action["command"])
        self.until_tick(plan["last"] - 1)
        expect(self.find("#launch")).to_be_visible()
        expect(self.find("#wave")).to_have_text("下波 10 / 10")
        summary = self.find("#mini-wave" if self.touch else "#forecast")
        expect(summary).to_be_visible()
        expect(summary).to_contain_text(re.compile(r"共\s*25\s*只"))
        expect(self.find("#mini-wave .pic")).to_have_count(0)
        self.shot("mixed")
        self.click(".wave-plaque")
        for vertical in (self.touch, not self.touch):
            horizontal = (844, 390) if self.touch else (1366, 768)
            width, height = (390, 844) if vertical else horizontal
            self.page.set_viewport_size({"width": width, "height": height})
            wave = self.find(".forecasts article").last
            expect(wave.locator("h3")).to_contain_text("第 10 波")
            rows = wave.locator("div > span")
            boss = rows.filter(has_text="月冠蛾王")
            expect(boss).to_have_count(1)
            expect(boss).to_contain_text("抵达古树即落败")
            expect(boss.locator("small b")).to_have_text("右路" if vertical else "上路")
            counts = rows.evaluate_all("rows => rows.map(r => r.innerText.match(/×\\s*(\\d+)/)[1])")
            assert sum(map(int, counts)) == 25, counts
            expect(boss).to_contain_text(re.compile(r"月冠蛾王\s*×\s*1(?!\d)"))
            expect(rows.filter(has_text="玻璃螯").locator("b")).to_have_text("左路" if vertical else "下路")
            expect(rows.filter(has_text="飞耳狐").locator("b")).to_have_text("中路")
            boss.scroll_into_view_if_needed()
            expect(boss).to_be_in_viewport(ratio=1)
            self.shot("forecast-portrait" if vertical else "forecast-landscape")

    def warning(self, name: str) -> None:
        warning = self.find("#panel[open] .paper .save-warning[role=alert]")
        expect(warning).to_contain_text("无法保存")
        expect(warning).to_be_visible()
        expect(warning).to_be_in_viewport(ratio=1)
        self.shot(name)
        assert warning.evaluate("""e => {
            const r = e.getBoundingClientRect();
            return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }"""), "存档提示被其他元素遮住"

    def settings(self) -> None:
        self.page.goto(URL, wait_until="networkidle")
        self.click("[data-act=settings]")
        expect(self.find(".save-warning")).to_have_count(0)
        self.page.evaluate("window.failWrite = true")
        self.click("#music-volume")
        expect(self.find('output[for="music-volume"]')).to_have_text("50%")
        self.warning("settings-warning")
        volume = "JSON.parse(localStorage.getItem('project10086.profile')).settings.musicVolume"
        assert self.page.evaluate(volume) == 0.55
        self.page.evaluate("window.failWrite = false")
        self.click("[data-act=toggle-sfx]")
        expect(self.find(".save-warning")).to_have_count(0)
        assert self.page.evaluate(volume) == 0.5

    def crowded_faces(self, plan: dict) -> None:
        self.enter(0, "晴风草甸")
        tap = self.page.touchscreen.tap if self.touch else self.page.mouse.click
        # 鼻尖后是龟、紫绒球。露在外面的龟甲仍可单独点名。两次测试涵盖转向前后。
        probes = [(5140, (251, 145), (245, 161)), (5178, (221, 170), (238, 206))]
        if not self.touch:
            probes = [(5140, (240, 265), (266, 265))]
        cursor = 0
        for tick, face, shell in probes:
            while cursor < len(plan["record"]) and plan["record"][cursor]["tick"] <= tick:
                entry = plan["record"][cursor]
                self.until_tick(entry["tick"])
                self.command(entry["command"])
                cursor += 1
            self.until_tick(tick)
            self.shot(f"crowd-{tick}")
            for point, name in ((face, "暮冠兽"), (shell, "岩甲龟")):
                tap(*point)
                expect(self.find("#target-card")).to_contain_text(name)
                self.page.evaluate("renderStart()")
                tap(*point)
                expect(self.find("#target-card")).to_be_hidden()
                self.page.evaluate("renderStart()")

        for action in plan["record"][cursor:]:
            self.until_tick(action["tick"])
            self.command(action["command"])
        self.until_tick(plan["ticks"])
        expect(self.find(".outcome .earned")).to_have_count(3)

    def boss_and_result(self, plan: dict) -> None:
        self.enter(4, "丹枫瀑布")
        checked = False
        for action in plan["record"]:
            if not checked and action["tick"] > 5340:
                self.until_tick(5340)
                expect(self.find("#threat")).to_contain_text("暮冠兽")
                # 与 aim.test.ts 相同的交叠帧，点击画面上暮冠兽的胸口，重复点取消。
                point = (161, 517) if self.touch else (1076, 412)
                tap = self.page.touchscreen.tap if self.touch else self.page.mouse.click
                tap(*point)
                expect(self.find("#target-card")).to_contain_text("暮冠兽")
                expect(self.find("#threat")).to_have_attribute("aria-pressed","true")
                expect(self.find("#threat")).to_contain_text(re.compile("半血加速|冲刺中"))
                self.page.evaluate("renderStart()")  # 同一时刻重绘，保留准星截图。
                self.shot("boss")
                tap(*point)
                expect(self.find("#target-card")).to_be_hidden()
                self.page.evaluate("renderStart()")
                self.shot("boss-cancel")
                self.click("#threat")
                expect(self.find("#target-card")).to_contain_text("暮冠兽")
                self.click("#target-card")
                expect(self.find("#target-card")).to_be_hidden()
                self.click("#cycle")
                expect(self.find("#target-card")).to_be_visible()
                self.click("#target-card")
                checked = True
            self.until_tick(action["tick"])
            self.command(action["command"])
        assert checked
        self.page.evaluate("window.failWrite = true")
        self.until_tick(plan["ticks"])
        expect(self.find("#panel-title")).to_have_text("守护成功")
        expect(self.find(".outcome .earned")).to_have_count(3)
        self.warning("result-warning")
        assert self.page.evaluate("JSON.parse(localStorage.getItem('project10086.profile')).stars.falls") == 1
        slot = "localStorage.getItem('project10086.run')"
        before = self.page.evaluate(slot)
        assert before and json.loads(before)["levelId"] == "falls"
        self.click("[data-act=retry-save]")
        expect(self.find(".save-warning")).to_be_visible()
        assert self.page.evaluate(slot) == before
        self.page.evaluate("window.failWrite = false")
        if self.touch:
            # 用户没点保存就去下一关时，也应在离开结算页前补存。
            self.click(".outcome [data-act=next]")
            expect(self.find("#location")).to_have_text("蓝伞夜径")
        else:
            self.click("[data-act=retry-save]")
            expect(self.find(".save-warning")).to_have_count(0)
        assert self.page.evaluate("JSON.parse(localStorage.getItem('project10086.profile')).stars.falls") == 3
        assert self.page.evaluate(slot) is None


def run(browser: Browser, dist: Path, plans: dict, touch: bool) -> None:
    # 仅从指定构建目录响应资源请求，不占用端口或连接运行中的服务器。
    def serve(route: Route) -> None:
        path = (dist / (urlsplit(route.request.url).path.lstrip("/") or "index.html")).resolve()
        if route.request.url.startswith(URL) and path.is_relative_to(dist) and path.is_file():
            route.fulfill(path=path)
        else:
            route.abort()

    width, height = (390, 844) if touch else (1366, 768)
    context = browser.new_context(
        viewport={"width": width, "height": height},
        device_scale_factor=2 if touch else 1, has_touch=touch, is_mobile=touch,
    )
    page = context.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(5000)
    page.route("**/*", serve)
    page.add_init_script(FRAMES + PROFILE)
    game = Quality(page, touch)
    try:
        game.sell_focus()
        game.preview()
        game.settings()
        game.crowded_faces(plans["meadow"])
        game.boss_and_result(plans["falls"])
        game.forecast(plans["sanctum"])
        assert not errors, errors
        print(f"{width}×{height} 售塔解除、射程、存档提示、前景鼻尖和龟甲点名、末波预告与旋转通过")
    except Exception:
        try:
            game.shot("failure")
        except Exception as capture_error:
            print(f"失败现场截图未完成，保留原异常 {capture_error}", file=sys.stderr)
        if errors:
            print(errors, file=sys.stderr)
        raise
    finally:
        context.close()


def main() -> None:
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST, help="指定已构建的 Web 目录，默认 dist")
    dist = parser.parse_args().dist.resolve()
    if not (dist / "index.html").is_file():
        raise FileNotFoundError(dist / "index.html")
    plans = json.loads(
        subprocess.check_output(
            ["node", "--import", "tsx", "--input-type=module", "-e", PLANS],
            cwd=ROOT,
            env={**os.environ, "TSX_DISABLE_CACHE": "1"},
        )
    )
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        try:
            print(f"Chromium {browser.version} 无头模式，合成解锁存档、界面操作、受控帧，构建 {dist.name}")
            for touch in (False, True):
                run(browser, dist, plans, touch)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
