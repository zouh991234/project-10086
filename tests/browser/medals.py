"""npm run build 后执行 python -B tests/browser/medals.py。只在两个独立浏览器档中放入前九关各一星。"""

import json
import os
import subprocess
import sys
from urllib.parse import urlsplit

from campaign import FRAMES, Campaign
from play import DIST, ROOT
from playwright.sync_api import Browser, Route, expect, sync_playwright

ORIGIN = "http://medals.test"
OUTPUT = ROOT / "test-results" / "medals"
GALLERY = ".home [data-act=medals]"
WEARING = ".player-card [data-tier=prism]"
EQUIP = "[data-act=medal-equip]"
PLAY = "[data-act=medal-play]"
NAMES = {
    "meadow": "一萤守草甸",
    "falls": "瀑下三响",
    "grotto": "一风三叶",
    "marsh": "一灯五岸",
    "ruins": "星晷余刻",
    "sanctum": "十二秒接星",
}
LEVELS = [
    json.loads(path.read_text(encoding="utf-8"))
    for path in sorted((ROOT / "data/levels").glob("*.json"))
]


def proofs() -> list[dict]:
    script = "import {prismProofs} from './tools/achievement-trials.ts';console.log(JSON.stringify(prismProofs()))"
    runs = json.loads(subprocess.check_output(
        ["node", "--import", "tsx", "--input-type=module", "-e", script],
        cwd=ROOT, env={**os.environ, "TSX_DISABLE_CACHE": "1"},
    ))
    assert [run["levelId"] for run in runs] == list(NAMES)
    for run in runs:
        assert run["id"] == "prism-" + run["levelId"] and run["seed"] == 10086
    return runs


def serve(route: Route) -> None:
    # 不开放端口，构建目录以外的请求（包括账号和同步服务）一律不发出。
    request = route.request
    path = (DIST / (urlsplit(request.url).path.lstrip("/") or "index.html")).resolve()
    if (request.method == "GET" and request.url.startswith(ORIGIN + "/")
            and path.is_relative_to(DIST) and path.is_file()):
        route.fulfill(path=path)
    else:
        route.abort()


def initial_state() -> dict:
    profile = {
        "version": 2, "taught": False,
        "settings": {"music": False, "sfx": False, "musicVolume": 0.55, "sfxVolume": 0.75},
        "stars": {level["id"]: 1 for level in LEVELS[:9]},
    }
    local = [{"name": "project10086.profile", "value": json.dumps(profile)}]
    return {"cookies": [], "origins": [{"origin": ORIGIN, "localStorage": local}]}


