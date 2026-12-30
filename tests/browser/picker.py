"""检查十关开局空台的建塔菜单。用 python -B tests/browser/picker.py [--dist dist] 运行。"""

import argparse
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit

from campaign import FRAMES, Campaign, stage
from medals import LEVELS, ORIGIN, initial_state
from play import DIST, ROOT
from playwright.sync_api import Browser, Route, expect, sync_playwright

OUTPUT = ROOT / "test-results" / "popup-space54"
MOUSE = [(1366, 768), (1024, 768), (2560, 1080)]
TOUCH = [(390, 844), (844, 390), (320, 568), (568, 320), (551, 320), (562, 320), (320, 320), (375, 375), (768, 1024)]
TOWERS = json.loads((ROOT / "data/towers.json").read_text(encoding="utf-8"))

# 在同一次布局中检查全部价格和触点。塔位按钮供键盘使用，点木台应实际命中战场画布。
CHECK = """
([site, offers, gold]) => {
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'
  const all = selector => Array.from(document.querySelectorAll(selector)).filter(visible)
  const box = el => el.getBoundingClientRect()
  const center = el => {
    const r = box(el)
    return [r.x + r.width/2, r.y + r.height/2]
  }
  const overlaps = (a,b) => Math.min(a.right,b.right) - Math.max(a.left,b.left) > 1 &&
                            Math.min(a.bottom,b.bottom) - Math.max(a.top,b.top) > 1
  const fail = (label, detail) => { throw Error(label + ' ' + JSON.stringify(detail)) }
  const cash = document.querySelector('#cash').textContent
  if (cash !== String(gold)) fail('余额异常', cash)
  const menus = document.querySelectorAll('#build-picker')
  const cards = all('#build-picker button.build-card[data-act=tower][data-kind]')
  if (menus.length !== 1 || !visible(menus[0]) || cards.length !== 3 || all('.build-card').length !== 3)
    fail('菜单或塔卡数量异常', [menus.length, cards.length])
  if (!menus[0].getAttribute('aria-label')?.startsWith((site+1) + ' 号'))
    fail('菜单指向其他木台', [site+1, menus[0].getAttribute('aria-label')])
  const hud = all('.resource-bar,.controls,.wave-plaque,#medal-watch,#threat,#target-card,' +
                  '#wings,#launch,#forecast,#cycle,#tip,#announcements:not(:empty)')
  for (const [i,card] of cards.entries()) {
    const [kind, cost] = offers[i]
    const price = card.querySelector('.price')
    const r = box(card)
    if (card.dataset.kind !== kind || price?.textContent.trim() !== String(cost) || !visible(price))
      fail('塔种或原价不符', [kind, cost, card.dataset.kind, price?.textContent])
    if ((card.getAttribute('aria-disabled') === 'true') !== (cost > gold) || card.disabled)
      fail('购买或预览状态错误', [kind, cost, gold])
    if (r.width < 43.9 || r.height < 43.9 || r.left < -0.5 || r.top < -0.5 ||
        r.right > innerWidth+0.5 || r.bottom > innerHeight+0.5) fail('塔卡触点不足或越界', [kind,r])
    for (const part of [card, price]) {
      if (!card.contains(document.elementFromPoint(...center(part)))) fail('塔卡或价格被挡', [kind,box(part)])
    }
    for (const other of [...hud, ...cards.slice(0,i)]) {
      if (overlaps(r,box(other))) fail('塔卡重叠', [kind,r,other.id || other.className,box(other)])
    }
  }
  const blocked = []
  const rect = el => {
    const {x,y,width,height} = box(el)
    return [x,y,width,height]
  }
  for (const el of all('#targets [data-site]')) {
    const id = Number(el.dataset.site)
    const [x,y] = center(el)
    const hit = document.elementFromPoint(x,y)
    if (id === site) {
      if (hit?.id !== 'world') fail('选中木台中心被挡', [x,y,hit?.id])
      // 即使中心命中画布，触屏也可能把点击吸附给紧贴原木台的“跳过”。
      for (const control of [...cards, ...all('#lesson[data-step=seed] [data-act=skip-lesson]')]) {
        const r = box(control)
        if (Math.hypot(Math.max(r.left-x,0,x-r.right), Math.max(r.top-y,0,y-r.bottom)) < 14)
          fail('建塔或跳过按钮紧贴选中木台中心', [control.dataset.act,x,y,r])
      }
    } else if (menus[0].contains(hit)) {
      const card = hit.closest('[data-kind]')
      blocked.push({site:id+1, center:[x,y], tower:card?.dataset.kind, card:rect(card || hit)})
    }
  }
  if (!blocked.length) return null
  return {blocked, menu:rect(menus[0]), hud:hud.map(el => [el.id || el.className, rect(el)])}
}
"""


def check_closed(game: Campaign) -> None:
    assert not game.page.evaluate("""() => document.querySelector('#panel').open ||
        [...document.querySelectorAll('#build-picker,.build-card')].some(el =>
          el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')"""), "菜单未收起或误入暂停"


def resize(game: Campaign, width: int, height: int) -> None:
    game.page.set_viewport_size({"width": width, "height": height})
    game.page.wait_for_function("""([w,h]) => {
        const c = document.querySelector('#world')
        return innerWidth === w && innerHeight === h &&
          c.width === w * devicePixelRatio && c.height === h * devicePixelRatio
    }""", arg=[width, height], polling=20)


