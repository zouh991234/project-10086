"""对照两份普通 Web 包续玩古树的前台等待时间。默认用两包都认识的旧 v1 第 6317 步。

两包都支持 v5 时可先运行 npm run campaign，再加 --current 比较现行主案。
"""

import argparse
import json
import statistics
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

import medals
from finale_migration import classic_finale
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


def checkpoint(current: bool = False) -> dict:
    if not current:
        # 沿用 0.9.0 的 32 条操作。古树旧阵不卖塔，末波两次点灯后距三星还有 120 步。
        orders = classic_finale()['record']
        orders.extend([{'tick': tick, 'command': {'op': 'light', 'site': site}} for tick, site in [(6070, 3), (6250, 2)]])
        return dict(version=1, levelId='sanctum', seed=10086, tick=6317, speed=1, record=orders)
    run = json.loads((ROOT / 'test-results/campaign.json').read_text(encoding='utf8'))['runs'][-1]
    assert run['id'] == 'sanctum'
    plan = run['attempts'][0]
    assert any(e['command'].get('kind') == 'pod' for e in plan['record']), '请用当前版本运行 npm run campaign'
    assert plan['stars'] == 3 and plan['seed'] == 10086
    tick = plan['ticks'] - 120
    commands = [e for e in plan['record'] if e['tick'] <= tick]
    return dict(version=5, guardian=None, levelId='sanctum', seed=plan['seed'], tick=tick, speed=1, record=commands)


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
    parser.add_argument('--current', action='store_true', help='两包均支持 v5 时使用当前战役的纯塔断点')
    parser.add_argument('--runs', type=int, default=5)
    parser.add_argument('--output', type=Path, default=ROOT/'test-results/startup/resume.json')
    args = parser.parse_args()
    builds = {'old': args.old.resolve(), 'new': args.new.resolve()}
    if args.runs < 1 or any(not (root/'index.html').is_file() for root in builds.values()):
        parser.error('需要两份普通 Web 包和正整数轮次')
    data = medals.initial_state()
    run = checkpoint(args.current)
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
        report = dict(chromium=browser.version, version=run['version'], tick=run['tick'], samples=samples, medians=medians)
        print('Chromium', browser.version, f"v{run['version']} 第 {run['tick']} 步，各项毫秒中位数", medians)
        args.output.parent.mkdir(exist_ok=True, parents=True)
        args.output.write_text(json.dumps(report, indent=2), encoding='utf8')


if __name__ == '__main__':
    main()
