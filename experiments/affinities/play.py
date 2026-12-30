"""独立包的离线验收。只用一个静音无头 Chromium，使用临时上下文和原生点击/触摸。"""

import argparse
import json
from pathlib import Path

from playwright.sync_api import Browser, Page, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "test-results" / "rc090" / "affinities"
ENTRY = ROOT / "dist-lab" / "index.html"

# 和正式回归相同，只接管绘制时钟。没有暴露战斗状态、改写模拟或绕过按钮。
FRAMES = """
(() => {
  let now = 0, id = 0;
  const next = new Map();
  window.requestAnimationFrame = callback => { next.set(++id, callback); return id };
  window.cancelAnimationFrame = key => next.delete(key);
  window.framesForTest = (steps, until, milliseconds = 100) => {
    for (let i = 0; i < steps; i++) {
      if (until && document.querySelector(until)) return;
      now += milliseconds;
      const batch = [...next.values()];
      next.clear();
      for (const callback of batch) callback(now);
    }
  };
})();
"""


def picture(page: Page, name: str):
    page.screenshot(path=OUT / f"{name}.png", animations="disabled", scale="css")


def advance(page: Page, count: int, until: str = ""):
    page.evaluate("([n, selector]) => window.framesForTest(n, selector)", [count, until])


def open_game(browser: Browser, width: int, height: int, touch: bool, *, real=False):
    context = browser.new_context(
        viewport={"width": width, "height": height},
        has_touch=touch,
        is_mobile=touch,
        device_scale_factor=2 if touch else 1,
        reduced_motion="reduce" if touch else "no-preference",
        offline=True,
        service_workers="block",
    )
    page = context.new_page()
    if not real:
        page.add_init_script(FRAMES)
    page.set_default_timeout(3500)
    issues = []
    page.on("pageerror", lambda error: issues.append(str(error)))
    page.on("request", lambda request: issues.append(request.url) if not request.url.startswith("file:") else None)
    page.on("requestfailed", lambda request: issues.append(request.url))
    page.goto(ENTRY.as_uri())
    page.locator("#game").wait_for(state="visible")
    if not real:
        advance(page, 1)
    assert not issues, issues
    return page, issues


def check_layout(page: Page, label: str):
    issues = page.evaluate("""
      () => {
        const errors = [];
        const inside = (r) => r.x >= -1 && r.y >= -1 && r.right <= innerWidth+1 && r.bottom <= innerHeight+1;
        const panel = document.querySelector('#sheet[open]');
        const nodes = panel ? panel.querySelectorAll('button') :
          document.querySelectorAll('button[data-site],button[data-do],button[data-build]');
        for (const element of nodes) {
          if (!element.offsetWidth || (panel === null && element.closest('dialog'))) continue;
          const r = element.getBoundingClientRect();
          const p = r.x + r.width / 2, q = r.y + r.height / 2;
          const name = element.getAttribute('aria-label') || element.innerText;
          if (element.scrollWidth > element.clientWidth + 2) errors.push('挤字 ' + name);
          if (panel) continue;
          if (!inside(r)) errors.push('越界 ' + name);
          if (element.closest('#field') && !document.querySelector('#picker').hidden) continue;
          if (element.disabled) continue;
          if (!element.contains(document.elementFromPoint(p,q))) errors.push('遮挡 ' + name);
        }
        if (panel && panel.scrollWidth > panel.clientWidth + 2) errors.push('弹层横向溢出');
        if (panel && innerHeight >= 320 && (innerHeight >= 560 || innerWidth >= 550)) {
          const boundary = panel.getBoundingClientRect();
          for (const button of panel.querySelectorAll('.actions button')) {
            const r = button.getBoundingClientRect();
            if (r.bottom > boundary.bottom - 3 || r.top < boundary.top) errors.push('操作被裁切 ' + button.innerText);
          }
        }
        return errors;
      }
    """)
    if issues:
        picture(page, f"layout-{label}")
        raise AssertionError((label, issues))