class Collector(Campaign):
    def shot(self, label: str) -> None:
        device = "touch" if self.touch else "mouse"
        self.page.screenshot(path=OUTPUT / f"{device}-{label}.png", animations="disabled", timeout=20000)

    def reachable(self, selector: str) -> None:
        button = self.find(selector)
        button.scroll_into_view_if_needed()
        expect(button).to_be_in_viewport(ratio=0.98)
        assert button.evaluate("""e => {
          const r = e.getBoundingClientRect();
          return e.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2));
        }"""), f"{selector} 中心被遮挡"

    def category(self, key: str, count: int) -> None:
        selector = f'.medal-filters [data-filter="{key}"]'
        self.reachable(selector)
        self.click(selector)
        expect(self.find(selector)).to_have_attribute("aria-pressed", "true")
        expect(self.find(".medal-slot")).to_have_count(count)
        expect(self.find(".medal-missing")).to_have_count(0)

    def rack(self, earned: set[str], check_all: bool = False) -> None:
        self.click(GALLERY)
        expect(self.find("#panel-title")).to_contain_text("成就收藏室")
        if check_all:
            for key, count in (("all", 28), ("journey", 8), ("mastery", 9), ("challenge", 5)):
                self.category(key, count)
            total = int(self.find(".medal-tally").inner_text().split("/")[0])
            self.category("earned", total)
            expect(self.find('.medal-slot[data-earned="false"]')).to_have_count(0)
        self.category("prism", 6)
        ids = self.find('.medal-slot[data-earned="true"]').evaluate_all("slots => slots.map(s => s.dataset.medal)")
        assert set(ids) == earned, (ids, earned)

    def detail(self, level: str, earned: bool, equipped: bool = False) -> None:
        detail = self.find(".medal-detail")
        expect(detail).to_have_attribute("data-tier", "prism")
        expect(detail).to_have_attribute("data-earned", str(earned).lower())
        expect(detail.locator("h3")).to_have_text(NAMES[level])
        expect(detail.locator("progress")).to_have_attribute("value", str(int(earned)))
        expect(detail.locator(".medal-verified")).to_have_count(0)
        expect(self.find(PLAY)).to_have_attribute("data-level", level)
        expect(self.find(PLAY)).to_have_attribute("data-track", "prism-" + level)
        self.page.wait_for_function("document.querySelector('.medal-portrait img')?.naturalWidth > 0", polling=50)
        if earned:
            expect(self.find(EQUIP)).to_have_attribute("aria-pressed", str(equipped).lower())
        else:
            expect(self.find(EQUIP)).to_have_count(0)

    def challenge(self, run: dict, earned: set[str]) -> None:
        level = run["levelId"]
        self.rack(earned, check_all=not earned)
        self.click(f'.medal-slot[data-medal="{run["id"]}"]')
        self.detail(level, False)
        self.click(PLAY)
        expect(self.find("#location")).to_have_text(next(item["name"] for item in LEVELS if item["id"] == level))
        expect(self.find("#launch")).to_have_text("开始战斗")
        self.focus = None
        self.page.evaluate("renderStart()")
        watch = self.find("#medal-watch")
        expect(watch).to_be_visible()
        expect(watch).to_have_attribute("data-state", "tracking")
        if level == "meadow":
            expect(watch).to_contain_text("投入 0/720 金 · 点灯 0/1")
        self.check_sites()
        # 暂停在两个演出节点拍照，不追加操作。完成后比对整份复演输入。
        scenes = [(6100, "approach"), (6350, "summoned")] if level == "sanctum" else []
        lamps = [step["tick"] for step in run["record"] if step["command"]["op"] == "light"]
        for entry in run["record"]:
            while scenes and scenes[0][0] <= entry["tick"]:
                target, phase = scenes.pop(0)
                assert self.page.evaluate("n => playUntil([n, 0, 0, 0])", target) == [target, ""]
                self.reachable("#threat.finale")
                assert self.page.evaluate("""() => {
                    const prompt = document.querySelector('#announcements');
                    const watch = document.querySelector('#medal-watch').getBoundingClientRect();
                    const note = prompt.getBoundingClientRect();
                    return prompt.hidden || !note.width || note.top >= watch.bottom || note.bottom <= watch.top;
                }"""), "章末波次通知遮住点灯倒计时"
                expect(self.find("#threat")).to_have_attribute("data-phase", phase)
                percent = int(self.find(".finale-percent").text_content().rstrip("%"))
                assert (percent <= 50) == (phase == "summoned")
                self.shot(f"sanctum-{phase}")
            reached, state = self.page.evaluate("n => playUntil([n, 0, 0, 0])", entry["tick"])
            assert reached == entry["tick"] and not state, (level, entry, reached, state)
            if level == "sanctum" and entry["command"]["op"] == "light" and reached == lamps[-1]:
                expect(watch).to_contain_text("可点另一塔")
            try:
                self.command(entry["command"])
            except Exception as error:
                raise AssertionError(f"{level} 第 {reached} 步操作失败 {entry['command']}") from error
            if entry["command"]["op"] == "light" and level == "sanctum":
                expect(watch).to_contain_text("6 秒后点另一塔" if reached == lamps[0] else "点灯 2/2")
            if level == "meadow" and entry["command"]["op"] == "light":
                expect(watch).to_contain_text("点灯 1/1")
                self.shot("meadow-tracking")
        assert not scenes
        reached, _ = self.page.evaluate("n => playUntil([n, 0, 0, 0])", run["tick"])
        assert reached == run["tick"]
        expect(self.find("#panel-title")).to_have_text("守护成功")
        expect(self.find(".criterion.pass")).to_have_count(3)
        expect(self.find(".prize-strip")).to_be_visible()
        expect(self.find(".medal-recap")).to_have_attribute("data-state", "achieved")
        expect(self.find(".medal-recap")).to_contain_text(NAMES[level])
        self.reachable("[data-act=prizes]")
        self.shot(f"{level}-result")
        self.click("[data-act=prizes]")
        self.detail(level, True)
        self.shot(f"{level}-detail")
        batch = self.find(".prize-batch [data-act=prize-review]")
        if batch.count():
            assert batch.evaluate_all("""buttons => {
              const title = document.querySelector('#panel-title').getBoundingClientRect();
              return buttons.every(button => button.getBoundingClientRect().top >= title.bottom);
            }"""), "收藏室标题遮住本局奖励"
        if level == "sanctum" and self.touch:
            assert batch.count() >= 2
            batch.nth(1).tap()
            expect(batch.nth(1)).to_have_attribute("aria-pressed", "true")
            expect(self.find(".medal-detail h3")).not_to_have_text(NAMES[level])
            batch.first.tap()
            self.detail(level, True)
        self.click(EQUIP)
        expect(self.find(EQUIP)).to_have_attribute("aria-pressed", "true")
        self.click("#panel .close")
        expect(self.find("#panel-title")).to_have_text("守护成功")
        expect(self.find(".outcome.reviewed .stars .earned")).to_have_count(3)
        assert self.find(".outcome .earned").first.evaluate("el => getComputedStyle(el).animationName === 'none'")
        self.click(".outcome [data-act=home]")
        expect(self.find(WEARING)).to_be_visible()
        self.page.reload(wait_until="networkidle")
        expect(self.find(WEARING)).to_be_visible()
        earned.add(run["id"])
        # 只读核对本地待验证记录，连同步号内的操作顺序也须与独立模拟一致。
        album = self.page.evaluate("JSON.parse(localStorage.getItem('project10086.medals'))")
        assert album["equipped"] == run["id"] and set(album["proofs"]) == earned
        assert album["proofs"][run["id"]] == run, f"{level} 保存的对局与输入不同"
        print(f"{NAMES[level]} 三星达成，{reached} 步，{len(run['record'])} 条指令，佩戴后已重载")

    def review(self, earned: set[str]) -> None:
        self.shot("camp")
        slot = '.medal-slot[data-medal="prism-sanctum"]'
        self.rack(earned, check_all=True)
        expect(self.find(".medal-slot[data-equipped=true]")).to_have_count(1)
        expect(self.find(slot)).to_have_attribute("data-equipped", "true")
        self.shot("prism")
        if self.touch:
            for w, h in ((320, 568), (568, 320)):
                self.page.set_viewport_size({"width": w, "height": h})
                self.category("all", 28)
                self.category("prism", 6)
                assert self.find(".medal-gallery .paper").evaluate("p => p.scrollWidth <= p.clientWidth + 1")
                self.reachable(slot)
                self.shot(f"rack-{w}x{h}")
                self.click(slot)
                self.detail("sanctum", True, True)
                self.reachable(EQUIP)
                self.reachable(PLAY)
                self.shot(f"actions-{w}x{h}")
                self.click("[data-act=medal-back]")
                expect(self.find('[data-filter=prism]')).to_have_attribute("aria-pressed", "true")
                self.click("#panel .close")
                self.reachable(GALLERY)
                self.reachable(".home [data-act=guide]")
                self.click(".home [data-act=guide]")
                expect(self.find("#panel-title")).to_have_text("森林图鉴")
                for tab, count in (("towers", 8), ("enemies", 12)):
                    self.reachable(f'[data-tab="{tab}"]')
                    self.click(f'[data-tab="{tab}"]')
                    expect(self.find(".guide .catalog")).to_have_count(count)
                self.shot(f"guide-{w}x{h}")
                self.click("#panel .close")
                self.rack(earned)
            self.page.set_viewport_size({"width": 390, "height": 844})
        self.click(slot)
        self.detail("sanctum", True, True)
        self.click(EQUIP)
        expect(self.find(EQUIP)).to_have_attribute("aria-pressed", "false")
        self.click("#panel .close")
        expect(self.find(GALLERY)).to_be_visible()
        expect(self.find(WEARING)).to_have_count(0)
        self.page.reload(wait_until="networkidle")
        expect(self.find(GALLERY)).to_be_visible()
        expect(self.find(WEARING)).to_have_count(0)
        self.rack(earned)
        expect(self.find(".medal-slot[data-equipped=true]")).to_have_count(0)
        self.click(slot)
        self.detail("sanctum", True)
        self.click(PLAY)
        expect(self.find("#location")).to_have_text("星灯古树")
        expect(self.find("#launch")).to_have_text("开始战斗")


