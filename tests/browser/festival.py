"""实际操作首期活动与出战，检查入口、图片、触点、取消、首礼和刷新后状态。"""
import argparse
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit

from nobility import BULLETIN, CARD, CLOSE, FRAMES, GIFT_LETTER, GROWTH, HEROES, LETTER_BACK, LETTER_ROW, Camp
from play import DIST, ROOT
from playwright.sync_api import Browser, Route, expect, sync_playwright

ORIGIN = "http://festival.test"
DEVICES = [(1366, 768), (390, 844), (844, 390), (568, 320), (320, 568), (768, 1024),
           (1024, 768), (375, 375), (412, 915), (1280, 720), (2560, 1080), (320, 320), (540, 540), (320, 480), (480, 320), (1360, 610), (375, 667), (932, 430)]
CHECK = """(panel) => {
    const host = document.querySelector(panel ? '#panel' : '.home')
    const rect = (el) => el.getBoundingClientRect()
    const fmt = (r) => ['left','top','width','height'].map(key=>Math.round(r[key]))
    const nodes = Array.from(host.querySelectorAll('button, input')).filter(el=>el.getClientRects().length)
    const errors=[]
    const story = host.querySelector('.royal-saying')
    const price = host.querySelector('.royal-reward')
    if(story?.getClientRects().length && rect(story).bottom > rect(price).top)
      errors.push(['台词被挡',fmt(rect(story)),fmt(rect(price))])
    const caption = host.querySelector('.gilded')
    if(caption && rect(caption).height > parseFloat(getComputedStyle(caption).fontSize)*1.7)
      errors.push(['标题折行',fmt(rect(caption))])
    const preview = host.querySelector('.skill-switch')
    if (preview && rect(preview).left < rect(price).right && rect(preview).bottom > rect(price).top)
      errors.push(['招式预览挡住领取',fmt(rect(preview)),fmt(rect(price))])
    for (const line of host.querySelectorAll('.gift-name,.skill-switch > div > span,.skill-switch p')) {
      if (rect(line).height > parseFloat(getComputedStyle(line).fontSize)*1.7)
        errors.push(['招式说明折行',line.textContent,fmt(rect(line))])
    }
    const prompt = host.querySelector('.royal-prompt')
    if (prompt && prompt.scrollHeight > prompt.clientHeight+1)
      errors.push(['确认内容未完整显示',prompt.scrollHeight,prompt.clientHeight])
    const controls = []
    for (const b of nodes) {
      const r=rect(b)
      const hit = b.dataset.act || b.id
      if (r.width < 43.9 || r.height < 43.9) errors.push(['触点不足',hit,fmt(r)])
      const clip = b.closest('.noble-content,.dossier')
      if (clip && clip.scrollHeight>clip.clientHeight+1 && (r.y<rect(clip).y-1 || r.bottom>rect(clip).bottom+1)) continue
      if (r.left<-.5 || r.top<-.5 || r.right>innerWidth+.5 || r.bottom>innerHeight+.5)
        errors.push(['屏外',hit,fmt(r)])
      const top=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)
      if (!b.contains(top)) errors.push(['中心被挡',hit,fmt(r),top?.outerHTML.slice(0,82)])
      for(const [c,k] of controls) {
        if (Math.min(r.right,k.right)-Math.max(r.left,k.left)>1 && Math.min(r.bottom,k.bottom)-Math.max(r.top,k.top)>1)
          errors.push(['相交',hit,fmt(r),c.dataset.act,fmt(k)])
      }
      controls.push([b,r])
    }
    for(const area of host.querySelectorAll('.squad-shell,.roster-choices,.dossier,.letter-text,.royal-prompt,.rank-list,.noble-content,.skill-switch,.royal-reward')) {
      if (area.scrollWidth>area.clientWidth+2) errors.push(['横向裁切',area.className,area.scrollWidth,area.clientWidth])
    }
    return errors
}"""