def deploy(page: Page, formation: str, *, touch=False, classic=False):
    press = page.tap if touch else page.click
    press("#rule")
    if classic:
        press('[data-mode="classic"]')
    press(f'[data-preset="{formation}"]')
    press('[data-do="apply"]')
    assert page.inner_text("#gold") == "0"
    assert ("豆荚" if formation == "after" else "电萤") in page.get_attribute('[data-site="3"]', "aria-label")


def play_wave(page: Page, number: int, *, touch=False):
    press = page.tap if touch else page.click
    assert page.inner_text("#action") == f"开第 {number} 波"
    press("#action")
    assert not page.locator("dialog").is_visible()
    advance(page, 320)
    if number < 3:
        assert page.inner_text("#action") == f"开第 {number+1} 波", page.inner_text("body")
    else:
        assert page.locator('[data-panel="result"][open]').is_visible(), page.inner_text("body")


def place(page: Page, site: int, kind: str, touch=False):
    press = page.tap if touch else page.click
    press(f'[data-site="{site-1}"]')
    press(f'[data-build="{kind}"]')
    assert "空位" not in page.get_attribute(f'[data-site="{site-1}"]', "aria-label")


def swap_four(page: Page, kind: str, touch=False):
    press = page.tap if touch else page.click
    press('[data-site="3"]')
    press('[data-do="ask-sell"]')
    press('[data-do="sell"]')
    place(page, 4, kind, touch)


def desktop(browser: Browser):
    page, issues = open_game(browser, 1280, 720, False)
    try:
        check_layout(page, "wide")
        picture(page, "wide")
        page.click('[data-site="2"]')
        page.hover('[data-build="volt"]')
        page.mouse.down()
        page.wait_for_timeout(390)
        page.mouse.up()
        assert page.inner_text("#gold") == "300"
        assert "地空" in page.inner_text("#advice")
        check_layout(page, "picker")
        picture(page, "range")
        page.click('[data-build="volt"]')
        assert page.inner_text("#gold") == "200"
        page.click('[data-site="2"]')
        page.click('[data-do="ask-sell"]')
        page.click('[data-do="keep"]')
        assert page.inner_text("#gold") == "200"
        page.click('[data-do="ask-sell"]')
        page.click('[data-do="sell"]')
        assert page.inner_text("#gold") == "300"
        deploy(page, "before")
        page.click("#wave")
        page.click('[data-wave="2"]')
        page.click('[data-foe="medic"]')
        assert "32 → 8" in page.inner_text("dialog") and "打不到" in page.inner_text("dialog")
        check_layout(page, "forecast")
        picture(page, "forecast")
        page.keyboard.press("Escape")
        page.click("#action")
        page.evaluate("window.framesForTest(2, '', 34)")
        page.click('[data-enemy="1"]')
        assert page.get_attribute("#mark", "data-state") == "waiting"
        picture(page, "early-focus")
        page.click("#pause")
        frozen = page.get_attribute('[data-enemy="1"]', "style")
        advance(page, 80)
        assert page.get_attribute('[data-enemy="1"]', "style") == frozen
        page.click('[data-do="close"].gold')
        advance(page, 40, '#mark[data-state="active"]')
        assert page.get_attribute("#mark", "data-state") == "active"
        page.click("#mark")
        advance(page, 300)
        assert page.inner_text("#gold") == "47"
        assert "4 号换豆荚" in page.inner_text("#advice")
        page.click("#action")
        advance(page, 57)
        picture(page, "mixed")
        advance(page, 250)
        assert page.inner_text("#hearts") == "2"
        assert page.inner_text("#gold") == "94"
        play_wave(page, 3)
        assert page.inner_text("#heading") == "星灯熄灭"
        assert "旧规则 剩 5 灯" in page.inner_text(".comparison")
        picture(page, "loss")
        page.click('[data-do="other"]')
        assert page.inner_text("#mode-label") == "旧规则"
        for wave in range(1, 4):
            play_wave(page, wave)
        assert page.inner_text("#hearts") == "5"
        assert "拦下 26 只" in page.inner_text(".tally")
        page.click('[data-do="other"]')
        play_wave(page, 1)
        play_wave(page, 2)
        swap_four(page, "pod")
        assert page.inner_text("#gold") == "69"
        play_wave(page, 3)
        assert page.inner_text("#heading") == "守住星灯"
        assert page.inner_text("#hearts") == "2" and "拦下 23 只" in page.inner_text(".tally")
        picture(page, "rescue")
        page.click('[data-do="again"]')
        play_wave(page, 1)
        swap_four(page, "pod")
        assert page.inner_text("#gold") == "22"
        play_wave(page, 2)
        play_wave(page, 3)
        assert page.inner_text("#hearts") == "5" and "拦下 26 只" in page.inner_text(".tally")
        assert not issues, issues
    finally:
        page.context.close()


