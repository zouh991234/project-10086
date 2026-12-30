"""npm run build:editor 后运行 python tests/browser/editor.py，可用 --dist 指定独立构建目录。"""

import argparse
import json
import sys
from copy import deepcopy
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from play import FRAMES, ROOT, StaticFiles
from playwright.sync_api import Browser, Page, expect, sync_playwright
from spark_input import SparkInput

OUTPUT = ROOT / "test-results" / "editor"
DATA = ROOT / "data"
LEVELS = [json.loads(path.read_text(encoding="utf-8-sig")) for path in sorted((DATA / "levels").glob("*.json"))]
TOWERS = json.loads((DATA / "towers.json").read_text(encoding="utf-8-sig"))

# 直接核对画布与同名 WebP 的采样像素。允许路标、塔位等覆盖部分原图。
TERRAIN = """
async (canvas, name) => {
  const image = new Image();
  image.src = './art/' + name + '.webp';
  await image.decode();
  const {width, height} = canvas;
  const copy = document.createElement('canvas');
  copy.width = width;
  copy.height = height;
  const ref = copy.getContext('2d');
  ref.drawImage(image, 0, 0, width, height);
  const pixels = ctx => new Uint32Array(ctx.getImageData(0, 0, width, height).data.buffer);
  const original = pixels(ref), actual = pixels(canvas.getContext('2d'));
  let matched = 0, samples = 0;
  for (let i = 0; i < original.length; i += 997) {
    if (original[i] === actual[i]) matched++;
    samples++;
  }
  if (matched < samples / 2) throw Error(name + ' 底图与画布不符，匹配率 ' + matched / samples);
}
"""


def export_level(page: Page, *, acknowledge: bool = True) -> dict:
    with page.expect_download() as download:
        page.locator("#export").click()
    data = json.loads(download.value.path().read_text(encoding="utf-8"))
    assert download.value.suggested_filename == data["id"] + ".json"
    expect(page.locator("#status")).to_contain_text("已发起下载")
    if acknowledge and page.locator("#dirty").is_visible():
        page.get_by_role("button", name="已确认保存").click()
        expect(page.locator("#dirty")).to_be_hidden()
    return data


def open_level(page: Page, index: int) -> None:
    level = LEVELS[index]
    page.locator("#open").select_option(str(index))
    expect(page.locator("#title")).to_have_text(level["name"])
    expect(page.locator("#status")).to_contain_text("校验通过")
    expect(page.locator("#layers input:checked")).to_have_count(3)
    expect(page.get_by_label("选择路线")).to_have_value("0")
    expect(page.get_by_label("选择节点", exact=True)).to_have_value("0")
    expect(page.locator("#chart button")).to_have_count(len(level["waves"]))
    expect(page.locator("#chart button").first).to_have_attribute("aria-pressed", "true")
    page.locator("#map").evaluate(TERRAIN, level["map"])
    colors = page.locator("#legend i").evaluate_all(
        "items => items.map(i => [i.className, getComputedStyle(i).backgroundColor])"
    )
    kinds = {g["kind"] for wave in level["waves"] for g in wave["groups"]}
    assert set(dict(colors)) == kinds
    assert len({color for _, color in colors} - {"rgba(0, 0, 0, 0)"}) == len(kinds)
    assert page.evaluate("document.documentElement.scrollWidth === innerWidth")


def press_site(page: Page, site: dict, touch: bool = False) -> None:
    canvas = page.locator("#map")
    box = canvas.bounding_box()
    press = canvas.tap if touch else canvas.click
    press(position={"x": site["x"] * box["width"] / 1672, "y": site["y"] * box["height"] / 941})


def trial(page: Page, level: dict, *, touch=False) -> None:
    def press(control):
        if touch:
            control.tap()
        else:
            control.click()

    press(page.locator("#chart button").last)
    press(page.get_by_role("button", name="试跑本波"))
    expect(page.locator("#playback h2")).to_contain_text(f"第 {len(level['waves'])} 波")
    expect(page.locator(".tower")).to_have_count(len(level["available"]))
    gold = page.locator(".stats b").nth(1)
    expect(gold).to_have_text(str(level["gold"]))
    first = TOWERS[level["available"][0]]
    expect(page.locator(".tower").first).to_contain_text(first["name"])
    press(page.locator(".tower").first)
    site = next(s for s in level["sites"] if "crystal" not in s)
    press_site(page, site, touch)
    page.evaluate("advanceFrames([1])")
    expect(gold).to_have_text(str(level["gold"] - first["ranks"][0]["cost"]))
    page.evaluate("advanceFrames([12])")
    press(page.get_by_role("button", name="暂停"))
    counter = page.locator(".counter")
    stopped = counter.inner_text()
    assert stopped != "0.0 秒"
    page.evaluate("advanceFrames([10])")
    expect(counter).to_have_text(stopped)
    label = f"{page.viewport_size['width']}-{level['id']}"
    page.screenshot(path=OUTPUT / f"{label}-trial.png", full_page=True)
    press(page.get_by_role("button", name="重新试跑"))
    expect(gold).to_have_text(str(level["gold"]))
    expect(counter).to_have_text("0.0 秒")
    press(page.locator("#exit"))
    page.evaluate("advanceFrames([10])")
    expect(page.locator("#playback")).to_be_hidden()
    expect(page.locator("#chart button").last).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#dirty")).to_be_hidden()