def finish_inbox(game: Camp, equipped: dict) -> None:
    """活动信已读时其余信件仍有红点。逐封读完也不应重发首礼或改动小队。"""
    find, click = game.find, game.click
    dot = find(BULLETIN + " .unread")
    expect(dot).to_be_visible()
    click(BULLETIN)
    expect(find(GIFT_LETTER)).to_have_attribute("data-read", "true")
    expect(find(LETTER_ROW + "[data-read=true]")).to_have_count(1)
    unread = find(LETTER_ROW + "[data-read=false]")
    keys = unread.evaluate_all("rows => rows.map(row => row.dataset.letter)")
    assert keys and len(keys) == find(LETTER_ROW).count() - 1
    assert game.page.evaluate("localStorage.getItem('project10086.notices')") is None
    for index, key in enumerate(keys, 1):
        row = f'{LETTER_ROW}[data-letter="{key}"]'
        click(row)
        expect(find(f'.letters[data-letter="{key}"] .letter-text')).to_be_focused()
        click(LETTER_BACK)
        expect(find(row)).to_be_focused()
        expect(find(row)).to_have_attribute("data-read", "true")
        remaining = len(keys) - index
        expect(unread).to_have_count(remaining)
        expect(dot).to_have_count(int(remaining > 0))
    expect(find(".mail-count")).to_have_text("全部已读")
    click(CLOSE)
    expect(find(BULLETIN)).to_be_focused()
    expect(dot).to_have_count(0)
    notices = game.page.evaluate("JSON.parse(localStorage.getItem('project10086.notices'))")
    assert sorted(notices["read"]) == sorted(keys)
    assert game.saved() == equipped


