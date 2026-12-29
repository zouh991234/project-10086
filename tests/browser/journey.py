"""检查首章路线、锁定状态、转屏、专属挑战和章末 Boss。运行前先构建 Web。"""

import json
import sys

from playwright.sync_api import expect, sync_playwright
from play import Meadow, ROOT, serve_build

OUTPUT = ROOT / "test-results" / "journey"
CHAPTER = json.loads((ROOT / "data" / "chapters.json").read_text(encoding="utf-8"))[0]
SIZES = [
    (1366,768), (390,844), (844,390), (320,568), (568,320), (768,1024), (1024,768), (375,812),
    (1536,720), (480,520), (540,540), (412,412), (375,375), (320,540), (540,594), (320,480), (320,352), (320,320), (320,351), (360,360),
]
TRIALS = '[data-act=chapter-trials]'
LAYOUT = """
() => {
  const nodes = Array.from(document.querySelectorAll('.waypoint'))
  const errors=[]
  const rects=nodes.map(b=>b.getBoundingClientRect())
  const overlap=(a,b)=>Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top))
  const screen={left:0,top:0,right:innerWidth,bottom:innerHeight}
  for(const [i,el] of nodes.entries()) {
    const r=rects[i]
    const name=el.querySelector('strong').getBoundingClientRect()
    const hit=document.elementFromPoint(r.x+r.width/2, r.y+r.height/2)
    if(name.width && !el.disabled && !el.contains(document.elementFromPoint(name.x+name.width/2,name.y+name.height*0.75)))
      errors.push([i+1,'点关名未命中'])
    const close=document.querySelector('.chapter-map .close').getBoundingClientRect()
    if(overlap(r,close)>1)errors.push([i+1,'关闭键压住关卡'])
    if(!el.contains(hit))errors.push([i+1,'中心被挡',hit?.tagName])
    if(r.width<43.9 || r.height<43.9)errors.push([i+1,'触控区域过小'])
    if(overlap(r,screen)<r.width*r.height-1)errors.push([i+1,'按钮越界'])
    if(name.width && overlap(name,screen)<name.width*name.height-1)errors.push([i+1,'关名越界'])
    for(const [j,other] of nodes.entries()) {
      if(i===j)continue
      const d=rects[j]
      if(Math.hypot(r.x+r.width/2-d.x-d.width/2,r.y+r.height/2-d.y-d.height/2) < (r.width+d.width)/2-0.3)
        errors.push([i+1,'触点间距过小',j+1])
      if(name.width && overlap(name,other.querySelector('strong').getBoundingClientRect())>3)
        errors.push([i+1,'名称重叠',j+1])
      if(name.width && overlap(name,other.querySelector('.station').getBoundingClientRect())>5)
        errors.push([i+1,'名称压台',j+1])
    }
  }
  const head=document.querySelector('#panel-title').getBoundingClientRect()
  for(const id of ['.journey-stars','.close']){
    if(overlap(head,document.querySelector(id).getBoundingClientRect())>2)errors.push([id,'遮挡标题'])
  }
  const link = document.querySelector('.trials-link')
  if (link) {
    const r = link.getBoundingClientRect()
    if (r.width < 44 || r.height < 44 || overlap(r,screen) < r.width*r.height-1)
      errors.push(['关卡挑战','触点不足或越界'])
    if (!link.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2)))
      errors.push(['关卡挑战','中心被挡'])
    for (const el of document.querySelectorAll('.waypoint, .waypoint strong, .station .stars, .trail-note, .close, #panel-title, .journey-stars')) {
      if (overlap(r,el.getBoundingClientRect()) > 1)
        errors.push(['关卡挑战','遮挡',el.className,el.closest('.waypoint')?.dataset.index])
    }
  }
  return errors
}
"""

def seed(page, count, score):
    page.evaluate("""([levels, score]) => localStorage.setItem('project10086.profile',JSON.stringify({
      version:2, stars:Object.fromEntries(levels.map(id=>[id,score])), taught:true,
      settings:{music:false,sfx:false,musicVolume:.55,sfxVolume:.75}
    }))""", [[s['id'] for s in CHAPTER['stages'][:count]], score])
    page.reload(wait_until='networkidle')


