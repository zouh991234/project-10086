"""从两个空白游客档验证首次建塔、蜜晶目标和连续触摸跨过结算的行为。"""

import json

from playwright.sync_api import expect, sync_playwright

from campaign import Campaign, FRAMES, check_lineup_text
from play import ROOT, serve_build

OUT = ROOT / "test-results" / "entry"
START = ".home [data-act=start]"
SIZES = [(1366, 768), (852, 393), (768, 1024), (375, 375), (412, 412), (480, 520), (540, 540),
         (568, 320), (667, 375), (740, 500), (844, 390), (320, 568), (360, 780), (390, 844)]


def tower_data():
    specs = json.loads((ROOT / "data/towers.json").read_text(encoding="utf-8-sig"))
    lineups = [json.loads(path.read_text(encoding="utf-8-sig"))["available"]
               for path in sorted((ROOT / "data/levels").glob("*.json"))]
    return specs, lineups


def check_controls(page, selector):
    issues = page.evaluate("""selector => {
        const issues = [];
        for (const el of document.querySelectorAll(selector)) {
            const r = el.getBoundingClientRect();
            if (!r.width || !r.height) continue;
            const label = el.dataset.act || el.id;
            if (r.left < -1 || r.top < -1 || r.right > innerWidth+1 || r.bottom > innerHeight+1)
              issues.push([label, '越界']);
            const hit = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2);
            if (!el.contains(hit)) issues.push([label, '中心被挡', hit?.tagName]);
        }
        return issues;
    }""", selector)
    assert not issues, (page.viewport_size, issues)


def check_aim_controls(page):
    # 窄屏的预告和切换目标让位给瞄准提示。当前波次牌和其余按钮仍能命中。
    width, height = page.viewport_size["width"], page.viewport_size["height"]
    if width <= 960 or height * 10 >= width * 11:
        expect(page.locator(".wave-actions")).to_be_hidden()
        check_controls(page, ".hud button:not(.wave-actions button)")
    else:
        expect(page.locator("#cycle")).to_be_visible()
        check_controls(page, ".hud button")


