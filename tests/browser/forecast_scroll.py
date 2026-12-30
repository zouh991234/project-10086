"""空白游客清晶后查看来袭预告，检查卷轴裁切、触点和转屏位置。"""

import argparse
from pathlib import Path
from unittest.mock import patch

import medals
import play
from picker import resize
from playwright.sync_api import Browser, expect, sync_playwright
from rush import ACCEPT, DECLINE

OUT = play.ROOT / "test-results" / "forecast-scroll"
PAPER = "#panel .paper"
CLOSE = "#panel .close"


def open_offer(game: play.Meadow) -> None:
    # 沿用 rush_resume 的草甸清晶顺序，在同一局停到首次可以合波。
    game.click(".home [data-act=start]")
    game.ready()
    game.click("[data-act=speed]")
    game.purchase(2, 90, 80, build="pod")
    game.click("#launch")
    game.site(8)
    game.purchase(0, 90, build="pod")
    game.site(7)
    game.advance(until="#launch:not([hidden])")
    game.click("#launch")
    game.purchase(3, 135, build="nut")
    game.site(9)
    game.advance(until="#charge", minimum=3)
    game.purchase(4, 90, build="pod")
    game.site(10)
    game.purchase(3, 110)
    game.advance(240, until=".wave-plaque.rush-ready")
    game.click(".wave-plaque")
    expect(game.find("#panel-title")).to_have_text("来袭预告")
    expect(game.find(DECLINE)).to_have_text("先守本波")
    expect(game.find(ACCEPT)).to_have_text("提前迎战")


# 先等滚动事件记录相对进度，再转屏。edge 把两枚按钮移到卷轴上沿，复现标题压住按钮的位置。
SCROLL = """
(paper, mark) => {
  const range = paper.scrollHeight - paper.clientHeight
  if (range <= 0) throw Error('预告没有可滚动的内容')
  const offset = selector => paper.querySelector(selector).getBoundingClientRect().top
    - paper.getBoundingClientRect().top - paper.clientTop + paper.scrollTop
  const before = paper.scrollTop
  paper.scrollTop = {top: 0, edge: offset('.rush-choices') - 6,
    third: offset('.forecasts article:nth-child(3)') - 2, middle: range / 2, bottom: range}[mark]
  if (paper.scrollTop !== before)
    return new Promise(resolve => paper.addEventListener('scroll', () => resolve(), {once: true}))
}
"""

CHECK = """
(paper, mark) => {
  const title = document.querySelector('#panel-title'), close = document.querySelector('#panel .close')
  const box = e => e.getBoundingClientRect()
  const p = box(paper), t = box(title), c = box(close)
  const check = (e, bounds) => {
    const r = box(e), x = r.left + r.width / 2
    if (r.top < bounds.top - 1 || r.bottom > bounds.bottom + 1 ||
        r.left < bounds.left - 1 || r.right > bounds.right + 1 ||
        (e.matches('button') && (r.width < 44 || r.height < 44)))
      throw Error(e.innerText + ' 越界或触点过小 ' + JSON.stringify(r))
    for (const y of [r.top + 4, r.top + r.height / 2, r.bottom - 4])
      if (!e.contains(document.elementFromPoint(x, y))) throw Error(e.innerText + ' 被遮挡 ' + y)
  }
  const screen = {top: 0, left: 0, right: innerWidth, bottom: innerHeight}
  check(title, screen)
  check(close, screen)
  if (t.right > c.left || Math.max(t.bottom, c.bottom) > p.top || p.bottom > innerHeight ||
      paper.scrollWidth > paper.clientWidth + 1)
    throw Error('预告与标题、关闭键重叠或溢出 ' + JSON.stringify({p, t, c}))
  if (mark === 'top' || mark === 'edge') {
    for (const button of paper.querySelectorAll('.rush-choices button')) check(button, p)
    if (mark === 'top') check(paper.querySelector('#rush-stars'), p)
  }
  const rows = [...paper.querySelectorAll('.forecasts article')]
  if (mark === 'third') check(rows[2], p)
  if (mark === 'bottom') check(rows.at(-1), p)
  if (mark === 'middle' && !rows.some(e => box(e).top >= p.top && box(e).bottom <= p.bottom))
    throw Error('卷轴中间没有完整编队')
  return paper.scrollTop / (paper.scrollHeight - paper.clientHeight)
}
"""


def exercise(browser: Browser, width: int, height: int, touch: bool) -> None:
    with browser.new_context(viewport={"width": width, "height": height}, has_touch=touch, is_mobile=touch,
                             reduced_motion="reduce", service_workers="block") as context:
        context.route("**/*", medals.serve)
        context.add_init_script(play.FRAMES)
        page = context.new_page()
        page.set_default_timeout(6000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(medals.ORIGIN, wait_until="networkidle")
        game = play.Meadow(page, touch)
        open_offer(game)
        paper = game.find(PAPER)
        expect(game.find(CLOSE)).to_be_focused()
        expect(game.find(".forecasts article").last).to_contain_text("暮冠兽")
        for w, h in ([(width, height), (height, width)] if touch else [(width, height)]):
            if (w, h) != (width, height):
                resize(game, w, h)
            for mark in ("top", "edge", "third", "middle", "bottom"):
                paper.evaluate(SCROLL, mark)
                ratio = paper.evaluate(CHECK, mark)
                if mark in ("top", "middle", "bottom"):
                    assert abs(ratio - {"top": 0, "middle": 0.5, "bottom": 1}[mark]) < 0.01, (mark, ratio)
                page.screenshot(path=OUT / f"{w}x{h}-{mark}.png", animations="disabled", scale="css")
                if touch and mark in ("middle", "bottom"):
                    for target in ((h, w), (w, h)):
                        resize(game, *target)
                        after = paper.evaluate(CHECK, mark)
                        assert abs(after - ratio) < 0.01, (mark, target, ratio, after)
            print(f"{w}×{h} 标题、关闭键、合波按钮、第三行与末波可见")
        game.click(CLOSE)
        expect(game.find("#panel")).to_be_hidden()
        game.click(".wave-plaque")
        assert paper.evaluate(CHECK, "top") == 0
        paper.evaluate(SCROLL, "edge")
        game.click(DECLINE)
        game.click(".wave-plaque")
        game.click(ACCEPT)
        expect(game.find("#wave")).to_contain_text("波同守")
        assert not errors, errors


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, default=play.DIST)
    dist = parser.parse_args().dist.resolve()
    if not (dist / "index.html").is_file():
        raise FileNotFoundError(dist / "index.html")
    OUT.mkdir(parents=True, exist_ok=True)
    with patch.object(medals, "DIST", dist), sync_playwright() as pw:
        with pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
            print(f"Chromium {browser.version}，空白游客，受控帧，鼠标与模拟触控")
            exercise(browser, 1366, 768, False)
            exercise(browser, 844, 390, True)


if __name__ == "__main__":
    main()
