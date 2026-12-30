"""离线试航。npm run build:tide 后运行 python -B experiments/tide-study/play.py。"""

import argparse
from pathlib import Path

from playwright.sync_api import Page, expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
# 用受控帧逐步前进，只通过玩家界面下指令和读取结果。
FRAMES = """
(() => {
  let at = 100, id = 0
  const frames = new Map()
  requestAnimationFrame = callback => {
    frames.set(++id, callback)
    return id
  }
  cancelAnimationFrame = key => frames.delete(key)
  window.sail = ticks => {
    for (let i = 0; i < ticks; i++) {
      if (!frames.size) break
      const queue = [...frames.values()]
      frames.clear()
      for (const callback of queue) callback(at)
      at += 1000 / 30
    }
  }
})()
"""
SIZES = [(1366, 768), (844, 390), (568, 320), (480, 320), (320, 320), (412, 412),
         (320, 568), (375, 667), (390, 844), (768, 1024), (1024, 768)]


class Crossing:
    def __init__(self, page: Page, touch: bool, out: Path):
        self.p = page
        self.touch = touch
        self.out = out
        self.errors = []
        self.p.on("pageerror", lambda failure: self.errors.append(str(failure)))
        self.p.on("request", lambda req: self.errors.append(req.method) if req.url.startswith("http") else None)
        self.p.add_init_script(FRAMES)
        self.p.set_default_timeout(5000)

    def control(self, name: str):
        return self.p.locator(f'[data-act="{name}"]')

    def click(self, name: str):
        b = self.control(name)
        if self.touch:
            b.tap()
        else:
            b.click()

    def advance(self, ticks: int):
        self.p.evaluate("(n) => sail(n)", ticks)
        assert not self.errors, self.errors

    def shape(self):
        bad = self.p.evaluate("""() => {
          const scope = document.querySelector('dialog[open]') || document.body
          return [...scope.querySelectorAll('button')].filter(button => {
            if (button.closest('dialog:not([open])')) return false
            if (!button.clientWidth) return true
            const r = button.getBoundingClientRect()
            const center = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
            return center?.closest('button')!==button || r.width < 32 || r.height < 32 ||
              r.left < -0.5 || r.right > innerWidth+0.5 || r.top < -0.5 || r.bottom > innerHeight+0.5 ||
              button.scrollWidth > button.clientWidth+2
          }).map(e => e.dataset.act)
        }""")
        assert not bad, (self.p.viewport_size, bad)

    def shot(self, name: str):
        size = self.p.viewport_size
        self.p.screenshot(path=self.out / f"{size['width']}x{size['height']}-{name}.png", animations="disabled")

    def open(self, index: Path):
        self.p.goto(index.resolve().as_uri())
        expect(self.control("launch")).to_be_visible()
        assert self.p.evaluate("localStorage.length === 0 && sessionStorage.length === 0")
        self.advance(2)

    def resize(self, w: int, h: int):
        self.p.set_viewport_size({"width": w, "height": h})
        self.p.wait_for_function("""() => {
            const field = document.querySelector('#field')
            return Math.abs(field.width-devicePixelRatio*field.clientWidth)<2 &&
                Math.abs(field.height-devicePixelRatio*field.clientHeight)<2
        }""", polling=30)
        self.advance(3)

    def menu(self):
        for w, h in SIZES:
            self.resize(w, h)
            self.shape()
            orientation = "portrait" if h > w * 1.1 else "landscape"
            expect(self.p.locator("#field")).to_have_attribute("data-orientation", orientation)
            self.shot("short")
            if (w, h) in ((320, 320), (568, 320)):
                box = self.p.locator("#field").bounding_box()
                self.p.touchscreen.tap(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
                expect(self.control("long")).to_have_attribute("aria-pressed", "true")
            else:
                self.click("long")
            self.advance(2)
            expect(self.control("long")).to_have_attribute("aria-pressed", "true")
            self.shape()
            self.shot("long")
            self.click("short")
        self.resize(320, 568)
        self.click("launch")
        self.advance(2)
        self.shape()
        expect(self.p.locator("#field")).to_have_attribute("data-orientation", "portrait")
        self.shot("still-portrait")
        self.click("pause")
        self.click("choose")
        self.resize(390, 844)
        self.click("help")
        self.shape()
        expect(self.p.locator("#paper")).to_contain_text("开闸前")
        self.click("close")
        # 竖屏战场按世界坐标顺时针旋转。轻点中间的浅滩，再点短桥弯道。
        box = self.p.locator("#field").bounding_box()
        # 豆荚的右上炮管紧邻没入水中的长桥。摸到炮管不能当成选桥。
        self.p.touchscreen.tap(box["x"] + 262, box["y"] + 137)
        expect(self.p.locator("#note")).to_contain_text("射程")
        expect(self.control("short")).to_have_attribute("aria-pressed", "true")
        for x, y, action in ((840, 470, "long"), (742, 734, "short")):
            self.p.touchscreen.tap(box["x"]+box["width"]*(1-y/941), box["y"]+box["height"]*x/1672)
            expect(self.control(action)).to_have_attribute("aria-pressed", "true")
        self.p.touchscreen.tap(box["x"]+box["width"]*(1-340/941), box["y"]+box["height"]*470/1672)
        expect(self.p.locator("#note")).to_contain_text("射程")

    def run(self, scenario: str, bridge: str, preset: str, hero: str, cast: float,
            win: bool, *, rotate: bool = False, compare: bool = False):
        self.click(scenario)
        self.click(bridge)
        if scenario == "escort":
            expect(self.p.locator("#ribbon")).to_contain_text("越线扣 5 灯")
        if preset not in self.control("preset").inner_text():
            self.click("preset")
        if hero not in self.control("hero").inner_text():
            self.click("hero")
        expect(self.control("preset")).to_contain_text(preset)
        expect(self.control("hero")).to_contain_text(hero)
        self.advance(2)
        self.click("launch")
        self.advance(1)
        self.shape()
        if rotate:
            box = self.p.locator("#field").bounding_box()
            self.p.touchscreen.tap(box["x"] + box["width"] * (1 - 350/941), box["y"] + box["height"] * 470/1672)
            expect(self.p.locator("#note")).to_contain_text("射程")
            self.click("speed")
            self.advance(45)
            self.click("pause")
            self.advance(180)
            expect(self.p.locator("#time")).to_have_text("3.0")
            self.resize(844, 390)
            self.click("close")
            self.click("speed")
            self.advance(1)
            expect(self.p.locator("#time")).to_have_text("3.0")
        if cast:
            self.advance(round(cast * 30))
            expect(self.p.locator("#time")).to_have_text(f"{cast:.1f}")
            self.click("cast")
            expect(self.control("cast")).to_be_disabled()
            self.advance(3)
            self.shot(f"{scenario}-{bridge}-{cast}")
        self.advance(1300)
        expect(self.p.locator('#title')).to_have_text("信件送达" if win else "信件被退回")
        self.shape()
        if compare:
            expect(self.p.locator(".compare")).to_contain_text("上次同阵")
        if cast:
            expect(self.p.locator(".hero-result")).to_contain_text("金蛋弹退" if hero == "唐王郭" else "摸鱼时间")
            expect(self.p.locator(".contrast")).to_contain_text("不出招")
        if scenario == "relay" and hero == "摸鱼伟" and cast == 8:
            expect(self.p.locator(".hero-result")).to_contain_text("施加减速 4 次")
        if not win:
            wrong = (scenario == "surge" and bridge == "long") or (scenario == "escort" and bridge == "short")
            expect(self.p.locator("#paper .gold")).to_have_attribute("data-act", "reverse" if wrong else "choose")
        elif scenario == "relay" and compare:
            expect(self.p.locator("#paper .gold")).to_have_attribute("data-act", "advance")
        stamp = self.p.locator(".stamp").inner_text().replace("\n", " ")
        print(scenario, bridge, preset, hero, cast, "送达" if win else "退回", stamp)
        self.shot(f"end-{scenario}-{bridge}-{cast}")
        assert not self.errors, self.errors
        if scenario == "surge" and hero == "摸鱼伟":
            if cast == 7.3:
                expect(self.p.locator(".contrast")).to_contain_text("同阵不出招，拦住 23 只，余 5 灯")
                expect(self.p.locator("#paper .tip")).to_contain_text("先不出招")
                expect(self.p.locator("#paper")).not_to_contain_text("试试桥头炮阵")
                assert "余 0 灯 · 拦住 8 只" in stamp
            elif cast == 12.7:
                expect(self.p.locator("#paper .tip")).to_contain_text("暮冠兽")
                expect(self.p.locator("#paper .gold")).to_have_attribute("data-act", "advance")
                assert "余 5 灯 · 拦住 23 只" in stamp
        if scenario == "surge" and cast == 12.7:
            self.click("advance")
            expect(self.control("escort")).to_have_attribute("aria-pressed", "true")
            expect(self.p.locator("#ribbon")).to_contain_text("越线扣 5 灯")
        else:
            self.click("reverse" if win and scenario == "relay" else "choose")
        expect(self.control("launch")).to_be_visible()
        assert self.p.evaluate("localStorage.length === 0 && sessionStorage.length === 0")


def verify(dist: Path, out: Path):
    assert __debug__
    out.mkdir(exist_ok=True, parents=True)
    index = dist / "index.html"
    assert index.is_file() and 'type="module"' not in index.read_text("utf8")
    with sync_playwright() as pw, pw.chromium.launch(
        headless=True, args=["--mute-audio", "--disable-background-networking"]
    ) as browser:
        print("Chromium", browser.version, "无头静音、断网、受控帧")
        for touch in (True, False):
            viewport = {"width": 390, "height": 844} if touch else {"width": 1366, "height": 768}
            with browser.new_context(viewport=viewport, has_touch=touch, offline=True,
                                     reduced_motion="reduce" if touch else "no-preference") as context:
                trial = Crossing(context.new_page(), touch, out)
                trial.open(index)
                if touch:
                    trial.menu()
                    # 同一玩家在短横屏两次都提前减速。已选对阵型时应提示时机，别再推荐同一阵。
                    trial.resize(844, 390)
                    trial.run("surge", "short", "桥头炮阵", "摸鱼伟", 7.3, False)
                    trial.run("surge", "short", "桥头炮阵", "摸鱼伟", 12.7, True)
                    trial.resize(390, 844)
                    trial.run("surge", "short", "桥头炮阵", "唐王郭", 0, True, rotate=True)
                    trial.run("surge", "long", "桥头炮阵", "唐王郭", 0, False, compare=True)
                    trial.resize(390, 844)
                    trial.run("relay", "long", "桥头炮阵", "摸鱼伟", 5, False)
                    trial.run("relay", "long", "桥头炮阵", "摸鱼伟", 8, True)
                    trial.run("relay", "short", "桥头炮阵", "摸鱼伟", 0, True, compare=True)
                else:
                    trial.run("escort", "short", "分岸哨阵", "唐王郭", 0, False)
                    trial.run("escort", "long", "分岸哨阵", "唐王郭", 0, True, compare=True)
                    trial.run("relay", "short", "分岸哨阵", "唐王郭", 8, False)
                    trial.run("relay", "short", "分岸哨阵", "唐王郭", 5, True)
                    trial.run("relay", "long", "分岸哨阵", "唐王郭", 0, True, compare=True)
        print("11 个视口、选桥与换阵、换英雄、暂停转屏、两倍速和 12 局真实战斗完成，未联网，无存档变化")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", default=ROOT / "dist-tide", type=Path)
    parser.add_argument("--out", default=ROOT / "test-results" / "tide-study", type=Path)
    options = parser.parse_args()
    verify(options.dist, options.out)
