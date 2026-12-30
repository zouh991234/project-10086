"""实玩晴风草甸，核对萤火与拖回取消圈的原位触点、塔管理栏和波次操作。"""

import argparse
import json
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

import play
from campaign import FRAMES
from tower_label import LAYOUT

SIZES = ((1366, 768), (1920, 1080), (961, 540), (960, 540), (844, 390), (667, 375),
         (568, 320), (551, 320), (550, 320), (601, 660), (600, 660), (390, 844), (320, 568))

# 同一按钮的角标可以伸出边框。不同操作之间还要核对不接收输入的图标、文字和取消圈。
MEASURE = """
stress => {
  const checkTower = """ + LAYOUT + """
  const visible = el => el.checkVisibility({visibilityProperty:true, opacityProperty:true})
  const center = el => {
    const r = el.getBoundingClientRect()
    return [r.x + r.width / 2, r.y + r.height / 2]
  }
  const wings = document.querySelector('#wings')
  const points = {}, issues = []
  const read = label => {
    points[label] = center(wings)
    const boxes = []
    for (const zone of [
      '#wings, #charge, #light-time, #spark-cancel, #wings .drag-label',
      '#shop .wood', '#tip', '#location', '#spark-drag .spark-tag',
      '#launch, #cycle, #forecast, #forecast .pic', '.controls', '.resource-bar', '.wave-plaque'
    ]) {
      for (const el of document.querySelectorAll(zone)) {
        if (!visible(el)) continue
        const r = el.getBoundingClientRect(), name = el.id || el.className
        if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
          issues.push([label, name, '越界'])
        for (const [other, id, b] of boxes) {
          if (zone !== other && Math.min(r.right, b.right) > Math.max(r.left, b.left) + 0.5 &&
              Math.min(r.bottom, b.bottom) > Math.max(r.top, b.top) + 0.5)
            issues.push([label, name, '重叠', id])
        }
        boxes.push([zone, name, r])
      }
    }
    for (const el of document.querySelectorAll('.dock button')) {
      if (!visible(el)) continue
      if (!el.contains(document.elementFromPoint(...center(el))))
        issues.push([label, el.dataset.act, '中心被挡'])
      if (el.matches('#wings, #shop button') && Math.min(el.offsetWidth, el.offsetHeight) < 44)
        issues.push([label, el.dataset.act, '触点不足 44px', el.offsetWidth, el.offsetHeight])
    }
    const manage = document.querySelector('.manage')
    if (manage && visible(manage)) {
      const error = checkTower(manage)
      if (error) issues.push([label, error])
    }
  }
  if (!visible(wings)) throw Error('萤火入口不可见')
  read('wings')
  const cancel = document.querySelector('#spark-cancel')
  if (visible(cancel)) points.cancel = center(cancel)

  // 只扩展当前标价的数字，不修改余额、指令或塔种配置。在同一帧还原后再操作。
  if (stress) {
    const tags = document.querySelectorAll('#shop button small, .sell-prompt > span')
    const labels = [...tags].map(el => el.lastChild)
    const saved = labels.map(node => node.data)
    if (!labels.length || saved.some(text => !/[0-9]/.test(text))) throw Error('缺少标价')
    try {
      for (const n of [3, 4, 5]) {
        labels.forEach((node, i) => node.data = saved[i].replace(/[0-9]+/, '8'.repeat(n)))
        read(n + '位标价')
      }
    } finally {
      labels.forEach((node, i) => node.data = saved[i])
    }
  }
  return {points, issues}
}
"""


