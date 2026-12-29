"""验证首局真实按钮与画布的教学路径、触控、转屏、提示重看和点灯时效。"""
import argparse
from pathlib import Path
from unittest.mock import patch
from playwright.sync_api import expect, sync_playwright
import play
from campaign import FRAMES
from first_run import check_controls

SIZES = [(1366,768),(390,844),(568,320),(320,568),(844,390),(768,1024),(412,412),(375,667),
         (320,320),(480,320),(360,640),(640,480),(551,320),(852,393),(1024,768),(1600,900),(360,780)]
CHECK = """() => {
  const guide=document.querySelector('#lesson')
  const note=guide.querySelector('.lesson-note')
  const b=note.getBoundingClientRect()
  const skip=note.querySelector('button')
  const s=skip.getBoundingClientRect()
  const result=[]
  if (b.left<0 || b.top<0 || b.right>innerWidth+.5 || b.bottom>innerHeight+.5) result.push('屏外')
  if (s.width<43.95 || s.height<43.95 || !skip.contains(document.elementFromPoint(s.x+s.width/2,s.y+s.height/2))) result.push('无法跳过')
  for (const el of document.querySelectorAll('.hud button:not([data-act=skip-lesson]),#targets button,.resource-bar')) {
    const r=el.getBoundingClientRect()
    const x=r.left+r.width/2, y=r.top+r.height/2
    if (r.height&&r.width&&x>b.left-1&&x<b.right+1&&y>b.top-1&&y<b.bottom+1) result.push('指引覆盖'+(el.dataset.site??el.dataset.act??el.className))
  }
  return result
}"""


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
            game.click('#wings')
            expect(guide).to_have_attribute('data-slow','true')
            shot('pick')
            game.site(2)
            shot('light')
            expect(guide).to_have_attribute('data-slow','true')
            game.click('[data-act=light]')
            expect(find('#charge')).to_have_text('0')
            expect(guide).to_be_hidden()
            assert not guide.get_attribute('data-slow')
            page.evaluate('playUntil([78,0,0,0])')
            expect(find('#light-time')).to_contain_text("×2")
            shot('boost',False)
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
        expect(layer).to_have_attribute("data-step","spark")
        game.click("#wings")
        expect(layer).to_have_attribute("data-step","pick")
        assert not layer.get_attribute('data-slow'), '看过后主动重开不强制减速'
        game.click("[data-act=deselect]")
        expect(find("#charge")).to_have_text("1")
        game.site(3)
        expect(layer).to_have_attribute("data-step","light")
        game.click("[data-act=light]")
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
        game.click("#wings")
        page.evaluate("playUntil([128,0,0,0])")
        expect(find("#lesson")).to_have_attribute("data-slow","true")
        game.site(2)
        expect(find("#lesson")).to_have_attribute("data-step","light")
        game.click("[data-act=pause]")
        def progress():
            return page.evaluate("JSON.parse(localStorage.getItem('project10086.run'))")
        save=progress()
        assert save["tick"] == 83 and save["speed"] == 1, (save["tick"],save["speed"])
        page.set_viewport_size({"width":390,"height":844})
        page.wait_for_function("document.querySelector('#world').width === innerWidth",polling=30)
        game.click("#panel .middle")
        page.evaluate("renderStart()")
        page.evaluate("playUntil([188,0,0,0])")
        expect(find("#lesson")).to_have_attribute("data-slow","true")
        page.evaluate("playUntil([308,0,0,0])")
        assert not find("#lesson").get_attribute("data-slow")
        game.click("[data-act=pause]")
        assert progress()["tick"] == 128
        game.click("#panel .middle")
        page.evaluate("renderStart()")
        game.click("#wings")
        game.site(2)
        assert not find("#lesson").get_attribute("data-slow")
        game.click("[data-act=light]")
        game.click("[data-act=hero]")
        expect(find("#announcements")).to_contain_text("金蛋弹退")
        expect(find("#announcements")).to_have_css("opacity","1")
        game.click("[data-act=pause]")
        receipt=progress()
        assert receipt["speed"] == 1
        assert sum(c["command"]["op"]=="light" for c in receipt["record"])==1
        print("首次选塔临时慢放，2 秒推进 15 步，8 秒推进 60 步，暂停不耗时间，重复选择不重发，通过。")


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
        expect(guide).to_have_attribute("data-step", "light")
        page.evaluate("playUntil([350,0,0,0])")
        expect(guide).to_have_attribute("data-step", "reserve")
        assert not guide.get_attribute("data-slow")
        expect(find("#launch")).to_be_visible()
        expect(find("#charge")).to_have_text("1")
        expect(guide).to_contain_text("等小兽来了再点灯")
        expect(find(".lesson-ring")).to_be_hidden()
        expect(find('[data-act=light]')).to_be_enabled()
        assert not page.evaluate(CHECK)
        page.screenshot(path=root / f"{w}x{h}-reserve.png")
        expect(find("#launch")).not_to_contain_text("趁亮开波")
        page.evaluate("playUntil([490,0,0,0])")
        expect(guide).to_have_attribute("data-step", "light")
        expect(find(".lesson-ring")).to_be_visible()
        expect(find("#charge")).to_have_text("1")
        game.click('[data-act=light]')
        expect(find("#charge")).to_have_text("0")
        expect(find("#light-time")).to_contain_text("6s")
        game.click('[data-act=pause]')
        save = page.evaluate("JSON.parse(localStorage.getItem('project10086.run'))")
        lights = [item for item in save["record"] if item["command"]["op"] == "light"]
        assert len(lights) == 1 and lights[0]["command"]["site"] == 2 and lights[0]["tick"] == 490
        print(f"{w}×{h} 场上仍有小兽时能点灯，波间保留萤火，第二波手势恢复，在原塔只确认一次。")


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
        game.site(2)
        game.click("[data-act=light]")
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
    with patch.object(play,'DIST',args.dist.resolve()),play.serve_build() as url,sync_playwright() as d,getattr(d,args.engine).launch(headless=True) as browser:
        print(args.engine,browser.version)
        failures=sum(guide_flow(browser,url,out,w,h) for w,h in sizes)
        assert not failures,failures
        explore(browser,url,out,390,844)
        slow_clock(browser,url,out)
        early_wave(browser,url,out)
        for size in [(1366, 768), (360, 780), (568, 320), (320, 320)]:
            wait_for_wave(browser, url, out, *size)
        for size in [(412,412), (320,568)]:
            skill_during_guide(browser,url,out,*size)
