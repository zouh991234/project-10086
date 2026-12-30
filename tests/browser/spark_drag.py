"""实战萤火拖放。塔位、获取资源和消耗均经真实输入，计时与战役脚本共用受控动画帧。"""

import argparse
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

import play
from campaign import FRAMES

SIZES = ((1920, 1080), (1366, 768), (667, 375), (390, 844), (568, 320), (320, 568), (844, 390), (320, 320))


def exercise(browser, url, root, w, h):
    touch = w < 1000
    errors = []
    with browser.new_context(viewport={"width": w, "height": h}, has_touch=touch,
                             is_mobile=touch, device_scale_factor=2 if w == 390 else 1) as ctx:
        ctx.add_init_script(FRAMES + """
          window.gestures = []
          addEventListener("pointerdown", e => {
            if (e.isTrusted && e.target.closest('#wings')) gestures.push(e.pointerType)
          }, true)
        """)
        p = ctx.new_page()
        p.on("pageerror", lambda error: errors.append(str(error)))
        p.goto(url, wait_until="networkidle")
        game = play.Meadow(p, touch)
        get = game.find
        drag = game.spark

        def receipt():
            return p.evaluate("JSON.parse(localStorage.getItem('project10086.run'))")

        def intact():
            drag.closed()
            expect(get("[data-boost-site]")).to_have_count(0)
            expect(get('#charge')).to_have_text('1')
            expect(get('#light-time')).to_be_hidden()
            expect(get('.manage')).to_have_count(0)
            expect(get('#target-card')).to_be_hidden()
            assert not [e for e in receipt()['record'] if e['command']['op'] == 'light']

        def shot(label):
            p.evaluate("renderStart()")
            p.screenshot(path=root/f"{w}x{h}-{label}.png", animations="disabled")

        game.click(".home [data-act=start]")
        for site in (2, 3):
            game.site(site)
            game.click('[data-kind="pod"]')
        game.site(8)
        game.click("#launch")
        p.evaluate("renderStart(); playUntil([135,0,0,0])")
        expect(get("#cash")).to_have_text("45")
        intact()
        # 部分触屏会将灯火旁的松手坐标修正到最近的可点头像，仍以原始落指点为准。
        expect(get("#hero-skill")).to_have_attribute("data-ready", "true")
        game.click("#life")
        expect(get("#hero-skill")).to_have_attribute("data-ready", "true")
        shot("guide")
        # 刚拿起的瞬间必须与拖回取消区可区分，原地松手不加速或消费。
        drag.down()
        expect(get('#spark-drag')).to_have_attribute('data-state', 'held')
        expect(get('#spark-cancel')).to_have_text('拖起')
        expect(get('#spark-cancel.lift')).to_be_visible()
        expect(get('#spark-drag > i .pic')).to_be_visible()
        expect(get('#spark-drag')).to_contain_text('拖到发光的塔上')
        assert not get('#lesson').get_attribute('data-slow')
        shot('pickup')
        drag.up()
        intact()
        game.click("#wings")
        intact()
        game.site(2)
        expect(get('.manage')).to_be_visible()
        sx, sy = drag.down()
        drag.aim(2, 2)
        expect(get('#spark-cancel')).to_have_text('取消')
        expect(get('#spark-cancel.lift')).to_have_count(0)
        cx, cy = drag.center('#spark-cancel')
        assert abs(sx - cx) < 2 and abs(sy - cy) < 2, (sx, sy, cx, cy)
        drag.cancel()
        expect(get('.manage')).to_be_visible()
        game.click('[data-act=deselect]')
        intact()
        drag.down()
        drag.aim(2, 2)
        expect(get("#lesson")).to_be_hidden()
        badges = get("[data-boost-site]")
        expect(badges).to_have_count(2)
        assert sorted(badges.evaluate_all("nodes => nodes.map(n=>n.dataset.boostSite)")) == ["2", "3"]
        for badge in badges.all():
            expect(badge).to_have_text("×2")
            expect(badge).to_be_in_viewport(ratio=1)
        primary = get('[data-boost-site="2"]').bounding_box()
        firefly = get('#spark-drag > i .pic').bounding_box()
        assert primary and firefly
        overlap_x = min(primary["x"] + primary["width"], firefly["x"] + firefly["width"]) - max(primary["x"], firefly["x"])
        overlap_y = min(primary["y"] + primary["height"], firefly["y"] + firefly["height"]) - max(primary["y"], firefly["y"])
        assert min(overlap_x, overlap_y) <= 1, (primary, firefly)
        shot("link")
        drag.site(0)
        expect(get("#spark-drag")).to_have_attribute("data-state", "empty")
        expect(get('[data-boost-site]')).to_have_count(0)
        shot("empty")
        drag.up()
        intact()

        drag.down()
        drag.aim(3, 2)
        drag.move(*drag.center("#spark-cancel"), steps=4)
        expect(get("#spark-drag")).to_have_attribute("data-state", "cancel")
        shot("cancel")
        drag.up()
        intact()
        # 取消后马上点按，不能因上一个手势丢失下一次输入。
        game.click('[data-act=pause]')
        expect(get('#panel')).to_be_visible()
        assert receipt()['tick'] == 135
        game.click('#panel .middle')
        p.evaluate('renderStart()')
        drag.down()
        drag.aim(2, 2)
        drag.move(*drag.center('[data-act=speed]'), steps=2)
        drag.up()
        intact()
        expect(get('#speed')).to_have_text('1×')

        drag.down()
        drag.aim(2, 2)
        p.keyboard.press("Escape")
        drag.closed()
        drag.up()
        expect(get("#panel")).to_be_hidden()
        intact()

        if touch:
            drag.down()
            drag.aim(2, 2)
            drag.cdp.send('Input.dispatchTouchEvent', {'type':'touchCancel','touchPoints':[]})
            drag.cdp.detach()
            drag.cdp = None
            intact()

            drag.down()
            drag.aim(2, 2)
            x, y = drag.position
            x2, y2 = drag.center("[data-act=hero]")
            drag.cdp.send('Input.dispatchTouchEvent', {'type':'touchStart',
                          'touchPoints':[{'x':x, 'y':y, 'id':0}, {'x':x2, 'y':y2, 'id':1}]})
            drag.closed()
            drag.up()
            intact()
            expect(get('#hero-skill')).to_have_attribute("data-ready", "true")
        else:
            drag.down()
            drag.aim(2, 2)
            p.evaluate("""() => {
                const frame=document.createElement('iframe')
                frame.id='outside'
                document.body.append(frame)
                frame.contentWindow.focus()
            }""")
            expect(get('#panel')).to_be_visible()
            drag.up()
            intact()
            p.evaluate("document.querySelector('#outside').remove()")
            game.click("#panel .middle")
            p.evaluate("renderStart()")

        p.keyboard.press("l")
        expect(get('#spark-drag')).to_have_attribute('data-site','2')
        x, y = drag.center('#targets [data-site="2"]')
        x2, y2 = drag.center('#targets [data-site="3"]')
        arrow = ('Right' if x2 > x else 'Left') if abs(x2-x) > abs(y2-y) else ('Down' if y2 > y else 'Up')
        p.keyboard.press("Arrow" + arrow)
        expect(get('#spark-drag')).to_have_attribute('data-site','3')
        p.keyboard.press("Escape")
        intact()

        if w == 320 and h == 320:
            p.keyboard.press("l")
            p.keyboard.press("Arrow" + arrow)
            p.keyboard.press("Enter")
        else:
            drag.down()
            drag.aim(2, 2)
            drag.aim(3, 2)
            drag.up()
        drag.closed()
        expect(get("#charge")).to_have_text("0")
        expect(get("#light-time")).to_have_attribute("data-count", "2")
        expect(get("#light-time")).to_have_text("×2 6s")
        expect(get('.manage')).to_have_count(0)
        expect(get('#target-card')).to_be_hidden()
        game.click('[data-act=pause]')
        expect(get('#panel')).to_be_visible()
        lights = [e for e in receipt()["record"] if e["command"]["op"] == "light"]
        assert len(lights) == 1 and lights[0]["tick"] == 135 and lights[0]["command"]["site"] == 3, lights
        assert set(p.evaluate("gestures")) == ({"touch"} if touch else {"mouse"})
        assert not errors, errors
        print(w, h, "两塔预览、空地和红区取消、连续操作、中断、方向键换塔及第 135 步一次点灯通过", flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=play.DIST)
    parser.add_argument('--sizes', nargs='+')
    args = parser.parse_args()
    root = play.ROOT/'test-results'/'spark-drag'/args.dist.name
    root.mkdir(parents=True, exist_ok=True)
    sizes = [tuple(map(int, s.split('x'))) for s in args.sizes] if args.sizes else SIZES
    with patch.object(play, 'DIST', args.dist.resolve()), play.serve_build() as url, sync_playwright() as pw:
        with pw.chromium.launch(headless=True, args=['--mute-audio']) as browser:
            print(browser.version)
            for width, height in sizes:
                exercise(browser, url, root, width, height)
