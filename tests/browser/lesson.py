"""验证首局真实按钮与画布的教学路径、触控、转屏、提示重看和点灯时效。"""
import argparse
from pathlib import Path
from unittest.mock import patch
from playwright.sync_api import Page, expect, sync_playwright
import play
from campaign import FRAMES
from first_run import check_controls

SIZES = [(1366,768),(390,844),(568,320),(320,568),(844,390),(768,1024),(412,412),(375,667),(390,640),
         (320,320),(480,320),(360,640),(640,480),(551,320),(852,393),(1024,768),(1600,900),(360,780)]
CHECK = """() => {
  const guide=document.querySelector('#lesson')
  const note=guide.querySelector('.lesson-note')
  const b=note.getBoundingClientRect()
  const skip=note.querySelector('button')
  const s=skip.getBoundingClientRect()
  const result=[]
  const toast=document.querySelector('#announcements')
  if (toast.textContent && +getComputedStyle(toast).opacity && getComputedStyle(toast).visibility==='visible') {
    const r=toast.getBoundingClientRect()
    if (r.height&&r.width&&r.left<b.right&&r.right>b.left&&r.bottom>b.top&&r.top<b.bottom)
      result.push('通知挡住指引 '+toast.textContent)
  }
  if (b.left<0 || b.top<0 || b.right>innerWidth+.5 || b.bottom>innerHeight+.5) result.push('屏外')
  if (s.width<43.95 || s.height<43.95 || !skip.contains(document.elementFromPoint(s.x+s.width/2,s.y+s.height/2))) result.push('无法跳过')
  for (const el of document.querySelectorAll('.hud button:not([data-act=skip-lesson]),#targets button,.resource-bar')) {
    const r=el.getBoundingClientRect()
    const x=r.left+r.width/2, y=r.top+r.height/2
    if (r.height&&r.width&&x>b.left-1&&x<b.right+1&&y>b.top-1&&y<b.bottom+1) result.push('指引覆盖'+(el.dataset.site??el.dataset.act??el.className))
  }
  return result
}"""


def check_spark_markers(page: Page, site: int, *, reduced: bool, tapped: bool) -> None:
    """检查画面上的实际位置。低动态初次示范停在塔上，轻点后手套回到底栏，塔上另标松手。"""
    guide = page.locator("#lesson")
    tower = f'#targets [data-site="{site}"]'
    trail = guide.locator(".spark-trail")
    expect(trail).to_be_visible()
    landing = guide.locator(".spark-landing")
    centered = """(marker, selector) => {
        const m = marker.getBoundingClientRect(), r = document.querySelector(selector).getBoundingClientRect()
        const x = m.x + m.width / 2, y = m.y + m.height / 2
        return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
    }"""
    if tapped:
        label = landing.locator("b")
        expect(label).to_have_text("松手")
        expect(label).to_be_in_viewport(ratio=1)
        assert label.evaluate("el => el.checkVisibility({checkOpacity: true, checkVisibilityCSS: true})")
        assert landing.evaluate(centered, tower), (page.viewport_size, site, "松手圈未指向选中的攻击塔")
        assert trail.evaluate("""el => {
            const arrow = getComputedStyle(el, '::after')
            return arrow.content !== 'none' && parseFloat(arrow.width) > 0 && parseFloat(arrow.borderTopWidth) > 0
        }"""), "轻点后缺少方向箭头"
    else:
        expect(landing).to_be_hidden()
    if reduced:
        tour = guide.locator(".spark-tour")
        hand, spark = tour.locator(".lesson-glove"), tour.locator(".pic")
        expect(tour).to_have_css("animation-name", "none")
        expect(hand).to_have_css("animation-name", "none")
        for marker in (hand, spark):
            expect(marker).to_be_in_viewport(ratio=1)
            assert marker.evaluate("el => el.checkVisibility({checkOpacity: true, checkVisibilityCSS: true})")
        assert spark.evaluate(centered, "#wings" if tapped else tower), (page.viewport_size, site, tapped)
        assert tour.evaluate("""el => {
            const h = el.querySelector('.lesson-glove').getBoundingClientRect()
            const s = el.querySelector('.pic').getBoundingClientRect()
            return h.left < s.right && h.right > s.left && h.top < s.bottom && h.bottom > s.top
        }"""), "低动态手套与萤火分离"


