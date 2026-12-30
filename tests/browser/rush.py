"""以正式模拟器给出的时序实玩两关，检查关卡成绩和每次主动合波。"""

import argparse
import json
import re
import subprocess
from pathlib import Path
from unittest.mock import patch

import medals
import play
from campaign import Campaign, FRAMES
from playwright.sync_api import expect, sync_playwright

ACCEPT = '#panel [data-act=rush]'
DECLINE = '#panel .rush-box [data-act=keep-playing]'
OUT = play.ROOT / 'test-results' / 'rush'


def receipt(page):
    return page.evaluate("JSON.parse(localStorage.getItem('project10086.run'))")


def advance(page, tick):
    assert page.evaluate('n=>playUntil([n,0,0,0])', tick) == [tick, '']


def offer(game, origin, tick, *, accept):
    page, find = game.page, game.find
    trigger = '#forecast' if find('#forecast').is_visible() else '.wave-plaque'
    expect(find(trigger)).to_have_class(re.compile(r'\brush-ready\b'))
    game.click(trigger)
    expect(find('#panel-title')).to_have_text('来袭预告')
    expect(find(ACCEPT)).to_be_visible()
    expect(find('#rush-stars')).to_contain_text('仍可拿三星')
    if find('#location').text_content() == '风车麦丘':
        expect(find('#rush-stars')).not_to_contain_text('炫彩')
    assert receipt(page)['tick'] == tick
    assert not find(ACCEPT).evaluate('b=>b===document.activeElement')
    assert page.evaluate("""() => {
      const paper = document.querySelector('.paper')
      for (const selector of ['.rush-line','#rush-rule','.rush-choices','#rush-stars']) {
        const e = paper.querySelector(selector)
        const r = e.getBoundingClientRect(), p = paper.getBoundingClientRect()
        if (e.scrollWidth > e.clientWidth+1 || r.bottom > p.bottom || r.top < p.top) return false
      }
      return true
    }""")
    if origin:
        page.screenshot(path=OUT/f'{origin}-preview.png', animations='disabled', scale='css')
    game.click(ACCEPT if accept else DECLINE)
    expect(find('#panel')).to_be_hidden()
    page.evaluate('renderStart()')
    if not accept:
        assert not any(e['command']['op'] == 'rush' for e in receipt(page)['record'])
        return
    run = receipt(page)
    assert run['version'] == 4 and run['guardian'] == 'guo'
    assert run['record'][-1] == {'tick': tick, 'command': {'op': 'rush'}}
    expect(find('#wave')).to_contain_text('＋')
    expect(find('#forecast.rush-ready')).to_have_count(0)


def campaign(browser, width, height, plans):
    touch = width < 1000
    with browser.new_context(viewport={'width': width, 'height': height}, is_mobile=touch, has_touch=touch,
                             service_workers='block', reduced_motion='reduce') as context:
        context.route('**/*', medals.serve)
        context.add_init_script(FRAMES)
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_default_timeout(6000)
        game = Campaign(page, touch)
        find = page.locator
        for i, plan in enumerate(plans):
            page.goto(medals.ORIGIN, wait_until='networkidle')
            game.click('.home [data-act=start]')
            expect(find('#location')).to_have_text(medals.LEVELS[i]['name'])
            page.evaluate('renderStart()')
            game.focus = None
            joins = 0
            for j, event in enumerate(plan['record']):
                tick, command = event['tick'], event['command']
                advance(page, tick)
                if command['op'] == 'rush':
                    key = f'{width}x{height}-{i+1}' if not joins else ''
                    if key:
                        page.screenshot(path=OUT/f'{key}-field.png', animations='disabled', scale='css')
                        offer(game, key, tick, accept=False)
                    offer(game, '', tick, accept=True)
                    # 读入两次预告会有额外暂停和继续，其他输入必须逐步相同。
                    actual = [e for e in receipt(page)['record'] if e['command']['op'] not in ('pause', 'resume')]
                    assert actual == plan['record'][:j+1], (tick, actual)
                    joins += 1
                else:
                    game.command(command)
            assert joins == len(plan['joins']) > 0
            advance(page, plan['tick']-1)
            assert page.evaluate('n=>playUntil([n,0,0,0])', plan['tick']) == [plan['tick'], 'result']
            expect(find('.outcome .earned')).to_have_count(plan['stars'])
            expect(find('.criterion').first).to_contain_text(f'合波 {joins} 次')
            page.screenshot(path=OUT/f'{width}x{height}-{i+1}-win.png', animations='disabled', scale='css')
            expect(find('#life')).to_have_text(str(plan['hearts']))
            expect(find('#cash')).to_have_text(str(plan['gold']))
            page.wait_for_function("!localStorage.getItem('project10086.run')", polling=30)
            print(width, height, '第', i+1, '关，', joins, '次合波，第', plan['tick'], '步三星')
        assert not errors, errors