def edit(page: Page, index: int) -> None:
    level = LEVELS[index]
    open_level(page, index)
    page.screenshot(path=OUTPUT / f"{index + 1:02}-{level['id']}-map.png")
    last = len(level["paths"]) - 1
    page.get_by_label("选择路线").select_option(str(last))
    x = page.locator(f'[data-key="paths[{last}][0].x"]')
    expect(x).to_have_value(str(level["paths"][last][0]["x"]))
    x.fill("-1")
    expect(page.locator("#trial")).to_be_disabled()
    expect(page.locator("#export")).to_be_disabled()
    page.locator("#undo").click()
    site = next(i for i, spot in enumerate(level["sites"]) if "crystal" not in spot)
    page.get_by_label("选择塔位或蜜晶").select_option(str(site))
    expect(page.get_by_label("预览塔种")).to_have_value("0")
    expect(page.get_by_label("预览等级")).to_have_value("0")
    preview = level["available"].index("fan") if "fan" in level["available"] else len(level["available"]) - 1
    page.get_by_label("预览塔种").select_option(str(preview))
    page.get_by_label("预览等级").select_option("2")
    if "fan" in level["available"]:
        expect(page.locator("#properties")).to_contain_text("邻塔加速")
        page.screenshot(path=OUTPUT / "fan-preview.png")
    page.locator("#chart button").last.click()
    page.get_by_label("编队 1 入口").select_option(str(last))
    expect(page.get_by_label("编队 1 敌人").locator("option")).to_have_count(12)
    page.get_by_label("编队 1 敌人").select_option(label="绒芽菇")
    changed = export_level(page)
    expected = deepcopy(level)
    expected["waves"][-1]["groups"][0].update(path=last, kind="bud")
    assert changed == expected
    page.locator("#import").click()
    page.locator("#json").fill(json.dumps({**changed, "map": "unknown"}))
    page.locator("#apply").click()
    expect(page.locator("#rejected")).to_contain_text("level.map")
    page.locator("#file").set_input_files({
        "name": "draft.json", "mimeType": "application/json",
        "buffer": json.dumps(changed, ensure_ascii=False).encode("utf-8"),
    })
    expect(page.locator("#pick")).to_have_text("draft.json")
    page.locator("#apply").click()
    expect(page.locator("#reader")).to_be_hidden()
    assert export_level(page) == changed
    page.locator("#sites").uncheck()
    open_level(page, index)
    trial(page, level)
    assert export_level(page) == level


def draft_guard(page: Page) -> None:
    open_level(page, 0)
    page.locator("[data-tab=rules]").click()
    gold = page.locator('[data-key="gold"]')
    gold.fill("555")
    changed = {**LEVELS[0], "gold": 555}
    warning = page.get_by_role("dialog", name="替换当前草稿？")
    page.locator("#open").select_option("1")
    expect(warning).to_contain_text("还没有导出")
    warning.get_by_role("button", name="取消").click()
    expect(gold).to_have_value("555")
    page.locator("#import").click()
    source = json.dumps(LEVELS[-1])
    page.locator("#json").fill(source)
    page.locator("#apply").click()
    expect(warning).to_be_visible()
    page.keyboard.press("Escape")
    expect(warning).to_be_hidden()
    expect(page.locator("#json")).to_have_value(source)
    page.locator("#cancel").click()
    expect(gold).to_have_value("555")

    # 收到下载请求后尚未人工确认，仍保留切关和离开页面时的提醒。
    assert export_level(page, acknowledge=False) == changed
    expect(page.locator("#dirty")).to_have_text("待确认下载")
    leave = "() => !dispatchEvent(new Event('beforeunload', {cancelable: true}))"
    assert page.evaluate(leave)
    page.locator("#open").select_option("1")
    expect(warning).to_contain_text("确认文件")
    warning.get_by_role("button", name="继续打开").click()
    expect(page.locator("#title")).to_have_text(LEVELS[1]["name"])
    page.locator("#undo").click()
    expect(gold).to_have_value("555")
    assert export_level(page) == changed
    assert not page.evaluate(leave)

    open_level(page, len(LEVELS) - 1)
    page.get_by_label("选择路线").select_option("1")
    page.get_by_label("选择节点", exact=True).select_option(label="共用终点")
    expect(page.get_by_role("button", name="删除节点")).to_be_disabled()
    goal = LEVELS[-1]["paths"][0][-1]
    page.get_by_label("X 坐标").fill(str(goal["x"] - 3))
    exported = export_level(page)
    assert all(route[-1] == {**goal, "x": goal["x"] - 3} for route in exported["paths"])


