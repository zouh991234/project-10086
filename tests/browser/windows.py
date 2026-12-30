"""在隔离的 WebView2 用户目录中打开仓库构建的 Windows 便携版，覆盖真实窗口和操作。"""

import argparse
import ctypes
import hashlib
import json
import math
import os
import platform
import socket
import statistics
import subprocess
import tempfile
import time
from collections.abc import Iterator
from contextlib import contextmanager
from ctypes import wintypes
from importlib.metadata import version
from pathlib import Path
from urllib.request import urlopen

from playwright.sync_api import Browser, Page, Playwright, expect, sync_playwright

from play import Meadow

ROOT = Path(__file__).resolve().parents[2]
START = '.home [data-act=start]'


def game_window(pid: int) -> int:
    # 同名窗口可能属于正在游玩的用户，只操作本次 Popen 返回的进程。
    user32 = ctypes.windll.user32
    find = user32.FindWindowExW
    find.argtypes = [wintypes.HWND, wintypes.HWND, wintypes.LPCWSTR, wintypes.LPCWSTR]
    find.restype = wintypes.HWND
    previous = None
    while hwnd := find(None, previous, None, '保卫郭郭'):
        owner = wintypes.DWORD()
        user32.GetWindowThreadProcessId(wintypes.HWND(hwnd), ctypes.byref(owner))
        if owner.value == pid:
            return hwnd
        previous = hwnd
    raise RuntimeError('没有找到本次启动的游戏窗口')


@contextmanager
def launch(pw: Playwright, binary: Path, profile: str, evidence: Path) -> Iterator[tuple[Page, Browser, dict]]:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    origin = f'http://127.0.0.1:{port}'
    args = f'--remote-debugging-address=127.0.0.1 --remote-debugging-port={port}'
    env = dict(os.environ, WEBVIEW2_USER_DATA_FOLDER=profile, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=args)
    started = time.perf_counter()
    app = subprocess.Popen([str(binary)], cwd=binary.parent, env=env)
    try:
        while True:
            if app.poll() is not None:
                raise RuntimeError(f'游戏意外退出 {app.returncode}')
            if time.perf_counter() - started > 30:
                raise TimeoutError('WebView2 未在 30 秒内就绪')
            try:
                with urlopen(origin + '/json/version', timeout=.35) as response:
                    if response.status == 200:
                        break
            except OSError:
                time.sleep(.05)
        if not any(Path(profile).iterdir()):
            raise RuntimeError('未确认 WebView2 使用隔离目录，停止操作')
        client = pw.chromium.connect_over_cdp(origin, timeout=15000)
        try:
            ctx = client.contexts[0]
            p = ctx.pages[0] if ctx.pages else ctx.wait_for_event('page', timeout=15000)
            p.set_default_timeout(7000)
            errors: list[str] = []
            p.on('pageerror', lambda exc: errors.append(str(exc)))
            p.wait_for_url('https://tauri.localhost/**')
            try:
                p.locator(START).click(trial=True)
                menu_ms = round((time.perf_counter() - started) * 1000, 1)
                hwnd = wintypes.HWND(game_window(app.pid))
                boot = p.evaluate("""() => ({
                    css:[innerWidth,innerHeight], dpr:devicePixelRatio,
                    firstContentfulPaintMs:performance.getEntriesByName('first-contentful-paint')[0]?.startTime
                })""")
                boot.update(menuReadyUpperMs=menu_ms, dpi=ctypes.windll.user32.GetDpiForWindow(hwnd))
                print('WebView2', client.version, p.url, boot, flush=True)
                yield p, client, boot
                assert not errors, errors
            except Exception:
                if not p.is_closed():
                    print('界面', p.locator('body').inner_text()[:240], errors)
                    p.screenshot(path=evidence / 'windows-error.png')
                raise
            # 正常关闭窗口并等待进程退出，给 WebView2 写回本次测试进度的机会。
            if not ctypes.windll.user32.PostMessageW(hwnd, 0x0010, 0, 0):  # WM_CLOSE
                raise RuntimeError('未能关闭测试窗口')
            if app.wait(timeout=10) != 0:
                raise RuntimeError(f'游戏退出异常 {app.returncode}')
        finally:
            client.close()
    finally:
        if app.poll() is None:
            app.terminate()
            app.wait(timeout=10)
        time.sleep(.9)
        with socket.socket() as probe:
            probe.settimeout(.2)
            if probe.connect_ex(('127.0.0.1', port)) == 0:
                raise RuntimeError('游戏已退出，测试调试端口仍在监听')


