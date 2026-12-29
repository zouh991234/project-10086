"""检查首章路线、锁定状态、转屏和章末 Boss。运行前先构建 Web。"""

import json
import sys

from playwright.sync_api import expect, sync_playwright
from play import Meadow, ROOT, serve_build

OUTPUT = ROOT / "test-results" / "journey"
CHAPTER = json.loads((ROOT / "data" / "chapters.json").read_text(encoding="utf-8"))[0]
SIZES = [(1366,768), (390,844), (844,390), (320,568), (568,320), (768,1024), (1024,768), (375,812), (1536,720), (480,520), (540,540), (412,412), (375,375)]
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
  return errors
}
"""

def run(browser, url: str, complete: bool):
    with browser.new_context(has_touch=True,viewport={'width':1366,'height':768}, is_mobile=True) as ctx:
        page = ctx.new_page()
        game = Meadow(page, True)
        page.goto(url, wait_until='networkidle')
        if complete:
            page.evaluate("""levels => localStorage.setItem('project10086.profile',JSON.stringify({
              version:2, stars:Object.fromEntries(levels.map(id=>[id,3])), taught:true,
              settings:{music:false,sfx:false,musicVolume:.55,sfxVolume:.75}
            }))""", [s['id'] for s in CHAPTER['stages']])
            page.reload(wait_until='networkidle')
        errors=[]
        label = 'complete' if complete else 'start'
        game.click('.home [data-act=levels]')
        expect(game.find('#panel-title')).to_contain_text('星灯归林')
        expect(game.find('.chapter-map')).to_have_count(1)
        expect(game.find('[data-act=stage]')).to_have_count(10)
        expect(game.find('.waypoint:disabled')).to_have_count(0 if complete else 9)
        expect(game.find('.waypoint[data-rank=boss]')).to_have_attribute('data-index','9')
        for w,h in SIZES:
            page.set_viewport_size({'width':w,'height':h})
            portrait=h>=1.1*w
            page.wait_for_function("""tall=>{
              const el=document.querySelector('.journey-paint img')
              return el.complete && el.naturalWidth===(tall?941:1672)
            }""",arg=portrait, polling=50)
            page.screenshot(path=OUTPUT / f'{label}-{w}x{h}.png',animations='disabled',timeout=20000)
            findings=page.evaluate(LAYOUT)
            if findings: errors.append(((w,h),findings))
        page.set_viewport_size({'width': 390, 'height': 844})
        game.click('[data-index="9"] strong' if complete else '[data-index="0"] strong')
        expect(game.find('#location')).to_have_text('星灯古树' if complete else '晴风草甸')
        return errors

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
        if found: raise SystemExit(1)
