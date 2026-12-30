"""真实时钟测低动态布阵与塔牌手势，另用受控 60 Hz 核对普通布阵。"""

import argparse
import json
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import Browser, Page, Route, expect, sync_playwright

from play import DIST, FRAMES, ROOT, Meadow

URL = "http://127.0.0.1/"
OUTPUT = ROOT / "test-results" / "resting-field"
CARD = "#build-picker [data-kind=pod]"

# 以实际清绘过战场的回调对象识别游戏帧。页面总数另计，计时本身只用定时器。
# 按下期间仅统计可信事件从捕获到冒泡之间的同步绘制，排除相邻动画帧。
METER = """
(() => {
  localStorage.setItem('project10086.profile', JSON.stringify({
    version: 2, taught: true, stars: {},
    settings: {music:false, sfx:false, musicVolume:.55, sfxVolume:.75}
  }));
  const meter = window.fieldMeter = {clears:0, frames:0, pageFrames:0, events:[]};
  const ctx = CanvasRenderingContext2D.prototype;
  const clear = ctx.clearRect;
  ctx.clearRect = function(...args) {
    if (this.canvas.id === 'world') meter.clears++;
    return clear.apply(this, args);
  };
  const game = new WeakSet();
  const raf = requestAnimationFrame.bind(window);
  window.requestAnimationFrame = callback => raf(time => {
    const before = meter.clears;
    // play.FRAMES 每步给 250 ms。仅受控帧组换算成 1000 / 60 ms，实测组原样传递。
    callback(window.advanceFrames ? time / 15 : time);
    meter.pageFrames++;
    if (meter.clears !== before) game.add(callback);
    if (game.has(callback)) meter.frames++;
  });
  for (const type of ['pointerover','pointerdown','focusin','pointerup']) {
    let start;
    window.addEventListener(type, () => { start = meter.clears }, true);
    window.addEventListener(type, event => {
      if (event.isTrusted && event.target.closest('#build-picker [data-kind]'))
        meter.events.push({type, clears:meter.clears - start});
    });
  }
  window.sampleField = async ms => {
    const {clears, frames, pageFrames} = meter;
    const start = performance.now();
    if (window.advanceFrames) window.advanceFrames([ms * 60 / 1000]);
    else await new Promise(done => setTimeout(done, ms));
    return {ms:window.advanceFrames ? ms : Math.round(performance.now() - start),
            clears:meter.clears-clears, frames:meter.frames-frames, pageFrames:meter.pageFrames-pageFrames};
  };
})();
"""


def gesture(game: Meadow, hold: bool, baseline: bool) -> list[dict]:
    page = game.page
    game.site(2)
    expect(game.find(CARD)).to_be_visible()
    x, y = game.spark.center(CARD)
    page.evaluate("fieldMeter.events.length = 0")
    if not hold:
        if game.touch:
            page.touchscreen.tap(x, y)
        else:
            page.mouse.click(x, y)
    else:
        if game.touch:
            cdp = page.context.new_cdp_session(page)
            cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        else:
            page.mouse.move(x, y)
            page.mouse.down()
        page.wait_for_timeout(420)
        expect(game.find("#tip")).to_contain_text("豆荚连射")
        expect(game.find("#cash")).to_have_text("180")
        if game.touch:
            cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            cdp.detach()
        else:
            page.mouse.up()

    events = page.evaluate("fieldMeter.events")
    kinds = [event["type"] for event in events]
    assert {"pointerover", "pointerdown", "pointerup"} <= set(kinds), events
    # 触摸松开后合成的 focusin 可能发生在预览已取消后，单独记录。
    clears = sum(event["clears"] for event in events[: kinds.index("pointerup")])
    assert (clears >= 2 if baseline else clears == 1), events
    if hold and (game.touch or not baseline):
        expect(game.find("#tip")).to_contain_text("选一种塔")
        expect(game.find("#cash")).to_have_text("180")
        game.site(2)
    else:
        expect(game.find("#cash")).to_have_text("90")
        expect(game.find('[data-site="2"]')).to_have_attribute("aria-label", "3 号豆荚连射 1 级")
    expect(game.find("#build-picker")).to_be_hidden()
    return events


def settle(page: Page, baseline: bool, *, sold: bool) -> dict:
    # 建造光晕、出售金额最长 850 ms。比较画布像素，防止只停回调却保留残影。
    result = page.evaluate("""async () => {
      const image = () => document.querySelector('#world').toDataURL();
      await sampleField(100);
      const early = image();
      const effect = await sampleField(1150);
      const late = image();
      const rest = await sampleField(350);
      return {effect,rest,changed:early !== late,stable:late === image(),empty:late === window.emptyField};
    }""")
    assert result["changed"] and result["stable"] and result["empty"] == sold, result
    assert result["effect"]["clears"] >= 2, result
    if not baseline:
        assert result["rest"]["clears"] == result["rest"]["frames"] == 0, result
    return result