def first_moves(browser, url):
    with browser.new_context(viewport={"width": 1366, "height": 768}) as context:
        context.add_init_script(FRAMES)
        page = context.new_page()
        errors, requested = [], []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("request", lambda request: requested.append(request.url.split("/")[-1]))
        for art in ("guardians-cast", "stride"):
            page.route(f"**/art/{art}.webp", lambda route: route.abort(), times=1)
        game = Campaign(page, False)
        find = game.find
        page.goto(url, wait_until="networkidle")
        assert "medal-lamp.webp" in requested and "medals.webp" not in requested
        assert not {"guardians-cast.webp", "stride.webp"}.intersection(requested)
        game.click(".home [data-act=guide]")
        game.click('[data-tab="towers"]')
        specs, lineups = tower_data()
        expect(find(".catalog")).to_have_count(len(specs))
        for width, height in ((320, 568), (375, 667), (1366, 768)):
            page.set_viewport_size(dict(width=width, height=height))
            for kind, spec in specs.items():
                costs = [r["cost"] for r in spec["ranks"]]
                row = find(".catalog").filter(has_text=spec["name"])
                expect(row.locator(".tower-costs")).to_have_text(
                    f"建造 {costs[0]} · 升二级 {costs[1]} · 升三级 {costs[2]}")
                # 一项费用、一级到三级的同一项属性均应保持完整，不将尾数挤成孤行。
                assert row.locator(".tower-costs > span, .tower-stats > span").evaluate_all("""items => {
                    return items.length >= 3 && items.every(el => el.getClientRects().length === 1) &&
                        items.every(el => el.parentElement.scrollWidth <= el.parentElement.clientWidth + 1)
                }"""), (width, height, kind)
                details = row.locator(".tower-stats:not(:has(span)), .tower-stats + p")
                expect(details).to_have_count(1)  # 风车苔范围，或其余塔的攻击间隔
                assert details.evaluate("""el => {
                    const line = document.createRange()
                    line.selectNodeContents(el)
                    return line.getClientRects().length === 1 && el.scrollWidth <= el.clientWidth + 1
                }"""), (width, height, kind)
                stages = row.locator(".tower-stages")
                stages.scroll_into_view_if_needed()
                numbers = "、".join(str(i) for i, lineup in enumerate(lineups, 1) if kind in lineup)
                check_lineup_text(stages, "出战关卡" + numbers)
            check_controls(page, "#panel .close")
        game.click("#panel .close")
        game.click(START)
        expect(find('[data-site="2"]')).to_be_visible()
        page.evaluate("renderStart()")
        expect(find("#tip")).to_contain_text("无伤、清光 4 颗蜜晶各加一星")
        expect(find("#crystal-count")).to_have_text("0/4")
        expect(find(".build-card:visible")).to_have_count(0)
        header_sizes = SIZES + [(551, 320), (552, 320), (600, 320), (740, 320), (371, 844),
                                (375, 844), (400, 844), (401, 844), (710, 375), (711, 375)]
        for width, height in header_sizes:
            page.set_viewport_size(dict(width=width, height=height))
            page.wait_for_function("document.querySelector('#world').width === innerWidth", polling=30)
            check_controls(page, ".hud button")
            game.check_sites()
            gap = page.evaluate("""() => {
              const box = s => document.querySelector(s).getBoundingClientRect();
              const left = Math.max(box('#crystal-goal').right,box('.bonus-star').right);
              // 窄屏波次牌移到底栏，隐藏的旗帜没有布局尺寸，不能将其零坐标当作顶栏边缘。
              const right = Math.min(...['#wings','.wave-plaque','.wave-plaque > .pic','.controls'].map(box)
                .filter(el => el.width && el.height && el.y < 80).map(el => el.left));
              return Math.floor(right - left);
            }""")
            assert gap >= 4, (width, height, gap)
            if 551 <= width and height <= 390:
                expect(find("#tip")).to_be_visible()
                obscured = page.evaluate("""() => {
                    const tip = document.querySelector('#tip').getBoundingClientRect()
                    return Array.from(document.querySelectorAll('[data-site]')).some(button => {
                        const b = button.getBoundingClientRect()
                        const x = b.x+b.width/2, y = b.y+b.height/2
                        return x > tip.left-14 && x < tip.right+14 && y > tip.top-14 && y < tip.bottom+14
                    })
                }""")
                assert not obscured, (width, height, "开场提示遮住塔位或蜜晶")
        # 选错空台可以直接换位，点击木台本身不预购。
        game.site(4)
        expect(find("#build-picker")).to_be_visible()
        game.site(2)
        expect(find("#build-picker .build-card")).to_have_count(3)
        expect(find("#cash")).to_have_text("180")
        check_controls(page, ".hud button")
        page.screenshot(path=OUT / "first-picker.png", animations="disabled")
        game.click("[data-kind=pod]")
        expect(find("#build-picker")).to_be_hidden()
        expect(find('[data-site="4"]')).to_have_attribute("aria-label", "5 号空塔位")
        expect(find("#tip")).to_contain_text("场上")
        expect(find('[data-site="2"]')).to_have_attribute("data-upgrade-hint", "")
        page.evaluate("renderStart()")
        page.screenshot(path=OUT / "first-upgrade.png", animations="disabled")
        # 建成后点场上的塔进入升级，不再并列显示同名建造卡。
        expect(find(".build-card:visible")).to_have_count(0)
        game.site(2)
        expect(find("#cash")).to_have_text("90")
        expect(find(".teach-upgrade [data-act=upgrade]")).to_be_visible()
        game.click("[data-act=upgrade]")
        expect(find("#cash")).to_have_text("10")
        expect(find("[data-upgrade-hint]")).to_have_count(0)
        game.click("#crystal-goal")
        expect(find("#announcements")).to_contain_text("还剩 4 颗")
        expect(find("#target-card")).to_be_hidden()
        game.site(8)
        game.click("#launch")
        page.evaluate("playUntil([150,0,0,0])")
        expect(find("#crystal-count")).to_have_text("1/4")
        expect(find("#charge")).to_have_text("1")
        game.site(2)
        page.evaluate("renderStart()")
        expect(find(".tower-name")).to_be_visible()
        expect(find("[data-act=light]")).to_have_count(0)
        game.click("[data-act=deselect]")
        lesson = find("#lesson")
        expect(lesson).to_contain_text("按住萤火，拖到塔上松手")
        game.spark.down()
        expect(find("#spark-cancel.lift")).to_be_visible()
        expect(find("#spark-cancel.lift")).to_have_text("拖起")
        expect(lesson).to_be_hidden()
        expect(find("#charge")).to_have_text("1")
        game.spark.up()
        game.spark.closed()
        expect(find("#lesson[data-step=spark][data-hold]")).to_be_visible()
        expect(lesson.locator(".lesson-note b")).to_have_text("按住萤火，先别松手")
        expect(lesson.locator(".spark-landing b")).to_have_text("松手")
        expect(lesson.locator(".spark-landing b")).to_be_in_viewport(ratio=1)
        expect(find("#charge")).to_have_text("1")
        game.click("[data-act=skip-lesson]")
        expect(lesson).to_be_hidden()
        game.click("#wings")
        game.spark.closed()
        expect(find("#lesson[data-tap] .spark-landing")).to_be_visible()
        expect(lesson.locator(".lesson-note")).to_be_hidden()
        expect(find("[data-act=skip-lesson]")).to_be_hidden()
        expect(find("#announcements")).to_be_visible()
        expect(find("#announcements")).to_have_text("按住萤火拖到攻击塔上，松手加速")
        expect(find("#charge")).to_have_text("1")
        for width, height in ((360, 780), (320, 568), (375, 375), (568, 320), (844, 390), (1366, 768)):
            page.set_viewport_size(dict(width=width, height=height))
            page.wait_for_function("document.querySelector('#world').width === innerWidth", polling=30)
            game.spark.down()
            game.spark.aim(2, count=1)
            expect(find("#lesson[data-slow]")).to_have_count(0)
            check_aim_controls(page)
            if width == 360:
                page.evaluate("renderStart()")
                page.screenshot(path=OUT / "spark-aim.png", animations="disabled")
            game.spark.cancel()
            expect(find("#charge")).to_have_text("1")
            expect(find("#cycle")).to_be_visible()
            check_controls(page, ".hud button")
        page.wait_for_load_state("networkidle")
        assert {"guardians-cast.webp", "stride.webp"}.issubset(requested)
        game.leave()
        page.reload(wait_until="networkidle")
        # 营地在点继续前已经空闲。必须在点按前订阅两张延迟加载的动作图，分别等待响应完成。
        with page.expect_response("**/art/guardians-cast.webp") as casting, page.expect_response("**/art/stride.webp") as stride:
            game.click(START)
            expect(find("#crystal-count")).to_have_text("1/4")
        for response in (casting.value, stride.value):
            assert response.ok and response.body()[:4] == b"RIFF", response.url
        assert all(requested.count(key + ".webp") >= 2 for key in ("guardians-cast", "stride"))
        assert not errors, errors
        print(f"图鉴八塔分级费用与出战关卡、{len(header_sizes)} 种比例、误选与升级、动作图失败后重试、续局蜜晶计数通过")