def check_purchase(game: Campaign, offers: list[tuple[str, int]]) -> None:
    game.site(2)
    game.click("#build-picker [data-kind=pod]")
    expect(game.find("#cash")).to_have_text("90")
    expect(game.find('[data-site="2"]')).to_have_attribute("aria-label", "3 号豆荚连射 1 级")
    check_closed(game)
    game.site(2)
    expect(game.find(".manage [data-act=upgrade]")).to_be_visible()
    check_closed(game)
    game.site(2)
    game.site(8)
    expect(game.find("#target-card")).to_be_visible()
    game.site(0)
    overlap = game.page.evaluate(CHECK, [0, offers, 90])
    assert not overlap, ("集火中打开菜单挡住邻台或蜜晶中心", overlap)
    # 爆栗炮仍可预览，点击不能扣费。剩余金币恰好能买一座豆荚连射。
    selector = "#build-picker [data-kind=nut]"
    if not game.touch:
        game.find(selector).hover()
        expect(game.find("#tip")).to_contain_text("爆栗炮")
        expect(game.find("#tip")).to_contain_text("135 金")
    game.try_unaffordable(selector, 135)
    expect(game.find("#cash")).to_have_text("90")
    expect(game.find('[data-site="0"]')).to_have_attribute("aria-label", "1 号空塔位")
    expect(game.find(f"{selector} .price")).to_have_text("135")
    game.click("#build-picker [data-kind=pod]")
    expect(game.find("#cash")).to_have_text("0")
    expect(game.find('[data-site="0"]')).to_have_attribute("aria-label", "1 号豆荚连射 1 级")
    check_closed(game)


def run(browser: Browser, dist: Path, touch: bool, neighbors: list[dict]) -> int:
    def serve(route: Route) -> None:
        request = route.request
        path = (dist / (urlsplit(request.url).path.lstrip("/") or "index.html")).resolve()
        if (request.method == "GET" and request.url.startswith(ORIGIN + "/")
                and path.is_relative_to(dist) and path.is_file()):
            route.fulfill(path=path)
        else:
            route.abort()

    sizes = TOUCH if touch else MOUSE
    width, height = sizes[0]
    with browser.new_context(
        viewport={"width": width, "height": height}, has_touch=touch, is_mobile=touch,
        device_scale_factor=2 if touch else 1, reduced_motion="reduce", service_workers="block",
        storage_state=initial_state(),
    ) as context:
        context.route("**/*", serve)
        page = context.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(5000)
        page.add_init_script(FRAMES)
        page.goto(ORIGIN + "/", wait_until="networkidle")
        game = Campaign(page, touch)
        count = 0
        for index, level in enumerate(LEVELS):
            game.click(".home [data-act=levels]")
            game.click(stage(index))
            expect(game.find("#location")).to_have_text(level["name"])
            page.evaluate("renderStart()")
            check_closed(game)
            sites = [i for i, spot in enumerate(level["sites"]) if "crystal" not in spot]
            offers = [(kind, TOWERS[kind]["ranks"][0]["cost"]) for kind in level["available"]]
            assert len(offers) == 3 and sites
            for width, height in sizes:
                size = f"{width}x{height}"
                site = sites[0]
                try:
                    # 保持菜单开启再换屏，验证位置已重算。关闭后逐台重新打开，实点同一木台收起。
                    game.site(site)
                    resize(game, width, height)
                    overlap = page.evaluate(CHECK, [site, offers, level["gold"]])
                    assert not overlap, ("转屏后菜单挡住邻台或蜜晶中心", overlap)
                    page.keyboard.press("Escape")
                    check_closed(game)
                    game.check_sites()
                    game.click('#wings')
                    game.spark.closed()
                    expect(game.find('#charge')).to_have_text("0")
                    for site in sites:
                        game.site(site)
                        overlap = page.evaluate(CHECK, [site, offers, level["gold"]])
                        if overlap:
                            neighbors.append({"size": size, "level": level["id"], "site": site + 1, **overlap})
                        game.site(site)
                        check_closed(game)
                        count += 1
                    assert not errors, errors
                except Exception as error:
                    page.screenshot(path=OUTPUT / f"failure-{level['id']}-{size}-{site + 1}.png", scale="css")
                    raise AssertionError(f"{level['name']} {size} 第 {site + 1} 号台") from error
            if index == 0:
                resize(game, *sizes[0])
                check_purchase(game, offers)
            game.leave()
        assert not errors, errors
        return count


def main() -> None:
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=DIST, help="指定普通 Web 构建目录")
    dist = parser.parse_args().dist.resolve()
    if not (dist / "index.html").is_file():
        raise FileNotFoundError(dist / "index.html")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    neighbors: list[dict] = []
    with sync_playwright() as p, p.chromium.launch(headless=True) as browser:
        print(f"Chromium {browser.version} 无头模式，{dist.name}，前九关各一星，受控帧")
        total = 0
        for touch in (False, True):
            count = run(browser, dist, touch, neighbors)
            total += count
            print(f"{'模拟触控' if touch else '鼠标'} {len(LEVELS)} 关，{count} 个空台与视口组合，开关、转屏和购买通过")
    report = OUTPUT / "neighbors.json"
    detail = {"build": dist.name, "cases": total, "overlaps": neighbors}
    report.write_text(json.dumps(detail, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"邻台或蜜晶中心被菜单挡住 {len(neighbors)}/{total} 次，台号从 1 起，明细见 {report.relative_to(ROOT)}")
    if neighbors:
        raise AssertionError(f"建塔菜单挡住邻台或蜜晶中心，首处为 {neighbors[0]}")


if __name__ == "__main__":
    main()