def reward_overlap(page: Page) -> dict | None:
    """在第 68 步重画一帧，比较破晶奖励和松手标签的屏幕范围。"""
    return page.locator(".spark-landing b").evaluate("""label => {
        const canvas = document.querySelector('#world'), c = canvas.getContext('2d')
        const {ellipse, stroke, fillText} = CanvasRenderingContext2D.prototype
        const bounds = canvas.getBoundingClientRect()
        const screen = (x, y) => {
            const p = c.getTransform().transformPoint({x, y})
            return [bounds.left + p.x * bounds.width / canvas.width,
                    bounds.top + p.y * bounds.height / canvas.height]
        }
        // flyCoin 先描金币外圈，再由 flag 居中绘制金额。直接量取两者，金币可以在文字任一侧。
        let oval, coin, reward
        c.ellipse = function(x, y, rx, ry) {
            oval = {x, y, rx, ry}
            return ellipse.apply(this, arguments)
        }
        c.stroke = function() {
            if (oval) {
                const {x, y, rx, ry} = oval, pad = this.lineWidth / 2
                coin = [...screen(x-rx-pad, y-ry-pad), ...screen(x+rx+pad, y+ry+pad)]
                oval = null
            }
            return stroke.apply(this, arguments)
        }
        c.fillText = function(text, x, y) {
            if (text === '+45' && coin) {
                const m = this.measureText(text), pad = this.lineWidth / 2
                const [l, t] = screen(x-m.actualBoundingBoxLeft-pad, y-m.actualBoundingBoxAscent-pad)
                const [r, b] = screen(x+m.actualBoundingBoxRight+pad, y+m.actualBoundingBoxDescent+pad)
                reward = [Math.min(l, coin[0]), Math.min(t, coin[1]), Math.max(r, coin[2]), Math.max(b, coin[3])]
            }
            return fillText.apply(this, arguments)
        }
        try {
            renderStart()
        } finally {
            delete c.ellipse
            delete c.stroke
            delete c.fillText
        }
        if (!reward?.every(Number.isFinite)) throw Error('第 68 步没有捕获金币和 +45')
        const {left, top, right, bottom, width, height} = label.getBoundingClientRect()
        if (!width || !height) throw Error('未显示松手标签')
        return left < reward[2] && top < reward[3] && right > reward[0] && bottom > reward[1]
            ? {reward, landing: [left, top, right, bottom]} : null
    }""")