def visit(browser: Browser, dist: Path, out: Path, width: int, height: int, failures: list):
    size = f"{width}x{height}"
    touch = width < 1000
    errors, files, statuses = [], [], []

    def serve(route: Route) -> None:
        url = route.request.url
        part = urlsplit(url).path.lstrip("/") or "index.html"
        path = (dist / part).resolve()
        if route.request.method == "GET" and url.startswith(ORIGIN + "/") and path.is_relative_to(dist) and path.is_file():
            files.append(part)
            route.fulfill(path=path)
        else:
            errors.append(part)
            route.abort()

    with browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=1,
                             is_mobile=touch and browser.browser_type.name != "firefox", has_touch=touch, reduced_motion="reduce",
                             service_workers="block") as context:
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(3500)
        page.route("**/*", serve)
        page.goto(ORIGIN + "/", wait_until="networkidle")
        game = Camp(page, touch)

        def click(act, panel=True):
            scope = "#panel" if panel else ".home"
            game.click(f"{scope} [data-act={act}]")

        def shot(step, panel=True):
            expect(page.locator("#panel")).not_to_have_attribute("aria-busy","true")
            page.evaluate("""async (p) => {
                const host=document.querySelector(p?'#panel':'.home')
                await Promise.all([...host.querySelectorAll('img')].map(el=>el.decode()))
                await document.fonts.ready
                for(const animation of host.getAnimations({subtree:true})) {
                  if (animation.effect.getTiming().iterations === 1) await animation.finished
                }
                await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)))
            }""", panel)
            for problem in page.evaluate(CHECK, panel):
                failures.append([size,step,*problem])
            page.screenshot(path=out / f"{size}-{step}.png", scale="css", animations="disabled")
            statuses.append(step)

        try:
            shot("home", False)
            assert not set(["art/king.webp","art/king-awm.webp","art/royal-title.webp","art/coronation.webp"]).intersection(files)
            click("festival",False)
            shot("poster")
            expect(page.locator(".poster [data-act=first-gift]")).to_have_text("免费招募")
            expect(page.locator("#first-gift-details")).to_have_text("无需支付 · 每队限领一次")
            expect(page.locator(".skill-switch")).to_have_accessible_name("招式预览，M14 自动射击，AWM 手动狙击")
            expect(page.locator(".skill-switch p")).to_contain_text("自动守灯 · 每 0.5 秒射击一次")
            assert not game.saved()
            game.click("#panel [data-pose=awm]")
            shot("aim")
            expect(page.locator("#panel .hero-flight img")).to_have_attribute("src", "./art/king-awm.webp")
            expect(page.locator(".skill-switch p")).to_contain_text("手动狙击 · 单发 160，冷却 24 秒")
            assert not game.saved()
            click("first-gift")
            shot("confirm")
            expect(page.locator(".royal-prompt h3")).to_have_text("免费招募魔王郭")
            expect(page.locator(".gift-name")).to_have_text("金色英雄 · M14 普攻与 AWM 大招")
            expect(page.locator(".royal-prompt")).to_contain_text("小队成长值 +6 · 星露 +1")
            expect(page.locator(".royal-prompt")).not_to_contain_text("实付")
            expect(page.locator(".gift-cost strong")).to_have_text("无需付款")
            expect(page.locator(".royal-prompt")).not_to_contain_text("¥")
            confirm = page.locator("[data-act=charge-confirm]")
            expect(confirm).to_have_text("确认入队")
            expect(confirm).to_have_accessible_description("无需付款 · 每队限领一次 奖励仅保存在本机的当前小队")
            assert not game.saved()
            click("charge-cancel")
            expect(page.locator("#panel [data-pose=awm]")).to_have_attribute("aria-pressed", "true")
            assert not game.saved()
            click("close")
            expect(page.locator(".home [data-act=festival]")).to_be_focused()
            game.open_gift_letter()
            shot("notice")
            expect(page.locator(".letter-text h4")).to_have_text("首充 6 元礼 · 本期免费领取")
            game.saved(noticeRead=True, revision=1, firstGift=False, points=0, dew=0)
            click("festival")
            click("first-gift")
            click("charge-confirm")
            shot("get")
            expect(page.locator(".coronated")).to_be_visible()
            game.saved(noticeRead=True, revision=2, firstGift=True, hero="guo", points=6, dew=1)
            assert not page.locator("#panel [data-act=first-gift]").count()
            click("king-equip")
            expect(page.locator("#panel [data-act=leader-play]")).to_be_visible()
            shot("squad")
            equipped = game.saved(noticeRead=True, revision=3, firstGift=True, hero="king", points=6, dew=1)
            click("close")
            expect(page.locator(BULLETIN)).to_be_focused()
            shot("home-claimed", False)
            click("account", False)
            frames = page.locator(".account-links [data-act=noble-frames]")
            expect(frames).to_have_text("星露 1 · 换名片框")
            click("noble-frames")
            expect(page.locator(".frame-grid")).to_be_visible()
            expect(page.locator(".dew b")).to_have_text("1")
            click("close")
            expect(frames).to_be_focused()
            click("close")
            expect(page.locator(".home [data-act=account]")).to_be_focused()
            game.click(HEROES)
            game.check_growth(1, 1)
            shot("balance")
            game.click(GROWTH)
            expect(page.locator(".rank-current h3")).to_have_text("成长值 6")
            shot("rank")
            game.click(CARD)
            expect(page.locator(".moon-card")).to_be_visible()
            shot("month")
            game.click(FRAMES)
            expect(page.locator(".frame-grid")).to_be_visible()
            shot("frames")
            click("noble-code")
            expect(page.locator("#noble-code")).to_be_visible()
            shot("code")
            game.leave_growth(1, 1)
            page.reload(wait_until="networkidle")
            expect(page.locator(HEROES)).to_have_attribute("data-hero", "king")
            finish_inbox(game, equipped)
            page.reload(wait_until="networkidle")
            expect(page.locator(BULLETIN)).to_be_visible()
            expect(page.locator(BULLETIN + " .unread")).to_have_count(0)
            click("festival",False)
            expect(page.locator("#panel [data-act=heroes]")).to_be_visible()
            expect(page.locator(".coronated")).to_have_count(0)
            assert game.saved() == equipped
            click("close")
            expect(page.locator(".home [data-act=festival]")).to_be_focused()
            game.click(HEROES)
            game.check_growth(1, 1)
            click("leader-play")
            expect(page.locator("#hero-skill")).to_have_attribute("data-hero", "king")
            page.wait_for_load_state("networkidle")
            page.screenshot(path=out / f"{size}-field.png", scale="css", animations="disabled")
            assert not errors, errors
            print(size,"首礼、公告、名片与出战",len(statuses),"处，完成")
        except Exception as exc:
            page.screenshot(path=out / f"{size}-failure.png",scale="css", timeout=5000)
            failures.append([size, statuses[-1] if statuses else "加载", str(exc)[:330]])
            print(size, failures[-1])


def main():
    if not __debug__:
        raise SystemExit("请开启 Python 断言")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST)
    parser.add_argument("--sizes",nargs="*")
    parser.add_argument("--engine",choices=["chromium","webkit","firefox"],default="chromium")
    args = parser.parse_args()
    if not (args.dist / "index.html").is_file():
        raise FileNotFoundError(args.dist)
    out = ROOT / "test-results" / "festival" / args.dist.name / args.engine
    out.mkdir(parents=True,exist_ok=True)
    failures = []
    targets = [(w,h) for w,h in DEVICES if not args.sizes or f"{w}x{h}" in args.sizes]
    if not targets or (args.sizes and len(targets) != len(set(args.sizes))):
        parser.error("请从已定义的视口列表选择尺寸")
    with sync_playwright() as driver, getattr(driver,args.engine).launch(headless=True) as browser:
        print(args.engine, browser.version)
        for w,h in targets:
            visit(browser, args.dist.resolve(), out, w, h, failures)
    (out/"issues.json").write_text(json.dumps(failures,ensure_ascii=False,indent=2),encoding="utf8")
    print("共发现",len(failures),"个问题",failures[:3])
    assert not failures


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    main()