def smoke(p: Page, evidence: Path) -> None:
    p.reload(wait_until='networkidle')
    p.locator('.home [data-act=festival]').click()
    p.locator('#panel [data-pose=awm]').click()
    expect(p.locator('.poster.pose-awm')).to_be_visible()
    p.screenshot(path=evidence / 'windows-festival.png', animations='disabled')
    p.locator('#panel [data-act=first-gift]').click()
    p.locator('#panel [data-act=charge-confirm]').click()
    p.locator('#panel [data-act=king-equip]').click()
    p.locator('#panel [data-act=leader-play]').click()
    expect(p.locator('#hero-skill')).to_have_attribute('data-hero', 'king')
    expect(p.locator('#cash')).to_have_text('180')
    p.wait_for_timeout(350)
    p.screenshot(path=evidence / 'windows.png')
    game = Meadow(p, False)
    game.site(2)
    p.locator('[data-kind=pod]').click()
    expect(p.locator('#cash')).to_have_text('90')
    game.site(2)
    p.locator('[data-act=upgrade]').click()
    expect(p.locator('#cash')).to_have_text('10')
    expect(p.locator('#shop [data-act=light]')).to_have_count(0)
    game.site(8)
    p.locator('#launch').click()
    expect(p.locator('#hero-skill')).to_have_attribute('data-ready', 'true')
    p.locator('#hero-skill').click()
    expect(p.locator('#hero-skill')).to_have_attribute('data-skill', 'awm')
    expect(p.locator('#charge')).to_have_text('1')
    game.spark.down()
    game.spark.aim(2, count=1)
    p.screenshot(path=evidence / 'windows-spark.png', animations='disabled')
    game.spark.cancel()
    game.spark.drop(2, count=1)
    expect(p.locator('#charge')).to_have_text('0')
    p.locator('[data-act=pause]').click()
    expect(p.locator('#panel-title')).to_have_text('第 1 关 · 晴风草甸')
    p.locator('.middle').click()
    p.keyboard.press('F11')
    expect(p.locator('html:fullscreen')).to_have_count(1)
    p.keyboard.press('Escape')
    expect(p.locator('html:fullscreen')).to_have_count(0)
    assert not p.locator('#panel').is_visible()
    p.locator('[data-act=pause]').click()
    p.locator('[data-act=home]').click()
    expect(p.locator(START)).to_be_visible()
    p.reload(wait_until='networkidle')
    expect(p.locator('.home [data-act=heroes]')).to_have_attribute('data-hero', 'king')
    p.locator(START).click()
    expect(p.locator('#hero-skill')).to_have_attribute('data-skill', 'awm')
    print('活动与首礼、出战、升级清障、萤火拖回取消后点灯、双式、开波与暂停、全屏、回营和续玩通过。')


# 游戏在开局时才注册第一帧。保留原生计时、回调 ID 和取消行为，采样本身不用 RAF 轮询。
METER = """
() => {
  const raf = window.requestAnimationFrame.bind(window);
  let sample;
  window.requestAnimationFrame = fn => raf(t => {
    if (!sample) return fn(t);
    const before = performance.now();
    fn(t);
    sample.costs.push(performance.now() - before);
    if (sample.last !== undefined && t !== sample.last) sample.intervals.push(t - sample.last);
    sample.last = t;
  });
  window.measureFrames = ms => new Promise((resolve, reject) => {
    const start = performance.now();
    if (document.hidden || !document.hasFocus()) throw Error('采样时游戏窗口不在前台');
    const interrupt = () => reject(Error('采样时游戏窗口失去焦点或可见性发生变化'));
    window.addEventListener('blur', interrupt);
    document.addEventListener('visibilitychange', interrupt);
    sample = {costs:[], intervals:[]};
    setTimeout(() => {
      window.removeEventListener('blur', interrupt);
      document.removeEventListener('visibilitychange', interrupt);
      resolve({...sample, elapsedMs:performance.now() - start});
      sample = undefined;
    }, ms);
  });
  window.clickTimes = [];
  window.addEventListener('pointerup', e => {
    if (e.target.id !== 'world' || !e.isTrusted || document.querySelector('#launch')?.hidden !== true) return;
    const picker = document.querySelector('#build-picker');
    const wasHidden = picker.hidden;
    const when = e.timeStamp;
    raf(() => {
      if (picker.hidden !== wasHidden) {
        window.clickTimes.push(performance.now() - when);
        document.documentElement.dataset.measuredClicks = String(window.clickTimes.length);
      }
    });
  }, true);
}
"""