def guide_flow(browser, url, root, w, h):
    touch = w < 960
    motion = "no-preference" if (w,h) in [(320,568),(360,640),(568,320),(1366,768)] else "reduce"
    with browser.new_context(viewport={'width':w,'height':h}, has_touch=touch, reduced_motion=motion) as context:
        context.add_init_script(FRAMES)
        page=context.new_page()
        log=[]
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_default_timeout(4200)
        expect.set_options(timeout=4200)
        page.goto(url,wait_until="networkidle")
        game=play.Meadow(page, touch)
        find=game.find
        guide=find('#lesson')
        def shot(key,step=True):
            page.evaluate("renderStart()")
            if step:
                expect(guide).to_have_attribute("data-step", key)
                if motion=="no-preference":
                    page.evaluate("async ()=>{for(const a of document.querySelector('.lesson-note').getAnimations()) await a.finished}")
                check_controls(page, ".hud button")
                issues=page.evaluate(CHECK)
                if issues:log.append((key,issues))
            page.screenshot(path=root / f'{w}x{h}-{key}.png',animations='disabled')
        try:
            game.click(".home [data-act=start]")
            expect(guide).to_be_visible()
            shot('site')
            game.site(2)
            shot('seed')
            game.click('[data-kind=pod]')
            shot('built')
            game.site(2)
            shot('upgrade')
            game.click('[data-act=upgrade]')
            shot('crystal')
            game.site(8)
            shot('start')
            game.click('#launch')
            page.evaluate('playUntil([68,0,0,0])')
            expect(find('#cash')).to_have_text('55')
            expect(find('#charge')).to_have_text('1')
            shot('spark')
            expect(find(".spark-tour .pic")).to_be_visible()
            expect(guide).to_contain_text("按住萤火，拖到塔上")
            expect(guide).to_contain_text("最多 3 座塔 · 双倍射速 6 秒")
            check_spark_markers(page, 2, reduced=motion == "reduce", tapped=False)
            # 先点再点仍是管理塔。换个说法示范持续按住，只有接下来的拖动会点灯。
            game.click("#wings")
            expect(guide).to_contain_text("按住萤火，先别松手")
            expect(guide).to_have_attribute("data-hold", "")
            check_spark_markers(page, 2, reduced=motion == "reduce", tapped=True)
            expect(find("#charge")).to_have_text("1")
            expect(find("#lesson[data-slow]")).to_have_count(0)
            check_reward = (w, h) == (412, 412) and motion == "reduce"
            if check_reward:
                tapped = reward_overlap(page)
                page.screenshot(path=root / f'{w}x{h}-tap.png', animations='disabled')
            game.site(2)
            expect(find(".manage")).to_be_visible()
            expect(guide).to_contain_text("拖到这座塔再松手")
            expect(find("#charge")).to_have_text("1")
            check_controls(page, ".hud button")
            issues = page.evaluate(CHECK)
            if issues:
                log.append(("hold", issues))
            if check_reward:
                selected = reward_overlap(page)
            page.screenshot(path=root / f'{w}x{h}-hold.png', animations='disabled')
            if check_reward:
                assert not tapped and not selected, ("松手标签遮住破晶奖励", {"轻点萤火": tapped, "选3号塔": selected})
            game.spark.down()
            expect(guide).to_be_hidden()
            game.spark.aim(2, count=1)
            expect(guide).to_have_attribute('data-slow','true')
            expect(find('#charge')).to_have_text('1')
            shot('aim',False)
            if check_reward:
                # 同一破晶瞬间先放回红圈，再重拖到 3 号塔，验证仅真正确认的那次入账。
                game.spark.move(*game.spark.center("#spark-cancel"), steps=4)
                expect(find("#spark-cancel.over")).to_be_visible()
                expect(find("#spark-drag")).to_have_attribute("data-state", "cancel")
                shot('red-ring', False)
                game.spark.up()
                game.spark.closed()
                expect(find("#charge")).to_have_text("1")
                expect(find("#light-time")).to_be_hidden()
                shot('returned', False)
                game.spark.down()
                game.spark.aim(2, count=1)
            game.spark.up()
            game.spark.closed()
            expect(find('#charge')).to_have_text('0')
            expect(guide).to_be_hidden()
            assert not guide.get_attribute('data-slow')
            page.evaluate('playUntil([78,0,0,0])')
            expect(find('#light-time')).to_contain_text("×2")
            shot('boost',False)
            if check_reward:
                saved = page.evaluate("JSON.parse(localStorage.getItem('project10086.run'))")
                lights = [entry for entry in saved["record"] if entry["command"]["op"] == "light"]
                assert len(lights) == 1 and lights[0]["tick"] == 68 and lights[0]["command"]["site"] == 2
                print("412 方屏破晶第 68 步，轻点、选塔、取消后仍有 1 枚，确认后只扣 1 枚。")
            page.evaluate('playUntil([249,0,0,0])')
            expect(find('#light-time')).to_be_hidden()
            assert not errors,errors
            print(f'{w}x{h}',log,flush=True)
            return len(log)
        except Exception:
            page.screenshot(path=root / f'{w}x{h}-fault.png')
            print('错误',w,h,errors,flush=True)
            raise