def verify(browser: Browser, runs: list[dict], touch: bool) -> None:
    width, height = (390, 844) if touch else (1366, 768)
    with browser.new_context(
        viewport={"width": width, "height": height}, device_scale_factor=2 if touch else 1,
        has_touch=touch, is_mobile=touch, storage_state=initial_state(), service_workers="block",
    ) as context:
        context.route("**/*", serve)
        errors: list[str] = []
        context.on("weberror", lambda event: errors.append(str(event.error)))
        page = context.new_page()
        page.add_init_script(FRAMES)
        page.set_default_timeout(6000)
        game = Collector(page, touch)
        earned: set[str] = set()
        try:
            page.goto(ORIGIN + "/", wait_until="networkidle")
            expect(game.find(".camp-stars")).to_contain_text("9/30")
            for run in runs:
                game.challenge(run, earned)
            game.review(earned)
            assert not errors, errors
            print(f"{width}×{height} 独立进度，炫彩 {len(earned)}/6，分类、卸下、重载和关卡入口通过")
        except Exception:
            if errors:
                print(errors, file=sys.stderr)
            game.shot("failure")
            raise


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    runs = proofs()
    with sync_playwright() as driver, driver.chromium.launch(headless=True) as browser:
        print(f"Chromium {browser.version}，本地 dist、受控帧，鼠标六关，模拟触屏终章")
        verify(browser, runs, False)
        verify(browser, runs[-1:], True)