def touch_game(browser: Browser):
    page, issues = open_game(browser, 390, 844, True)
    try:
        check_layout(page, "portrait")
        picture(page, "portrait")
        page.tap("#rule")
        page.tap('[data-preset="after"]')
        check_layout(page, "rules")
        picture(page, "lineup")
        page.tap('[data-do="apply"]')
        page.tap("#speed")
        assert page.inner_text("#speed") == "2×"
        play_wave(page, 1, touch=True)
        page.tap("#action")
        advance(page, 8)
        # 透明热区会交叠。按玩家所见的精灵中心落指，核对实际认到的目标。
        medic = page.locator('[data-kind="medic"]').first.bounding_box()
        assert medic
        page.touchscreen.tap(medic["x"] + medic["width"] / 2, medic["y"] + medic["height"] / 2)
        assert page.get_attribute("#mark", "data-state") == "waiting"
        assert "露珠医" in page.inner_text("#mark")
        page.tap("#mark")
        advance(page, 24)
        picture(page, "portrait-fight")
        advance(page, 180)
        play_wave(page, 3, touch=True)
        assert page.inner_text("#hearts") == "5"
        assert "拦下 26 只" in page.inner_text(".tally")
        picture(page, "win")
        page.tap('[data-do="again"]')
        assert page.inner_text("#speed") == "1×" and page.inner_text("#gold") == "0"
        page.tap("#pause")
        page.tap('[data-do="reset"]')
        for site in (2, 3, 4):
            place(page, site, "nut", True)
        play_wave(page, 1, touch=True)
        page.tap("#action")
        assert "没有塔能打" in page.inner_text("dialog") and "4 号换豆荚" in page.inner_text("dialog")
        picture(page, "blocked")
        page.tap('[data-do="close"].green')
        swap_four(page, "pod", True)
        assert page.inner_text("#gold") == "22"
        play_wave(page, 2, touch=True)
        assert page.inner_text("#gold") == "96" and page.inner_text("#hearts") == "5"
        page.tap('[data-site="3"]')
        page.tap('[data-do="upgrade"]')
        assert page.inner_text("#gold") == "6"
        play_wave(page, 3, touch=True)
        assert page.inner_text("#hearts") == "5" and "拦下 26 只" in page.inner_text(".tally")
        assert not issues, issues
    finally:
        page.context.close()


def screens(browser: Browser):
    page, issues = open_game(browser, 320, 568, True)
    try:
        for width, height in [(320, 568), (568, 320), (640, 360), (768, 768), (844, 390), (1024, 768), (1600, 720)]:
            page.set_viewport_size({"width": width, "height": height})
            page.wait_for_timeout(100)
            advance(page, 3)
            label = f"{width}x{height}"
            check_layout(page, label)
            for site in range(6):
                page.tap(f'[data-site="{site}"]')
                assert page.locator('#picker button:visible').count() == 4
                check_layout(page, f"{label}-site{site}")
                if site == 3 and width in (320, 568):
                    picture(page, f"picker-{label}")
                page.keyboard.press("Escape")
            page.tap("#wave")
            page.tap('[data-wave="3"]')
            check_layout(page, f"{label}-forecast")
            if width in (320, 568):
                picture(page, f"forecast-{label}")
            page.keyboard.press("Escape")
            page.tap("#rule")
            check_layout(page, f"{label}-rules")
            if width in (320, 568):
                picture(page, f"rules-{label}")
            page.keyboard.press("Escape")
            place(page, 4, "pod", True)
            page.tap('[data-site="3"]')
            check_layout(page, f"{label}-manage")
            page.tap('[data-do="ask-sell"]')
            check_layout(page, f"{label}-sell")
            page.tap('[data-do="sell"]')
            assert page.inner_text("#gold") == "300"
        assert not issues, issues
    finally:
        page.context.close()