def timings(values: list[float]) -> dict:
    return {'p50Ms': round(statistics.median(values), 3),
            'p95Ms': round(sorted(values)[math.ceil(len(values) * .95) - 1], 3)}


def first_wave(p: Page, evidence: Path) -> dict:
    controls = Meadow(p, False)
    p.evaluate(METER)
    p.get_by_role('button', name='开始守护').click()
    expect(p.locator('#cash')).to_have_text('180')
    canvas = p.evaluate('() => { const c = document.querySelector("#world"); return [c.width,c.height] }')
    for index in (2, 3):
        controls.site(index)
        controls.click('[data-kind=pod]')
    expect(p.locator('#cash')).to_have_text('0')
    controls.click('#launch')
    p.wait_for_timeout(1000)
    expect(p.locator('#cycle')).to_be_visible()
    sample = p.evaluate('measureFrames(10000)')
    expect(p.locator('#wave')).to_contain_text('第 1 /')
    expect(p.locator('#cycle')).to_be_visible()
    expect(p.locator('#speed')).to_have_text('1×')
    intervals = [round(v, 3) for v in sample['intervals']]
    seconds = sum(intervals) / 1000
    assert len(intervals) > 10, '没有取得足够的战斗帧'
    p.screenshot(path=evidence / 'first-wave.png')
    controls.click('[data-act=pause]')
    expect(p.locator('#panel-title')).to_have_text('第 1 关 · 晴风草甸')
    paused = p.evaluate('measureFrames(2000)')
    expect(p.locator('#panel')).to_be_visible()
    return {
        'canvas': canvas, 'wave': {
            'sampleMs': round(sample['elapsedMs'], 1), 'frameSpanSeconds': round(seconds, 3),
            'intervals': len(intervals), 'fps': round(len(intervals) / seconds, 2),
            'above33_3Pct': round(100 * sum(ms > 33.3 for ms in intervals) / len(intervals), 2),
            'interval': timings(intervals), 'callback': timings(sample['costs']),
        },
        'paused': {'sampleMs': round(paused['elapsedMs'], 1), 'callbacks': len(paused['costs']),
                   'callbackTotalMs': round(sum(paused['costs']), 3)},
        'intervalsMs': intervals,
    }


def restart_samples(p: Page, restarts: int) -> dict:
    controls = Meadow(p, False)
    cdp = p.context.new_cdp_session(p)
    samples = []
    sample_at = {0, 1, 5, 10, restarts, *range(30, restarts, 30)}
    for n in range(restarts + 1):
        controls.click('[data-act=retry]')
        expect(p.locator('#cash')).to_have_text('180')
        if n in sample_at:
            p.wait_for_timeout(500)
            p.request_gc()
            p.wait_for_timeout(110)
            cdp.send('HeapProfiler.collectGarbage')
            heap = cdp.send('Runtime.getHeapUsage')
            samples.append({'restart': n, 'usedJsHeapMiB': round(heap['usedSize'] / 1048576, 3),
                            **cdp.send('Memory.getDOMCounters')})
        if n == restarts:
            break
        controls.site(2)
        controls.click('[data-kind=pod]')
        controls.click('#launch')
        expect(p.locator('#cycle')).to_be_visible()
        if n == 0:
            # 在独立的一波测交互，避免点击和自动化轮询混入上面的帧间隔。
            for i in range(10):
                controls.site(0)
                expect(p.locator('html')).to_have_attribute('data-measured-clicks', str(i + 1))
        controls.click('[data-act=pause]')
    cdp.detach()
    clicks = [round(v, 3) for v in p.evaluate('clickTimes')]
    return {'clickToNextRaf': {'samplesMs': clicks, **timings(clicks)}, 'afterGc': samples}


