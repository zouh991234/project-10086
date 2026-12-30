"""npm run campaign 后，对照普通 Web 包从营地续玩第十关的前台等待时间。"""

import argparse
import json
import statistics
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

import medals
from play import ROOT, Meadow
from startup import SCREENS

# 从可信的开始按键到战场首次完成布局、下一次绘制回调。保留游戏正常时钟。
MEASURE = """
addEventListener('click', e => {
  if (!e.isTrusted || !e.target.closest('.home [data-act=start]')) return
  const start = performance.now()
  const mounted = new MutationObserver(() => {
    if (!document.querySelector('#game.playing #hero-skill')) return
    mounted.disconnect()
    const ready = performance.now() - start
    requestAnimationFrame(() => {
      if (document.querySelector('#world').getBoundingClientRect().height)
        window.resumeSample = {ready, frame: performance.now() - start}
    })
  })
  mounted.observe(document.querySelector('#ui'), {childList:true})
}, true)
"""


def checkpoint():
    run = json.loads((ROOT / 'test-results/campaign.json').read_text(encoding='utf8'))['runs'][-1]
    plan = run['attempts'][0]
    assert run['id'] == 'sanctum' and plan['stars'] == 3
    tick = plan['ticks'] - 120
    commands = [e for e in plan['record'] if e['tick'] <= tick]
    return dict(version=1, levelId=run['id'], seed=plan['seed'], tick=tick, speed=1, record=commands)


def sample(browser, screen, data, root):
    w, h, touch = SCREENS[screen]
    errors = []
    # 两边均先等营地预读结束，使用内存里的合成游客记录，不连接外网或用户目录。
    with patch.object(medals, 'DIST', root), browser.new_context(
        storage_state=data, viewport={'width': w, 'height': h}, has_touch=touch, is_mobile=touch,
        device_scale_factor=2 if touch else 1, service_workers='block',
    ) as ctx:
        ctx.route('**/*', medals.serve)
        page = ctx.new_page()
        page.set_default_timeout(7000)
        page.add_init_script(MEASURE)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(medals.ORIGIN, wait_until='networkidle')
        game = Meadow(page, touch)
        start = '.home [data-act=start]'
        expect(game.find(start)).to_contain_text('继续第 10 波')
        game.click(start)
        marks = page.wait_for_function('window.resumeSample').json_value()
        expect(game.find('#location')).to_have_text('星灯古树')
        expect(game.find('#wave')).to_contain_text('10 / 10')
        expect(game.find('#launch')).to_be_hidden()
        expect(game.find('[data-act=pause]')).to_be_visible()
        assert not errors, errors
        return marks


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('old', type=Path)
    parser.add_argument('new', type=Path)
    parser.add_argument('--runs', type=int, default=5)
    parser.add_argument('--output', type=Path, default=ROOT/'test-results/startup/resume.json')
    args = parser.parse_args()
    builds = {'old': args.old.resolve(), 'new': args.new.resolve()}
    if args.runs < 1 or any(not (root/'index.html').is_file() for root in builds.values()):
        parser.error('需要两份普通 Web 包和正整数轮次')
    data = medals.initial_state()
    run = checkpoint()
    data['origins'][0]['localStorage'].append({'name': 'project10086.run', 'value': json.dumps(run)})
    samples = {s: {label: [] for label in builds} for s in SCREENS}
    with sync_playwright() as pw, pw.chromium.launch(headless=True, args=['--mute-audio']) as browser:
        for i in range(args.runs):
            for j, screen in enumerate(SCREENS):
                for label in list(builds)[::(-1 if (i+j) % 2 else 1)]:
                    marks = sample(browser, screen, data, builds[label])
                    samples[screen][label].append(marks)
        medians = {
            s: {name: {k: round(statistics.median(x[k] for x in runs), 2)
                       for k in ('ready', 'frame')} for name, runs in groups.items()}
            for s, groups in samples.items()
        }
        report = dict(chromium=browser.version, tick=run['tick'], samples=samples, medians=medians)
        print('Chromium', browser.version, '第', run['tick'], '步，各项毫秒中位数', medians)
        args.output.parent.mkdir(exist_ok=True, parents=True)
        args.output.write_text(json.dumps(report, indent=2), encoding='utf8')


if __name__ == '__main__':
    main()