def quick_income(browser, url):
    # 双倍速连续击杀只改变可购买状态，金币足够后仍要主动点按。
    with browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True) as context:
        context.add_init_script(FRAMES)
        page = context.new_page()
        page.goto(url, wait_until="networkidle")
        game = Campaign(page, True)
        find = game.find
        game.click(START)
        expect(find("#launch")).to_be_visible()
        game.site(2)
        game.click("[data-kind=pod]")
        game.site(8)
        game.click("[data-act=speed]")
        game.click("#launch")
        page.evaluate("renderStart()")
        page.evaluate("playUntil([48,0,0,0])")
        expect(find("#charge")).to_have_text("1")
        # 转屏前已瞄准可点亮的塔。投影改变时就要取消，随后松手也不能按旧位置扣萤火。
        game.spark.down()
        game.spark.aim(2, count=1)
        page.set_viewport_size({"width": 844, "height": 390})
        page.wait_for_function("document.querySelector('#world').width === 844", polling=25)
        game.spark.closed()
        game.spark.up()
        game.spark.closed()
        expect(find("#charge")).to_have_text("1")
        expect(find("#light-time")).to_be_hidden()
        expect(find("#targets.choosing-light")).to_have_count(0)
        for width, height in SIZES:
            page.set_viewport_size({"width": width, "height": height})
            page.wait_for_function("document.querySelector('#world').width === innerWidth", polling=25)
            game.spark.down()
            game.spark.aim(2, count=1)
            expect(find("#targets.choosing-light [data-can-light]")).to_have_count(1)
            expect(find(".build-card")).to_have_count(0)
            check_aim_controls(page)
            if width in (390, 568):
                page.evaluate("renderStart()")
                page.screenshot(path=OUT / f"spark-choice-{width}.png", animations="disabled")
            game.spark.cancel()
            expect(find("#charge")).to_have_text("1")
            expect(find("#build-picker")).to_be_hidden()
            expect(find("#cycle")).to_be_visible()
            check_controls(page, ".hud button")
        game.site(2)
        game.click("[data-act=upgrade]")
        game.try_unaffordable("[data-act=upgrade]", 125)
        expect(find("#cash")).to_have_text("55")
        notice = find("#announcements")
        page.evaluate("playUntil([69,0,0,0])")
        expect(find("#cash")).to_have_text("62")
        expect(find("[data-act=upgrade]")).to_be_disabled()
        expect(find("[data-act=upgrade] small")).to_have_text("125")
        expect(notice).to_be_hidden()
        game.site(0)
        card = find("#build-picker [data-kind=pod]")
        expect(card).to_have_attribute("aria-disabled", "true")
        game.try_unaffordable("[data-kind=pod]", 90)
        page.evaluate("playUntil([139,0,0,0])")
        expect(find("#cash")).to_have_text("83")
        expect(card).to_be_disabled()
        expect(card.locator(".price")).to_have_text("90")
        expect(notice).to_be_hidden()
        page.evaluate("playUntil([149,0,0,0])")
        expect(find("#cash")).to_have_text("90")
        expect(card).to_be_enabled()
        expect(card.locator(".price")).to_have_text("90")
        expect(notice).to_be_hidden()
        expect(find('[data-site="0"]')).to_have_attribute("aria-label", "1 号空塔位")
        game.click("[data-kind=pod]")
        expect(find("#cash")).to_have_text("0")
        expect(find("#build-picker")).to_be_hidden()
        print("触控拖萤火瞄准、转屏中止与拖回取消、升级与建塔保留原价、足额恢复后再次点按通过")