def explore(browser, url, root, w, h):
    """不按推荐顺序，跳过后刷新重进、暂停后再指路，当局指令不被代打。"""
    with browser.new_context(viewport={"width":w, "height":h},has_touch=True) as context:
        context.add_init_script(FRAMES)
        page=context.new_page()
        errors=[]
        page.on("pageerror",lambda error:errors.append(str(error)))
        page.goto(url,wait_until="networkidle")
        game=play.Meadow(page,True)
        find=game.find
        layer=find("#lesson")
        game.click(".home [data-act=start]")
        expect(layer).to_have_attribute("data-step","site")
        game.click("[data-act=skip-lesson]")
        expect(layer).to_be_hidden()
        expect(find("#cash")).to_have_text("180")
        game.click("[data-act=pause]")
        game.click("#panel [data-act=home]")
        page.reload(wait_until="networkidle")
        game.click(".home [data-act=start]")
        expect(find("#launch")).to_be_visible()
        expect(layer).to_be_hidden()
        game.click("[data-act=pause]")
        page.screenshot(path=root/f"{w}x{h}-again.png",animations="disabled")
        game.click("#panel [data-act=replay-guide]")
        expect(layer).to_have_attribute("data-step","site")
        game.site(3)
        expect(layer).to_have_attribute("data-step","seed")
        game.click("[data-kind=nut]")
        expect(layer).to_have_attribute("data-step","crystal")
        expect(find(".lesson-note")).to_contain_text("62 金")
        page.set_viewport_size({"width":h,"height":w})
        page.wait_for_function("document.querySelector('#world').width === innerWidth",polling=30)
        check_controls(page, ".hud button")
        game.site(9)
        expect(layer).to_have_attribute("data-step","start")
        game.click("#launch")
        page.evaluate("renderStart()")
        page.evaluate("playUntil([225,0,0,0])")
        expect(find("#charge")).to_have_text("1")
        expect(layer).to_have_attribute("data-step","spark")
        game.click("[data-act=pause]")
        game.click("#panel [data-act=home]")
        game.click(".home [data-act=start]")
        expect(find("#charge")).to_have_text("1")
        # 跳过会记住，但局内可以随时重新开启。
        expect(layer).to_be_hidden()
        game.click("[data-act=pause]")
        game.click("[data-act=replay-guide]")
        expect(find(".spark-school")).to_be_visible()
        game.click("[data-act=practice-follow]")
        expect(layer).to_have_attribute("data-step","spark")
        game.spark.down()
        game.spark.aim(3, count=1)
        assert not layer.get_attribute('data-slow'), '看过后主动重开不强制减速'
        game.spark.cancel()
        expect(find("#charge")).to_have_text("1")
        game.site(3)
        expect(layer).to_have_attribute("data-step","spark")
        expect(find("#shop [data-act=light]")).to_have_count(0)
        game.spark.drop(3, count=1)
        expect(layer).to_be_hidden()
        expect(find("#charge")).to_have_text("0")
        page.evaluate("renderStart()")
        expect(find("#light-time")).to_contain_text("6s")
        game.click("[data-act=speed]")
        # 回营和续玩共用当前页面的帧时钟，仍从 225 开始累计。
        page.evaluate("playUntil([270,0,0,0])")
        expect(find("#light-time")).to_contain_text("3s")
        game.click("[data-act=pause]")
        expect(find("#light-time")).to_contain_text("3s")
        game.click("#panel .middle")
        page.evaluate("renderStart()")
        page.evaluate("playUntil([316,0,0,0])")
        expect(find("#light-time")).to_be_hidden()
        expect(layer).to_be_hidden()
        assert not errors, errors
        print(f"{w}x{h} 跳过、重开、爆栗改台、转屏、续局、切速和暂停后点灯计时通过。")


def slow_clock(browser,url,root):
    with browser.new_context(viewport={"width": 844,"height":390},has_touch=True) as context:
        context.add_init_script(FRAMES)
        page=context.new_page()
        page.goto(url,wait_until='networkidle')
        game=play.Meadow(page,True)
        find=game.find
        game.click(".home [data-act=start]")
        game.site(2)
        game.click("[data-kind=pod]")
        game.site(2)
        game.click("[data-act=upgrade]")
        game.site(8)
        game.click("#launch")
        page.evaluate("renderStart()")
        page.evaluate("playUntil([68,0,0,0])")
        game.spark.down()
        game.spark.aim(2, count=1)
        page.evaluate("playUntil([128,0,0,0])")
        expect(find("#lesson")).to_have_attribute("data-slow","true")
        expect(find("#charge")).to_have_text("1")
        page.evaluate("playUntil([308,0,0,0])")
        assert not find("#lesson").get_attribute("data-slow")
        game.spark.cancel()
        game.click("[data-act=pause]")
        def progress():
            return page.evaluate("JSON.parse(localStorage.getItem('project10086.run'))")
        save=progress()
        assert save["tick"] == 128 and save["speed"] == 1, (save["tick"],save["speed"])
        page.set_viewport_size({"width":390,"height":844})
        page.wait_for_function("document.querySelector('#world').width === innerWidth",polling=30)
        game.click("#panel .middle")
        page.evaluate("renderStart()")
        game.spark.down()
        game.spark.aim(2, count=1)
        assert not find("#lesson").get_attribute("data-slow")
        game.spark.up()
        game.click("[data-act=hero]")
        expect(find("#announcements")).to_contain_text("金蛋弹退")
        expect(find("#announcements")).to_have_css("opacity","1")
        game.click("[data-act=pause]")
        receipt=progress()
        assert receipt["speed"] == 1
        assert sum(c["command"]["op"]=="light" for c in receipt["record"])==1
        print("首次拖动 8 秒仅推进 60 步，取消后无扣费，暂停后再次投放不重发慢放。")


