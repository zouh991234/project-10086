"""用 dist 首关的真实浏览器帧时间和独立测试存档记录冷启动、帧间隔与重开。"""

import argparse
import json
import statistics
import time
from pathlib import Path

from playwright.sync_api import sync_playwright
from heap_metrics import heap_summary
from play import Meadow, serve_build

MEASURE = """
(() => {
  const raw = window.requestAnimationFrame.bind(window);
  const initial = performance.now();
  const meter = window.measurement = { interval:[], cost:[], last:0, menu:0, field:0 };
  window.stopMeasurement = () => {
    window.requestAnimationFrame = raw;
    delete window.measurement;
    delete window.stopMeasurement;
    return meter;
  };
  const watch = new MutationObserver(() => {
    if (!meter.menu && document.querySelector('[data-act=start]')) meter.menu=performance.now()-initial;
    if (!meter.field && document.querySelector('[data-site]')) meter.field=performance.now()-initial;
    if (meter.menu && meter.field) watch.disconnect();
  });
  watch.observe(document,{subtree:true,childList:true});
  window.requestAnimationFrame = callback => raw(timestamp => {
    const before=performance.now();
    callback(timestamp);
    if (meter.last && meter.last!==timestamp) meter.interval.push(timestamp-meter.last);
    meter.last=timestamp;
    meter.cost.push(performance.now()-before);
  });
})()
"""


def quantile(values, point):
    return round(sorted(values)[int((len(values) - 1) * point)], 3)


def wait_and_release(page, selector):
    # wait_for_selector 返回的句柄会保留旧页面节点，影响多次重开后的内存取样。
    element = page.wait_for_selector(selector)
    assert element
    element.dispose()


def report(browser, url, width, height, touch, seconds, restarts, *, snapshots=False):
    ctx = browser.new_context(viewport={'width':width,'height':height},has_touch=touch,
                              device_scale_factor=2 if touch else 1, is_mobile=touch)
    page = ctx.new_page()
    page.set_default_timeout(9000)
    page.add_init_script(MEASURE)
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    perf = ctx.new_cdp_session(page)
    controls = Meadow(page,touch)

    def memory():
        # 等过场动画和音效完成，先让临时引用失效，再观察仍被引用的节点。
        page.wait_for_timeout(360)
        page.request_gc()
        page.wait_for_timeout(110)
        perf.send('HeapProfiler.collectGarbage')
        heap = perf.send('Runtime.getHeapUsage')
        nodes = perf.send('Memory.getDOMCounters')
        return { 'heapMiB':round(heap['usedSize']/1048576,3),
                 'liveElements':page.locator('*').count(), **nodes }

    try:
        page.goto(url,wait_until='domcontentloaded')
        wait_and_release(page, '[data-act=start]')
        controls.click('[data-act=start]')
        wait_and_release(page, '[data-site]')
        page.wait_for_load_state('networkidle')
        boot = page.evaluate("""() => ({menuMs:Math.round(measurement.menu),boardMs:Math.round(measurement.field),
            transfer:performance.getEntriesByType('resource').reduce((n,item)=>n+item.transferSize,0),
            canvas:[document.querySelector('#world').width,document.querySelector('#world').height],
            dpr:devicePixelRatio})""")
        for site in (2,3):
            controls.site(site)
            controls.click('[data-kind=pod]')
        controls.click('#launch')
        page.wait_for_timeout(1000)
        page.evaluate('measurement.interval=[];measurement.cost=[];measurement.last=0')
        started = time.monotonic()
        page.wait_for_timeout(seconds * 1000)
        stats = page.evaluate('stopMeasurement()')
        elapsed = time.monotonic()-started
        frames=stats['interval']
        cost=stats['cost']
        assert len(frames)>10 and page.locator('#wave').is_visible()
        samples=[]
        for n in range(restarts+1):
            controls.click('[data-act=pause]')
            controls.click('[data-act=retry]')
            wait_and_release(page, '[data-site]')
            if n in [0, 1, restarts//2, restarts] or (n + 1) % 30 == 0:
                sample = {'restart': n + 1, **memory()}
                if snapshots and n in (0, 29, restarts//2, restarts):
                    sample.update(heap_summary(perf))
                samples.append(sample)
            if n!=restarts:
                controls.site(2)
                controls.click('[data-kind=nut]')
                controls.click('#launch')
        assert not errors, errors
        return {'screen':[width,height], 'touch':touch, 'boot':boot,
            'seconds':round(elapsed,2), 'intervals':len(frames), 'fps':round(1000/statistics.mean(frames),2),
            'p50ms':quantile(frames,.50), 'p95ms':quantile(frames,.95), 'p99ms':quantile(frames,.99),
            'above33ms':sum(v>33.5 for v in frames),'callbackP95ms':quantile(cost,.95), 'restarts':samples}
    finally:
        ctx.close()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--seconds',type=int,default=12)
    parser.add_argument('--restarts',type=int,default=12, help='首轮基线之后再重开多少次，总次数为该值加一')
    parser.add_argument('--output',type=Path,default=Path('test-results/performance.json'))
    parser.add_argument('--heap-summary', action='store_true', help='在首次、第 30 次、中点和最后一次重开后统计对象数量与自身字节数')
    args=parser.parse_args()
    with serve_build() as url, sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True, args=['--mute-audio'])
        try:
            data={'browser':browser.version, 'scenario':'首关第一波，弯道双豆荚，原速，重新挑战后强制 GC',
                  'runs':[report(browser,url,w,h,touch,args.seconds,args.restarts,snapshots=args.heap_summary)
                          for w,h,touch in [(1366,768,False),(390,844,True)]]}
        finally:
            browser.close()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    result=json.dumps(data,ensure_ascii=False,indent=2)
    args.output.write_text(result+'\n',encoding='utf-8')
    print(result)


if __name__=='__main__':
    main()