def check_swarm_warning(page, size, alternate):
    warning = page.locator("#announcements.swarm-note")
    expect(warning).to_have_text("第 8 波 下波共 36 只 · 14 只岩甲龟")
    expect(page.locator(".wave-plaque")).to_have_accessible_description("第 8 / 10 波")
    expect(page.locator("#forecast")).to_have_attribute("aria-label", "下波共 36 只 · 14 只岩甲龟，查看预告")
    # 横屏波次牌在顶部，竖屏和窄分屏在底部。转屏后按实际位置检查，再回原尺寸继续操作。
    for width, height in (size, alternate, size):
        viewport = dict(width=width, height=height)
        if page.viewport_size != viewport:
            page.set_viewport_size(viewport)
            page.wait_for_function("document.querySelector('#world').width === innerWidth", polling=25)
        expect(warning).to_be_visible()
        expect(warning).to_have_css("opacity", "1")
        issues = warning.evaluate("""el => {
            const r = el.getBoundingClientRect()
            const issues = []
            if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight)
                issues.push(['预警越界', r.toJSON()])
            for (const item of document.querySelectorAll('.resource-bar, .controls, .hud button, .wave-plaque > .pic, .bonus-star')) {
                const b = item.getBoundingClientRect()
                if (b.width && b.height && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top)
                    issues.push([item.id || item.className, r.toJSON(), b.toJSON()])
            }
            return issues
        }""")
        assert not issues, (viewport, issues)
        if (width, height) == alternate:
            page.screenshot(path=OUT / f"turtle-alert-{width}.png", animations="disabled")