def realtime(browser: Browser):
    page, issues = open_game(browser, 960, 540, False, real=True)
    try:
        deploy(page, "after")
        page.click("#speed")
        page.click("#action")
        page.locator('[data-kind="turtle"]').first.wait_for()
        page.click("#pause")
        assert page.locator("dialog[open]").is_visible()
        assert not issues, issues
    finally:
        page.context.close()


def recovery(browser: Browser):
    page, issues = open_game(browser, 568, 320, True)
    try:
        page.tap("#rule")
        page.tap('[data-do="hero"]')
        page.tap('[data-do="apply"]')
        assert "唐王郭" in page.inner_text("#team-label")
        for site in (2, 3, 4):
            place(page, site, "nut", True)
        play_wave(page, 1, touch=True)
        page.tap("#action")
        check_layout(page, "force-landscape")
        assert "没有塔能打" in page.inner_text("dialog")
        page.tap('[data-do="force"]')
        advance(page, 13)
        page.keyboard.press("q")
        page.keyboard.press("q")
        assert "露珠医" in page.inner_text("#mark")
        assert page.get_attribute("#mark", "data-state") == "blocked"
        page.keyboard.press("c")
        page.keyboard.press("v")
        assert "来袭预告" in page.inner_text("#heading")
        page.keyboard.press("Escape")
        advance(page, 300)
        assert page.inner_text("#hearts") == "1"
        page.tap("#action")
        page.tap('[data-do="force"]')
        advance(page, 300)
        assert page.inner_text("#heading") == "星灯熄灭"
        picture(page, "short-loss")
        check_layout(page, "result-landscape")
        page.set_viewport_size({"width": 320, "height": 568})
        page.wait_for_timeout(110)
        check_layout(page, "result-narrow")
        page.tap('[data-do="reset"]')
        assert page.inner_text("#gold") == "300"
        assert page.inner_text("#hearts") == "5"
        page.tap("#rule")
        page.tap('[data-do="hero"]')
        page.tap('[data-do="apply"]')
        assert "纯塔" in page.inner_text("#team-label")
        for site, kind in ((3, "nut"), (4, "pod"), (5, "pod")):
            place(page, site, kind, True)
        play_wave(page, 1, touch=True)
        play_wave(page, 2, touch=True)
        assert page.inner_text("#gold") == "121"
        page.tap('[data-site="3"]')
        page.tap('[data-do="upgrade"]')
        assert page.inner_text("#gold") == "31"
        picture(page, "pure-physical")
        play_wave(page, 3, touch=True)
        assert page.inner_text("#hearts") == "5" and "拦下 26 只" in page.inner_text(".tally")
        assert not issues, issues
    finally:
        page.context.close()


def run():
    assert ENTRY.is_file(), "请先执行 npm run build:lab 或用 --dist 指定实验包路径"
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as driver:
        browser = driver.chromium.launch(headless=True, args=["--mute-audio", "--disable-background-networking"])
        try:
            checks = []
            for test in (desktop, touch_game, screens, recovery, realtime):
                test(browser)
                checks.append(test.__name__)
                print(f"PASS {test.__name__}", flush=True)
            report = {"chromium": browser.version, "offline": True, "checks": checks}
            (OUT / "browser.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
        finally:
            browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ENTRY.parent)
    ENTRY = parser.parse_args().dist.resolve(strict=True) / "index.html"
    run()