def wait_for_wave(browser, url, root, w, h):
    # 在最后一只紫绒球还活着时选塔。玩家读完提示已进入波间，仍要保留原塔和萤火。
    with browser.new_context(viewport={"width": w, "height": h}, has_touch=True, reduced_motion="reduce") as ctx:
        ctx.add_init_script(FRAMES)
        page = ctx.new_page()
        page.goto(url, wait_until="networkidle")
        game = play.Meadow(page, True)
        find = game.find
        guide = find("#lesson")
        game.click(".home [data-act=start]")
        game.site(2)
        game.click("[data-kind=pod]")
        game.site(2)
        game.click("[data-act=upgrade]")
        game.site(8)
        game.click("#launch")
        page.evaluate("renderStart()")
        page.evaluate("playUntil([300,0,0,0])")
        expect(guide).to_have_attribute("data-step", "spark")
        game.site(2)
        expect(guide).to_have_attribute("data-step", "spark")
        # 在上一波抬手前就已开始瞄准。首次按住的 200 个墙钟步只推进 50 个战斗步。
        x, y = game.spark.down()
        game.spark.aim(2, 1)
        expect(find("#spark-drag")).not_to_contain_text("记得开波")
        page.evaluate("playUntil([500,0,0,0])")
        expect(find("#spark-drag")).to_contain_text("记得开波")
        cx, cy = game.spark.center("#spark-cancel")
        assert abs(x - cx) < 2 and abs(y - cy) < 2, (x, y, cx, cy)
        game.spark.cancel()
        expect(guide).to_have_attribute("data-step", "reserve")
        assert not guide.get_attribute("data-slow")
        expect(find("#launch")).to_be_visible()
        expect(find("#charge")).to_have_text("1")
        expect(guide).to_contain_text("等小兽来了再点灯")
        expect(find(".lesson-ring")).to_be_hidden()
        expect(find('[data-act=light]')).to_have_count(0)
        expect(find('#wings')).to_be_enabled()
        assert not page.evaluate(CHECK)
        page.screenshot(path=root / f"{w}x{h}-reserve.png")
        expect(find("#launch")).not_to_contain_text("趁亮开波")
        page.evaluate("playUntil([640,0,0,0])")
        expect(guide).to_have_attribute("data-step", "spark")
        expect(find(".lesson-ring")).to_be_visible()
        expect(find("#charge")).to_have_text("1")
        game.spark.drop(2, count=1)
        expect(find("#charge")).to_have_text("0")
        expect(find("#light-time")).to_contain_text("6s")
        game.click('[data-act=pause]')
        save = page.evaluate("JSON.parse(localStorage.getItem('project10086.run'))")
        lights = [item for item in save["record"] if item["command"]["op"] == "light"]
        assert len(lights) == 1 and lights[0]["command"]["site"] == 2 and lights[0]["tick"] == 490
        print(f"{w}×{h} 场上仍有小兽时能点灯，波间保留萤火，第二波手势恢复，在原塔只确认一次。")