def check_trials(game, w, h):
    page = game.page
    game.click(TRIALS)
    expect(game.find('#panel-title')).to_have_text('关卡挑战')
    expect(game.find('.trial [data-act=medal-play]')).to_have_count(11)
    expect(game.find('.trial img')).to_have_count(11)
    page.wait_for_function("Array.from(document.querySelectorAll('.trial img')).every(img=>img.naturalWidth>0)")
    page.screenshot(path=OUTPUT / f'trials-{w}x{h}.png', animations='disabled')
    errors = page.evaluate("""() => {
      const errors = []
      const paper = document.querySelector('.chapter-trials .paper')
      if (paper.scrollWidth > paper.clientWidth + 1) errors.push('小册横向溢出')
      for (const button of document.querySelectorAll('.chapter-trials button')) {
        if (button.dataset.track) button.scrollIntoView({block: 'center'})
        const r = button.getBoundingClientRect()
        if (r.width < 44 || r.height < 44 || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight)
          errors.push([button.dataset.track || button.ariaLabel, '触点不足或越界'])
        if (!button.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2)))
          errors.push([button.dataset.track || button.ariaLabel, '触点被挡'])
      }
      return errors
    }""")
    if (w,h) in [(320,568), (568,320), (1366,768)]:
        page.screenshot(path=OUTPUT / f'trials-last-{w}x{h}.png', animations='disabled')
    game.click('.trial-back' if w < h else '.chapter-trials .close')
    expect(game.find(TRIALS)).to_be_focused()
    return errors


def run(browser, url: str, complete: bool):
    with browser.new_context(has_touch=True,viewport={'width':1366,'height':768}, is_mobile=True) as ctx:
        page = ctx.new_page()
        game = Meadow(page, True)
        page.goto(url, wait_until='networkidle')
        if complete:
            seed(page, 10, 3)
        errors=[]
        label = 'complete' if complete else 'start'
        game.click('.home [data-act=levels]')
        expect(game.find('#panel-title')).to_contain_text('星灯归林')
        expect(game.find('.chapter-map')).to_have_count(1)
        expect(game.find('[data-act=stage]')).to_have_count(10)
        expect(game.find('.waypoint:disabled')).to_have_count(0 if complete else 9)
        expect(game.find(TRIALS)).to_have_count(1 if complete else 0)
        expect(game.find('.waypoint[data-rank=boss]')).to_have_attribute('data-index','9')
        for w,h in SIZES:
            page.set_viewport_size({'width':w,'height':h})
            portrait=10*h >= 11*w
            page.wait_for_function("""tall=>{
              const el=document.querySelector('.journey-paint img')
              return el.complete && el.naturalWidth===(tall?941:1672)
            }""",arg=portrait, polling=50)
            page.screenshot(path=OUTPUT / f'{label}-{w}x{h}.png',animations='disabled',timeout=20000)
            findings=page.evaluate(LAYOUT)
            if complete:
                findings.extend(check_trials(game, w, h))
            if findings: errors.append(((w,h),findings))
        page.set_viewport_size({'width': 390, 'height': 844})
        game.click('[data-index="9"] strong' if complete else '[data-index="0"] strong')
        expect(game.find('#location')).to_have_text('星灯古树' if complete else '晴风草甸')
        expect(game.find('#medal-watch')).to_be_hidden()
        return errors


def track(browser, url, touch):
    # 一星通关后直接追踪专属目标。下一关虽已可玩，在通关前没有挑战条目。
    count, goal, name, level = ((3, 'bridge-watch', '三哨守双桥', '莓溪双桥') if touch else
                                (5, 'prism-falls', '瀑下三响', '丹枫瀑布'))
    size = (320, 568) if touch else (1366, 768)
    with browser.new_context(has_touch=touch, is_mobile=touch, device_scale_factor=2 if touch else 1,
                             viewport=dict(zip(('width','height'), size))) as ctx:
        page = ctx.new_page()
        game = Meadow(page, touch)
        page.goto(url, wait_until='networkidle')
        seed(page, count, 1)
        game.click('.home [data-act=levels]')
        expect(game.find(f'.waypoint[data-index="{count}"]')).to_be_enabled()
        game.click(TRIALS)
        expect(game.find('.trial')).to_have_count(count)
        page.keyboard.press('Escape')
        expect(game.find(TRIALS)).to_be_focused()
        game.click(TRIALS)
        game.click(f'[data-act=medal-play][data-track="{goal}"]')
        expect(game.find('#location')).to_have_text(level)
        expect(game.find('#medal-watch')).to_contain_text(name)
        expect(game.find('#medal-watch')).to_have_attribute('data-state', 'tracking')
        page.screenshot(path=OUTPUT / f'tracking-{goal}.png', animations='disabled')
        game.click('[data-act=pause]')
        expect(game.find('#watch-choice')).to_have_value(goal)
        print(name, '已从地图直接追踪到目标关卡')


if __name__ == '__main__':
    if sys.platform == 'win32' and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding='utf-8',line_buffering=True)
    OUTPUT.mkdir(parents=True,exist_ok=True)
    with serve_build() as base, sync_playwright() as p, p.chromium.launch(headless=True) as browser:
        found=[]
        for complete in (False,True):
            errors=run(browser,base,complete)
            print('合成满星' if complete else '新玩家',errors or f'{len(SIZES)} 种比例均可见且可触控')
            found.extend(errors)
        for touch in (False, True):
            track(browser, base, touch)
        if found: raise SystemExit(1)