class TrialSpark(SparkInput):
    def site(self, index: int, steps: int = 4) -> None:
        box = self.find("#map").bounding_box()
        site = LEVELS[0]["sites"][index]
        x = box["x"] + site["x"] * box["width"] / 1672
        y = box["y"] + site["y"] * box["height"] / 941
        assert 0 < y < self.page.viewport_size["height"]
        self.move(x, y, steps)


def spark_trial(page: Page, touch: bool) -> None:
    drag = TrialSpark(page, touch)
    sparks = page.locator("#charge")
    tip = page.locator("#spark-drag")
    page.locator("#map").evaluate("node => node.scrollIntoView({block:'start'})")
    page.locator("#wings").scroll_into_view_if_needed()
    expect(page.locator("#wings")).to_be_in_viewport(ratio=1)
    expect(page.locator("#map")).to_be_in_viewport(ratio=0.99)
    expect(sparks).to_have_text("2")
    expect(page.get_by_role("button", name="点灯", exact=True)).to_have_count(0)
    drag.down()
    drag.up()
    drag.closed()
    expect(sparks).to_have_text("2")
    for site, state in [(0, "empty"), (1, "blocked")]:
        drag.down()
        drag.aim(2, 2)
        drag.site(site)
        expect(tip).to_have_attribute("data-state", state)
        drag.up()
        drag.closed()
        expect(sparks).to_have_text("2")
    drag.down()
    drag.aim(2, 2)
    drag.cancel()
    if touch:
        drag.down()
        drag.aim(2, 2)
        assert drag.cdp
        try:
            drag.cdp.send("Input.dispatchTouchEvent", {"type": "touchCancel", "touchPoints": []})
        finally:
            drag.cdp.detach()
            drag.cdp = None
    else:
        page.locator("#wings").focus()
        page.keyboard.press("Enter")
        expect(tip).to_have_attribute("data-site", "2")
        page.keyboard.press("ArrowRight")
        expect(tip).to_have_attribute("data-site", "3")
        page.keyboard.press("Escape")
    drag.closed()
    expect(sparks).to_have_text("2")
    drag.down()
    drag.aim(2, 2)
    page.evaluate("advanceFrames([1])")
    expect(tip).to_have_attribute("data-relay", "1")
    expect(tip).to_contain_text("余光 +1")
    boosts = tip.locator("[data-boost-site]")
    expect(boosts).to_have_count(3)
    expect(tip.locator(".spark-boosts .relay")).to_have_count(1)
    box = page.locator("#map").bounding_box()
    for marker in boosts.all():
        expect(marker).to_have_text("×2")
        mark = marker.bounding_box()
        assert box and mark
        assert box["x"] <= mark["x"] < box["x"] + box["width"] - mark["width"]
        assert box["y"] <= mark["y"] < box["y"] + box["height"] - mark["height"]
    expect(tip.locator(".spark-tag")).to_be_in_viewport(ratio=1)
    x, y = drag.center("#spark-drag > i")
    assert abs(x - drag.position[0]) < 2 and abs(y - drag.position[1]) < 2
    expect(sparks).to_have_text("2")
    page.screenshot(path=OUTPUT / f"{page.viewport_size['width']}-spark.png")
    drag.up()
    drag.closed()
    expect(boosts).to_have_count(0)
    page.evaluate("advanceFrames([1])")
    expect(sparks).to_have_text("1")