def exercise(browser, url, w, h, evidence):
    touch = w < 1000
    size = f"{w}x{h}"
    with browser.new_context(viewport=dict(width=w, height=h), has_touch=touch, is_mobile=touch,
                             device_scale_factor=2 if w == 390 else 1, service_workers="block") as ctx:
        ctx.add_init_script(FRAMES)
        ctx.route("**/*", lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
        page = ctx.new_page()
        page.set_default_timeout(5000)
        errors, states = [], {}
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url, wait_until="networkidle")
        game = play.Meadow(page, touch)
        find, click, drag = game.find, game.click, game.spark

        def sample(name, *, prices=False):
            states[name] = page.evaluate(MEASURE, prices)
            if evidence and name in ("ready", "pod", "sell", "picked", "aim", "break"):
                page.screenshot(path=evidence / f"{size}-{name}.png", animations="disabled")

        click(".home [data-act=start]")
        page.evaluate("renderStart()")
        expect(find(".hud")).to_have_css("opacity", "1")
        sample("ready")
        # 布阵时卖塔全额退回，三种塔复用同一木台和同一初始锚点。
        for kind in ("nut", "bell", "pod"):
            game.site(2)
            expect(find("#build-picker .build-card")).to_have_count(3)
            sample(f"empty-{kind}")
            click(f"[data-kind={kind}]")
            expect(find("#build-picker")).to_be_hidden()
            sample(f"built-{kind}")
            game.site(2)
            expect(find(".manage")).to_be_visible()
            sample(kind, prices=True)
            if kind != "pod":
                click("[data-act=sell]")
                click("[data-act=sell-now]")
                expect(find("#cash")).to_have_text("180")

        click("[data-act=upgrade]")
        expect(find(".tower-name")).to_contain_text("2 级")
        sample("upgraded", prices=True)
        click("[data-act=sell]")
        expect(find(".sell-prompt")).to_be_visible()
        sample("sell", prices=True)
        click("[data-act=cancel-sell]")
        expect(find(".manage")).to_be_visible()
        sample("cancel")
        click("[data-act=deselect]")
        expect(find("#shop")).to_be_empty()
        sample("deselect")

        game.site(8)
        click("#launch")
        page.evaluate("renderStart(); playUntil([5,0,0,0])")
        expect(find("#cycle")).to_be_visible()
        sample("attack")
        page.evaluate("playUntil([300,0,0,0])")
        expect(find("#wings .drag-label")).to_be_visible()
        expect(find("#wings .drag-label")).to_have_text("拖萤火")
        sample("charged")
        game.site(2)
        expect(find(".manage")).to_be_visible()
        sample("picked", prices=True)
        drag.down()
        drag.aim(2, 1)
        expect(find(".manage")).to_be_hidden()
        hidden = w <= 960 or h * 10 >= w * 11
        assert find(".wave-actions").is_hidden() == hidden, size
        sample("aim")
        # 拖动触发首关慢放，保持手势跨过波次边界，再拖回红圈。
        page.evaluate("playUntil([500,0,0,0])")
        expect(find("#spark-drag")).to_contain_text("记得开波")
        sample("aim-break")
        drag.cancel()
        expect(find(".manage")).to_be_visible()
        expect(find("#launch")).to_be_visible()
        sample("break")
        click("[data-act=deselect]")
        sample("clear")
        drag.drop(2, 1)
        expect(find("#launch")).to_contain_text("趁亮开波")
        sample("boost")
        click("#launch")
        expect(find("#wave")).to_have_text("第 2 / 10 波")
        sample("next")

        if evidence:
            (evidence / f"{size}.json").write_text(json.dumps(states, ensure_ascii=False, indent=2), encoding="utf8")
        points = [point for state in states.values() for point in state["points"].values()]
        dx, dy = (max(axis) - min(axis) for axis in zip(*points))
        issues = {key: state["issues"] for key, state in states.items() if state["issues"]}
        print(f"{size} {'模拟触控' if touch else '鼠标'} {len(points)} 个中心，最大偏移 ({dx:.2f}, {dy:.2f}) px",
              flush=True)
        assert dx <= 1 and dy <= 1 and not issues and not errors, (size, dx, dy, issues, errors)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=play.DIST)
    parser.add_argument("--sizes", nargs="+")
    parser.add_argument("--evidence", type=Path, help="另存位置明细与操作截图的目录")
    args = parser.parse_args()
    if args.evidence:
        args.evidence.mkdir(parents=True, exist_ok=True)
    sizes = [tuple(map(int, s.split("x"))) for s in args.sizes] if args.sizes else SIZES
    with patch.object(play, "DIST", args.dist.resolve()), play.serve_build() as url, sync_playwright() as pw:
        with pw.chromium.launch(headless=True) as chromium:
            print("Chromium", chromium.version, args.dist.name)
            for width, height in sizes:
                exercise(chromium, url, width, height, args.evidence)