def save_run(p: Page) -> int:
    controls = Meadow(p, False)
    controls.site(2)
    controls.click('[data-kind=pod]')
    controls.site(8)
    controls.click('[data-act=speed]')
    controls.click('#launch')
    expect(p.locator('#charge')).to_have_text('1', timeout=15000)
    controls.click('[data-act=pause]')
    expect(p.locator('[data-act=home]')).to_have_text('保存回营')
    controls.click('[data-act=home]')
    expect(p.locator(START)).to_contain_text('继续第 1 波')
    return p.evaluate("JSON.parse(localStorage.getItem('project10086.run')).tick")


def resume_run(p: Page, tick: int, evidence: Path) -> dict:
    expect(p.locator(START)).to_contain_text('继续第 1 波')
    expect(p.locator(START)).to_contain_text('晴风草甸')
    assert p.evaluate("JSON.parse(localStorage.getItem('project10086.run')).tick") == tick > 0
    p.locator(START).click()
    expect(p.locator('#speed')).to_have_text('2×')
    expect(p.locator('#cash')).to_have_text('135')
    expect(p.locator('#charge')).to_have_text('1')
    expect(p.locator('[data-site="2"]')).to_have_attribute('aria-label', '3 号豆荚连射 1 级')
    expect(p.locator('[data-site="8"]')).to_have_attribute('aria-label', '9 号空塔位')
    p.wait_for_timeout(350)
    p.screenshot(path=evidence / 'resumed.png')
    p.locator('[data-act=pause]').click()
    advanced = p.evaluate("JSON.parse(localStorage.getItem('project10086.run')).tick")
    assert advanced > tick, '续玩后战斗没有推进'
    return {'savedTick': tick, 'afterResumeTick': advanced}


def verify(folder: Path, evidence: Path, performance: bool = False, restarts: int = 10) -> None:
    binary = folder / 'yadeng-xiaodui.exe'
    if not binary.is_file() or not (folder / 'WebView2Loader.dll').is_file():
        raise FileNotFoundError('请先在指定目录放入 EXE 与配套的 WebView2Loader.dll')
    evidence.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(prefix='sprout-', dir=evidence) as profile, sync_playwright() as pw:
        with launch(pw, binary, profile, evidence) as (p, client, boot):
            if not performance:
                smoke(p, evidence)
                return
            assert boot['css'] == [1280, 720], f"请在可容纳 1280 × 720 的屏幕上运行，当前为 {boot['css']}"
            gpu = client.new_browser_cdp_session().send('SystemInfo.getInfo')['gpu']
            report = {
                'windows': platform.win32_ver()[:2], 'playwright': version('playwright'),
                'webView2': client.version, 'firstLaunch': boot,
                'renderer': gpu['auxAttributes'].get('glRenderer'),
                'canvas2d': gpu['featureStatus'].get('2d_canvas'),
                'compositing': gpu['featureStatus'].get('gpu_compositing'),
                **first_wave(p, evidence), **restart_samples(p, restarts),
            }
            tick = save_run(p)
        with launch(pw, binary, profile, evidence) as (p, _, boot):
            report['relaunch'] = boot
            report['checkpoint'] = resume_run(p, tick, evidence)
    report['exeSha256'] = hashlib.sha256(binary.read_bytes()).hexdigest()
    (evidence / 'performance.json').write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({k: v for k, v in report.items() if k != 'intervalsMs'}, ensure_ascii=False, indent=2))
    assert report['paused']['callbacks'] == 0, '暂停后仍在执行页面 RAF，详见 performance.json'


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path, nargs='?', default=ROOT / 'src-tauri' / 'target' / 'release')
    parser.add_argument('--performance', action='store_true', help='采集实际窗口性能并关闭、重启验证续玩')
    parser.add_argument('--evidence', type=Path, help='覆盖证据输出目录')
    parser.add_argument('--restarts', type=int, default=10, help='性能测试预热后的额外重开次数，默认 10')
    args = parser.parse_args()
    if args.restarts < 1:
        parser.error('至少执行 1 次重开')
    output = args.evidence or ROOT / 'test-results' / ('windows-perf' if args.performance else 'desktop')
    verify(args.folder.resolve(), output.resolve(), args.performance, args.restarts)