def custom_trial(page: Page, touch: bool = False) -> None:
    open_level(page, 0)
    page.locator("[data-tab=rules]").click()
    expect(page.locator(".choices input")).to_have_count(8)
    expect(page.locator(".choices input:disabled")).to_have_count(5)

    def choose(kind: str) -> None:
        page.locator(".choices label").filter(has_text=TOWERS[kind]["name"]).click()

    choose("nut")
    choose("bell")
    assert export_level(page)["available"] == ["pod"]
    choose("fan")
    choose("pod")
    expect(page.locator("#status")).to_contain_text("至少配置一种能攻击的塔")
    expect(page.locator("#trial")).to_be_disabled()
    choose("pod")
    assert export_level(page)["available"] == ["fan", "pod"]
    choose("prism")
    page.locator('[data-key="gold"]').fill("600")
    changed = export_level(page)
    assert changed["available"] == ["fan", "pod", "prism"]
    page.locator("#trial").click()
    expect(page.locator("#playback h2")).to_contain_text("全关试跑")
    expect(page.locator(".tower")).to_have_count(3)
    expect(page.locator(".tower").first).to_contain_text(TOWERS["fan"]["name"])
    # 晴风草甸第 3 处空位可用一级豆荚清掉第 9 处蜜晶。清障和点灯后卖塔，任由敌人越线。
    pad, crystal = changed["sites"][2], changed["sites"][8]
    pod = page.locator(".tower").nth(1)
    pod.click()
    press_site(page, crystal)
    expect(page.locator("#status")).to_contain_text("先打碎这里的蜜晶")
    expect(pod).to_have_attribute("aria-pressed", "true")
    press_site(page, pad)
    pod.click()
    press_site(page, pad)
    expect(page.locator("#status")).to_contain_text("这里已有防御塔")
    expect(pod).to_have_attribute("aria-pressed", "true")
    pod.click()
    press_site(page, crystal)
    page.evaluate("advanceFrames([20])")
    sparks = page.locator(".stats b").nth(2)
    expect(sparks).to_have_text("1")
    # 3 号豆荚直连 4 号逐光盏，后者把余光传到 6 号豆荚。2 号风车苔不能接收萤火。
    for kind, site in [(0, 1), (2, 3), (1, 5)]:
        page.locator(".tower").nth(kind).click()
        press_site(page, changed["sites"][site], touch)
    press_site(page, changed["sites"][9], touch)
    page.evaluate("advanceFrames([60, '#charge', 2])")
    press_site(page, pad, touch)
    expect(page.get_by_role("button", name="升级")).to_be_visible()
    spark_trial(page, touch)
    press_site(page, pad)
    page.get_by_role("button", name="升级").click()
    for site in [2, 3, 5, 1]:
        press_site(page, changed["sites"][site], touch)
        page.get_by_role("button", name="出售").click()
    page.get_by_label("试跑倍速").select_option(label="8×")
    page.evaluate("advanceFrames([80])")
    expect(page.locator("#properties h3")).to_have_text("守护失败")
    page.keyboard.press("Escape")
    assert export_level(page) == changed


def run(browser: Browser, url: str, width: int, height: int) -> None:
    touch = width < 1000
    context = browser.new_context(viewport={"width": width, "height": height}, has_touch=touch,
                                  is_mobile=touch, device_scale_factor=2 if touch else 1)
    page = context.new_page()
    page.set_default_timeout(4000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script(FRAMES)
    try:
        if not touch:
            page.route("**/art/visitors.webp", lambda route: route.abort(), times=1)
        page.goto(url, wait_until="networkidle")
        if not touch:
            expect(page.locator("#loading")).to_contain_text("visitors")
            page.get_by_role("button", name="重新载入").click()
        expect(page.locator("#loading")).to_be_hidden()
        expect(page.locator("#open optgroup")).to_have_count(2)
        expect(page.locator("#open optgroup option")).to_have_count(len(LEVELS))
        if touch:
            open_level(page, len(LEVELS) - 1)
            page.screenshot(path=OUTPUT / f"{width}-map.png", full_page=True)
            trial(page, LEVELS[-1], touch=True)
        else:
            for i, level in enumerate(LEVELS):
                edit(page, i)
                print(f"{i + 1}/{len(LEVELS)} {level['name']} 画布、编辑、导入导出、单波试跑通过")
            page.locator("[data-tab=rules]").click()
            page.get_by_label("底图").select_option("0")
            page.locator("#map").evaluate(TERRAIN, LEVELS[0]["map"])
            assert export_level(page) == {**LEVELS[-1], "map": LEVELS[0]["map"]}
            draft_guard(page)
        custom_trial(page, touch)
        assert not errors, errors
        assert page.evaluate("localStorage.length + sessionStorage.length") == 0
        print(f"{width} × {height} {'模拟触控' if touch else '鼠标'} 通过，存储为空")
    except Exception:
        page.screenshot(path=OUTPUT / f"{width}-failure.png", full_page=True)
        if errors:
            print(errors, file=sys.stderr)
        raise
    finally:
        context.close()


def main() -> None:
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=ROOT / "dist-editor")
    dist = parser.parse_args().dist
    if not (dist / "editor.html").is_file():
        raise FileNotFoundError("找不到 editor.html，请先构建工坊")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    handler = partial(StaticFiles, directory=str(dist))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, args=["--mute-audio"])
        worker = Thread(target=server.serve_forever)
        worker.start()
        try:
            print(f"Chromium {browser.version} 无头模式，控制 rAF")
            for width, height in [(1366, 768), (390, 844), (844, 390), (320, 640), (568, 320), (667, 375)]:
                run(browser, f"http://127.0.0.1:{server.server_port}/editor.html", width, height)
        finally:
            browser.close()
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    main()