def check_skill_priority(game: play.Meadow) -> None:
    """第三波同一战斗步，主动示范、建塔和集火都应让头像试招暂时让位。"""
    page, find = game.page, game.find
    page.emulate_media(reduced_motion="reduce")
    expect(find("#wave")).to_have_text("第 3 / 10 波")
    hand = find("#hero-skill .lesson-glove")
    expect(find("#hero-skill")).to_have_attribute("data-invite", "")
    expect(hand).to_be_visible()
    expect(hand).to_be_in_viewport(ratio=1)
    expect(hand).to_have_css("animation-name", "none")
    expect(hand).to_have_css("pointer-events", "none")
    expect(find("#tip")).to_contain_text("点底部头像")
    expect(find("#tip")).to_be_visible()
    game.click("#wings")
    expect(find("#lesson[data-tap]")).to_be_visible()
    expect(hand).to_be_hidden()
    expect(find("#tip")).to_be_hidden()
    check_spark_markers(page, 2, reduced=True, tapped=True)
    expect(find("#lesson[data-tap]")).to_have_count(0, timeout=3500)
    expect(hand).to_be_visible()
    expect(find("#tip")).to_be_visible()

    cash = find("#cash").inner_text()
    game.site(0)
    expect(find("#build-picker")).to_be_visible()
    expect(hand).to_be_hidden()
    game.click("#wings")
    expect(find("#lesson")).to_be_hidden()
    expect(find("#build-picker")).to_be_visible()
    game.site(0)
    expect(find("#cash")).to_have_text(cash)
    expect(hand).to_be_visible()

    game.click("#cycle")
    card = find("#target-card")
    expect(card).to_be_visible()
    expect(hand).to_be_hidden()
    target = card.inner_text()
    game.spark.down()
    game.spark.aim(2, count=1)
    game.spark.move(*game.spark.center("#target-card"), steps=3)
    expect(find("#spark-drag")).to_have_attribute("data-state", "cancel")
    game.spark.up()
    game.spark.closed()
    expect(card).to_be_visible()
    expect(card).to_have_text(target, use_inner_text=True)
    expect(hand).to_be_hidden()
    game.click("#target-card")
    expect(hand).to_be_visible()
    expect(find("#charge")).to_have_text("1")
    record = page.evaluate("JSON.parse(localStorage.getItem('project10086.run')).record")
    assert not [row for row in record if row["command"]["op"] in ("light", "hero")]
    page.emulate_media(reduced_motion="no-preference")


def save_for_later(browser, url, *, skipped):
    """轻触、点塔、保留资源都不能强制点灯。手动跳过和主动重看分开验证。"""
    with browser.new_context(viewport={"width":390, "height":844}, is_mobile=True, has_touch=True) as ctx:
        ctx.add_init_script(FRAMES)
        page = ctx.new_page()
        page.goto(url, wait_until="networkidle")
        game = play.Meadow(page, True)
        find = game.find
        step = find("#lesson")
        game.click(".home [data-act=start]")
        game.site(2)
        game.click('[data-kind=pod]')
        game.site(2)
        game.click('[data-act=upgrade]')
        game.site(8)
        game.click('#launch')
        page.evaluate('renderStart(); playUntil([120,0,0,0])')
        game.click('#wings')
        game.site(2)
        expect(find(".manage")).to_be_visible()
        expect(find("#charge")).to_have_text("1")
        expect(step).to_have_attribute("data-step", "spark")
        if skipped:
            game.click('[data-act=skip-lesson]')
            expect(step).to_be_hidden()
            expect(find("#announcements")).to_contain_text("指引已跳过")
        game.click('[data-act=deselect]')
        for tick in (350, 490, 750, 900, 1200, 1550):
            page.evaluate('n => playUntil([n,0,0,0])', tick)
            if skipped or tick >= 1200:
                expect(step).to_be_hidden()
            elif tick==490:
                expect(step).to_have_attribute("data-step","spark")
            if not skipped and tick == 1200:
                check_skill_priority(game)
        expect(find("#charge")).to_have_text("1")
        expect(find("#wings .drag-label")).to_be_visible()
        game.click('[data-act=pause]')
        # 保存萤火到第三波以后，退出重进不能重新弹出自动手势，主动重看仍可用。
        game.click('.menu-row [data-act=home]')
        page.reload(wait_until='networkidle')
        game.click('.home [data-act=start]')
        expect(find('#charge')).to_have_text('1')
        page.evaluate('renderStart()')
        expect(step).to_be_hidden()
        game.click('[data-act=pause]')
        game.click('[data-act=replay-guide]')
        expect(find(".spark-school")).to_be_visible()
        game.click("[data-act=practice-follow]")
        expect(step).to_be_visible()
        expect(find("#charge")).to_have_text("1")
        print("手动跳过后不再自动教学，仍可主动重看" if skipped else "保留萤火不消费，自动示范退出后可主动重看")