def last_touch(browser, url, held=False):
    study = json.loads((ROOT / "test-results/campaign.json").read_text(encoding="utf8"))
    plan = study["plans"][0]
    finish = study["runs"][0]["attempts"][0]["ticks"]
    size = (568, 320) if held else (852, 393)
    with browser.new_context(viewport={"width": size[0], "height": size[1]}, has_touch=True,
                             is_mobile=True, device_scale_factor=1) as context:
        context.add_init_script(FRAMES)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        game = Campaign(page, True)
        find = game.find
        page.goto(url, wait_until="networkidle")
        game.click(START)
        expect(find("#world")).to_be_visible()
        page.evaluate("renderStart()")
        checked_warning = False
        for entry in plan["record"]:
            step = entry["tick"]
            assert page.evaluate("n => playUntil([n,0,0,0])", step) == [step, ""]
            if not checked_warning and find("#wave").text_content() == "第 8 / 10 波":
                checked_warning = True
                check_swarm_warning(page, size, (1366, 768) if held else (393, 852))
                page.screenshot(path=OUT / f"turtle-alert-{size[0]}.png", animations="disabled")
            game.command(entry["command"])
            if held and entry["command"].get("target") == {"type": "crystal", "site": 7}:
                # 左上角的集火卡曾盖住同排木台，触摸松手后又立即取消集火。
                expect(find("#target-card")).to_contain_text("蜜晶")
                game.check_sites()
        assert checked_warning, "第 8 波缺少预警取样"
        assert page.evaluate("n => playUntil([n,0,0,0])", finish - 1) == [finish - 1, ""]
        expect(find("#crystal-count")).to_have_text("4/4")
        expect(find("#crystal-goal.complete")).to_be_visible()
        if held:
            # 抬手前已弹出战报。Chromium 会把合成 click 投给同坐标的「再试」。
            page.evaluate("""() => {
                window.gestures = [];
                for (const type of ['pointerdown', 'pointerup', 'click']) {
                  document.addEventListener(type, e => {
                    if (e.isTrusted) gestures.push([type,e.timeStamp,e.target.closest('button')?.dataset.act ?? e.target.id]);
                  }, true);
                }
            }""")
            cdp = context.new_cdp_session(page)
            try:
                cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": 267, "y": 258}]})
                page.wait_for_timeout(460)
                assert page.evaluate("n => playUntil([n,0,0,0])", finish) == [finish, "result"]
                page.wait_for_timeout(250)
                cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            finally:
                cdp.detach()
            events = page.evaluate("gestures")
            print("跨结算长按", events, flush=True)
            assert events[0][2] == "world" and events[1][0] == "pointerup", events
            assert events[1][1] - events[0][1] > 420
            assert page.evaluate("document.elementFromPoint(267,258)?.closest('button')?.dataset.act") == "retry"
            expect(find("#panel-title")).to_have_text("守护成功")
            page.wait_for_timeout(440)
            page.touchscreen.tap(267, 258)
            expect(find("#panel")).to_be_hidden()
            expect(find("#cash")).to_have_text("180")
            expect(find("#launch")).to_be_visible()
            assert not errors, errors
            print("跨结算长按保留战报，松手后主动再试成功")
            return
        # 只观测浏览器送来的实际手势。最后一次战场输入和下一次触摸相隔不到 420 ms。
        page.evaluate("""() => {
          window.presses = [];
          document.addEventListener("pointerdown", e => {
            if (e.isTrusted) presses.push([e.timeStamp,e.target.closest("button")?.dataset.act ?? e.target.id]);
          }, true);
        }""")
        page.touchscreen.tap(426, 329)
        assert page.evaluate("n => playUntil([n,0,0,0])", finish) == [finish, "result"]
        page.wait_for_timeout(120)
        page.touchscreen.tap(426, 329)
        first, second = page.evaluate("presses")
        assert first[1] == "world" and second[1] in ("retry", "prizes"), (first, second)
        elapsed = second[0] - first[0]
        assert 0 < elapsed < 420, f"未落在连点窗口，间隔 {elapsed:.1f} ms"
        expect(find("#panel-title")).to_have_text("守护成功")
        page.wait_for_timeout(450)
        specs, lineups = tower_data()
        outgoing, = set(lineups[0]) - set(lineups[1])
        incoming, = set(lineups[1]) - set(lineups[0])
        old, new = specs[outgoing]["name"], specs[incoming]["name"]
        next_button = find(".outcome [data-act=next]")
        report_sizes = SIZES + [(375, 667)]
        for width, height in report_sizes:
            page.set_viewport_size(dict(width=width, height=height))
            check_controls(page, ".result button")
            expect(next_button).to_be_enabled()
            label = next_button.get_attribute("aria-label")
            assert label and f"换下{old}，换上{new}" in label, (width, height, label)
            check_lineup_text(next_button.locator("small"), f"{new}替下{old}")
            rect = find(".result-body").evaluate("el => [el.scrollWidth-el.clientWidth, el.scrollHeight-el.clientHeight]")
            assert max(rect) <= 1, (width, height, rect)
            if (width, height) in ((320, 568), (375, 667)):
                page.screenshot(path=OUT / f"result-{width}x{height}.png", animations="disabled")
            elif width in (852, 375, 390, 568):
                page.screenshot(path=OUT / f"result-{width}.png", animations="disabled")
        game.click(".prize-strip")
        expect(find(".medal-gallery")).to_be_visible()
        game.click("#panel .close")
        expect(find(".outcome.reviewed")).to_be_visible()
        game.click(".outcome [data-act=next]")
        expect(find("#location")).to_have_text("风车麦丘")
        assert not errors, errors
        print(f"末波前后触摸间隔 {elapsed:.1f} ms，结算保留，奖励与下一关可达，{len(report_sizes)} 种比例换塔提示可见且无须滚动")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with serve_build() as address, sync_playwright() as pw, pw.chromium.launch(
        headless=True, args=["--mute-audio"],
    ) as chromium:
        print(chromium.version, "全新游客，桌面鼠标和横屏触控模拟，受控帧")
        first_moves(chromium, address)
        quick_income(chromium, address)
        last_touch(chromium, address)
        last_touch(chromium, address, held=True)