def check_window(browser, scenario, width, height):
    key = scenario['id']
    plan = scenario['single'] if key == 'marsh' else scenario['rush']
    tick = plan['joins'][0]['tick']
    run = dict(version=1, levelId=key, seed=scenario['seed'], speed=1, tick=tick,
               record=[e for e in plan['record'] if e['tick'] <= tick and e['command']['op'] != 'rush'])
    data = medals.initial_state()
    data['origins'][0]['localStorage'].append({'name': 'project10086.run', 'value': json.dumps(run)})
    touch = width < 1000
    with browser.new_context(storage_state=data, viewport={'width': width, 'height': height},
                             has_touch=touch, is_mobile=touch, reduced_motion='reduce') as context:
        context.route('**/*', medals.serve)
        context.add_init_script(FRAMES)
        page = context.new_page()
        page.goto(medals.ORIGIN, wait_until='networkidle')
        game = Campaign(page, touch)
        game.click('.home [data-act=start]')
        expect(game.find('#world')).to_be_visible()
        page.evaluate('renderStart()')
        if key == 'mill':
            # 手指按在合波入口时本波结束，松开不能误触刚出现的开波按钮。
            trigger = '#forecast' if game.find('#forecast').is_visible() else '.wave-plaque'
            expect(game.find(trigger)).to_have_class(re.compile(r'\brush-ready\b'))
            x, y = game.spark.center(trigger)
            if touch:
                cdp = context.new_cdp_session(page)
                cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
            else:
                page.mouse.move(x, y)
                page.mouse.down()
            assert page.evaluate('playUntil([23,0,0,0])') == [23, '']
            expect(game.find('#launch')).to_be_visible()
            if touch:
                cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
                cdp.detach()
            else:
                page.mouse.up()
            expect(game.find('#launch')).to_be_visible()
            expect(game.find(ACCEPT)).to_have_count(0)
            assert receipt(page)['version'] == 1
            assert [e for e in receipt(page)['record'] if e['command']['op'] != 'pause'] == run['record']
            # 如果入口恰好过期，预告仍能走普通开波。必须再确认，不把错过的合波算入本局。
            if not game.find('#panel').is_visible():
                game.click('.wave-plaque')
            quick = '#panel [data-act=launch-next]'
            expect(game.find(quick)).to_have_text('开第 3 波')
            expect(game.find('.rush-line')).to_contain_text('第 2 波已结束')
            game.click(DECLINE)
            expect(game.find('#launch')).to_be_visible()
            game.click('.wave-plaque')
            game.click(quick)
            expect(game.find('#wave')).to_have_text('第 3 / 8 波')
            assert receipt(page)['version'] == 1
            ops = [e for e in receipt(page)['record'] if e['command']['op'] not in ('pause', 'resume')]
            assert ops == [*run['record'], {'tick': tick + 23, 'command': {'op': 'launch'}}]
            return
        offer(game, f'{key}-{width}x{height}', tick, accept=False)
        game.click('.wave-plaque')
        expect(game.find('.rush-risk')).to_contain_text('红桥')
        page.keyboard.press('Escape')
        expect(game.find('#panel')).to_be_hidden()
        assert receipt(page)['version'] == 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=play.DIST)
    parser.add_argument('--study', type=Path, help='复用本次 tools/rush-study.ts --json 输出')
    args = parser.parse_args()
    report = json.loads(args.study.read_text(encoding='utf-8-sig') if args.study else subprocess.check_output(
        ['node', '--import', 'tsx', 'tools/rush-study.ts', '--json'], cwd=play.ROOT))
    cases = {(v['id'], v['budget']): v for v in report['cases'] if v['route'] == '主动清晶' and v['seed'] == 10086}
    plans = [cases[(key, 'full')]['rush'] for key in ('meadow', 'mill')]
    assert all(p['stars'] == 3 for p in plans)
    OUT.mkdir(parents=True, exist_ok=True)
    with patch.object(medals, 'DIST', args.dist.resolve()), sync_playwright() as pw:
        with pw.chromium.launch(headless=True, args=['--mute-audio']) as browser:
            print(browser.version, '新游客，两关，鼠标和触控模拟，受控战斗帧')
            for w, h in [(1366, 768), (390, 844), (667, 375)]:
                campaign(browser, w, h, plans)
            for w, h in [(320, 320), (320, 568), (390, 844), (568, 320), (960, 540)]:
                check_window(browser, cases['marsh', 'low'], w, h)
            for w, h in [(1366, 768), (390, 844), (667, 375)]:
                check_window(browser, cases['mill', 'full'], w, h)
            print('第二关按住至合波窗口结束，三种尺寸松手不误开波，无多余战斗命令')
            print('第八关合波风险提示、取消、Esc 关闭及 v1 断点保持通过，使用合成进度')


if __name__ == '__main__':
    main()