def switch_motion(page: Page, baseline: bool) -> list[dict]:
    # 切回低动态可能正好落在布阵两帧之间。休眠前必须恢复静态路线与英雄姿势。
    switches = []
    for ms in (1500, 180, 205, 225, 250):
        page.emulate_media(reduced_motion="no-preference")
        normal = page.evaluate("ms => sampleField(ms)", ms)
        assert normal["clears"] > 1, normal
        assert page.evaluate("document.querySelector('#world').toDataURL() !== emptyField"), normal
        page.emulate_media(reduced_motion="reduce")
        page.wait_for_function(
            "document.querySelector('#world').toDataURL() === emptyField", polling=100, timeout=2000
        )
        reduced = page.evaluate("sampleField(350)")
        if not baseline:
            assert reduced["clears"] <= 1 and reduced["frames"] <= 1, reduced
        switches.append({"normal": normal, "reduced": reduced})
    return switches


def exercise(game: Meadow, baseline: bool) -> dict:
    page = game.page
    page.wait_for_timeout(1000)
    idle = page.evaluate("sampleField(10000)")
    print("低动态静置", idle, flush=True)
    if baseline:
        assert idle["frames"] >= idle["clears"] > 1, idle
    else:
        assert idle["clears"] <= 1 and idle["frames"] <= 1, idle
    page.evaluate("() => { window.emptyField = document.querySelector('#world').toDataURL() }")
    hold = gesture(game, True, baseline)
    # 0.7.2 的鼠标长按仍会购买。现在两种指针都要短点一次才能建塔。
    if game.touch or not baseline:
        click = gesture(game, False, baseline)
    build = settle(page, baseline, sold=False)
    game.site(2)
    game.click("#shop [data-act=sell]")
    game.click("#shop [data-act=sell-now]")
    expect(game.find("#cash")).to_have_text("180")
    sale = settle(page, baseline, sold=True)
    print("长按", hold, flush=True)

    switches = switch_motion(page, baseline)
    view = page.viewport_size
    assert view
    page.set_viewport_size({"width": view["height"], "height": view["width"]})
    page.wait_for_function("""() => {
      const field = document.querySelector('#world');
      return field.width === innerWidth * devicePixelRatio && field.height === innerHeight * devicePixelRatio;
    }""", polling=50)
    if game.touch or not baseline:
        game.site(2)
        game.click(CARD)
    else:
        click = gesture(game, False, baseline)
    print("短点", click, flush=True)
    expect(game.find("#cash")).to_have_text("90")
    game.site(8)
    expect(game.find("#target-card")).to_contain_text("128/128")
    page.wait_for_timeout(1200)
    game.click("#launch")
    expect(game.find("#launch")).to_be_hidden()
    battle = page.evaluate("sampleField(500)")
    assert battle["clears"] > 1, battle
    expect(game.find("#charge")).to_have_text("1")
    return dict(idle=idle, hold=hold, click=click, build=build, sale=sale, switches=switches, battle=battle)


def run(browser: Browser, dist: Path, touch: bool, baseline: bool) -> dict:
    def local_only(route: Route) -> None:
        request = route.request
        asset = (dist / (urlsplit(request.url).path.lstrip("/") or "index.html")).resolve()
        if request.method == "GET" and request.url.startswith(URL) and asset.is_relative_to(dist) and asset.is_file():
            route.fulfill(path=asset)
        else:
            route.abort()

    size = {"width": 390, "height": 844} if touch else {"width": 1366, "height": 768}
    errors: list[str] = []
    report = {"viewport": size, "touch": touch, "dpr": 2 if touch else 1}
    for controlled in (False, True):
        with browser.new_context(viewport=size, has_touch=touch, is_mobile=touch, device_scale_factor=report["dpr"],
                                 reduced_motion="no-preference" if controlled else "reduce",
                                 service_workers="block") as context:
            context.route("**/*", local_only)
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.add_init_script((FRAMES if controlled else "") + METER)
            page.goto(URL, wait_until="networkidle")
            game = Meadow(page, touch)
            game.click(".home [data-act=start]")
            expect(game.find("#cash")).to_have_text("180")
            if controlled:
                game.advance(3)
                normal = page.evaluate("sampleField(2000)")
                assert 59 <= normal["clears"] <= 61, normal
                report["controlled60Hz"] = normal
            else:
                report.update(exercise(game, baseline))
            assert not errors, errors
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    parser.add_argument("--baseline", action="store_true", help="复测 0.7.2 持续重画和重复预览")
    args = parser.parse_args()
    dist = args.dist.resolve()
    if not (dist / "index.html").is_file():
        parser.error("--dist 需指向包含 index.html 的 Web 构建目录")
    with sync_playwright() as pw, pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
        results = [run(browser, dist, touch, args.baseline) for touch in (False, True)]
        record = {"chromium": browser.version, "scripts": sorted(p.name for p in (dist / "assets").glob("*.js")),
                  "baseline": args.baseline, "results": results}
    OUTPUT.mkdir(parents=True, exist_ok=True)
    path = OUTPUT / ("baseline.json" if args.baseline else "candidate.json")
    path.write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("通过", path.relative_to(ROOT))


if __name__ == "__main__":
    main()