def early_wave(browser, url, root):
    with browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, reduced_motion="reduce") as ctx:
        ctx.add_init_script(FRAMES)
        page = ctx.new_page()
        page.goto(url, wait_until="networkidle")
        game = play.Meadow(page, True)
        find = game.find
        game.click(".home [data-act=start]")
        game.site(2)
        game.click("[data-kind=pod]")
        game.site(2)
        game.click("[data-act=upgrade]")
        game.site(8)
        game.click("#launch")
        page.evaluate("renderStart()")
        page.evaluate("playUntil([300,0,0,0])")
        game.spark.drop(2, count=1)
        page.evaluate("playUntil([350,0,0,0])")
        launch = find("#launch")
        expect(launch).to_contain_text("趁亮开波")
        expect(launch).to_contain_text("秒后自动")
        expect(find("#light-time")).to_be_visible()
        expect(find("#charge")).to_have_text("0")
        for w, h in ((390, 844), (320, 568), (320, 320), (568, 320), (844, 390), (1366, 768)):
            page.set_viewport_size({"width": w, "height": h})
            page.wait_for_function("document.querySelector('#world').width === innerWidth", polling=25)
            check_controls(page, ".hud button")
            assert launch.evaluate("el => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1")
            page.screenshot(path=root / f"{w}x{h}-early-wave.png", animations="disabled")
        game.click("#launch")
        expect(launch).to_be_hidden()
        expect(find("#wave")).to_have_text("第 2 / 10 波")
        expect(find("#light-time")).to_be_visible()
        page.evaluate("playUntil([481,0,0,0])")
        expect(find("#light-time")).to_be_hidden()
        game.click('[data-act=pause]')
        record = page.evaluate("JSON.parse(localStorage.getItem('project10086.run')).record")
        assert [c["tick"] for c in record if c["command"]["op"] == "light"] == [300]
        assert [c["tick"] for c in record if c["command"]["op"] == "launch"] == [0, 350]
        print("六种屏幕提前开波可点，只有一次点灯，按原战斗时间到期。")


def skill_during_guide(browser,url,root,w,h):
    with browser.new_context(viewport={"width":w,"height":h},has_touch=True) as context:
        context.add_init_script(FRAMES)
        page=context.new_page()
        page.goto(url,wait_until="networkidle")
        game=play.Meadow(page,True)
        find=game.find
        game.click(".home [data-act=start]")
        game.site(2)
        game.click("[data-kind=pod]")
        game.site(2)
        game.click("[data-act=upgrade]")
        game.site(8)
        game.click("#launch")
        page.evaluate("renderStart()")
        page.evaluate("playUntil([68,0,0,0])")
        expect(find("#lesson")).to_have_attribute("data-step","spark")
        if (w,h)==(320,568):
            # 竖屏只转地形。点终点唐王郭的头部与脚下，冷却期间只出招一次。
            page.touchscreen.tap(135,419)
            expect(find("#hero-skill")).to_have_attribute("data-cooling","")
            page.touchscreen.tap(135,446)
            record=page.evaluate("JSON.parse(localStorage.getItem('project10086.run')).record")
            assert len([r for r in record if r["command"]["op"]=="hero"])==1
        else:
            game.click("#hero-skill")
        expect(find("#announcements")).to_contain_text("金蛋弹退")
        expect(find("#announcements")).to_have_css("opacity","1")
        expect(find("#lesson")).to_be_hidden()
        page.screenshot(path=root/f"{w}x{h}-skill-before-lamp.png")
        expect(find("#lesson")).to_be_visible()
        expect(find("#charge")).to_have_text("1")
        print(f"{w}×{h} 英雄先出招，提示可读且操作引导自动恢复。")


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--dist', type=Path,default=play.DIST)
    ap.add_argument('--sizes',nargs='*')
    ap.add_argument('--engine',choices=['chromium','webkit','firefox'], default='chromium')
    args=ap.parse_args()
    out=play.ROOT/'test-results'/'lesson'/args.dist.name/args.engine
    out.mkdir(parents=True,exist_ok=True)
    sizes=[tuple(map(int,s.split('x'))) for s in args.sizes] if args.sizes else SIZES
    flags = ["--mute-audio"] if args.engine == "chromium" else []
    with patch.object(play,'DIST',args.dist.resolve()),play.serve_build() as url,sync_playwright() as d,getattr(d,args.engine).launch(headless=True, args=flags) as browser:
        print(args.engine,browser.version)
        failures=sum(guide_flow(browser,url,out,w,h) for w,h in sizes)
        assert not failures,failures
        explore(browser,url,out,390,844)
        slow_clock(browser,url,out)
        save_for_later(browser, url, skipped=True)
        save_for_later(browser, url, skipped=False)
        early_wave(browser,url,out)
        for size in [(1366, 768), (360, 780), (568, 320), (320, 320)]:
            wait_for_wave(browser, url, out, *size)
        for size in [(412,412), (320,568)]:
            skill_during_guide(browser,url,out,*size)
