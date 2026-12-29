"""在隔离的 WebView2 用户目录中打开仓库构建的 Windows 便携版，覆盖真实窗口和操作。"""

import argparse
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]


def verify(folder: Path, evidence: Path) -> None:
    binary = folder / 'yadeng-xiaodui.exe'
    if not binary.is_file() or not (folder / 'WebView2Loader.dll').is_file():
        raise FileNotFoundError('请先在指定目录放入 EXE 与配套的 WebView2Loader.dll')
    evidence.mkdir(exist_ok=True, parents=True)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    origin = f'http://127.0.0.1:{port}'
    with tempfile.TemporaryDirectory(prefix='sprout-', dir=evidence, ignore_cleanup_errors=True) as profile:
        env = dict(os.environ, WEBVIEW2_USER_DATA_FOLDER=str(profile),
                   WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=f'--remote-debugging-address=127.0.0.1 --remote-debugging-port={port}')
        app = subprocess.Popen([str(binary)], cwd=folder, env=env)
        try:
            deadline = time.monotonic() + 30
            while True:
                if app.poll() is not None:
                    raise RuntimeError(f'游戏意外退出 {app.returncode}')
                try:
                    with urlopen(origin + '/json/version', timeout=.35) as response:
                        if response.status == 200:
                            break
                except OSError:
                    if time.monotonic() > deadline:
                        raise TimeoutError('WebView2 未在 30 秒内就绪') from None
                    time.sleep(.15)
            with sync_playwright() as pw:
                client = pw.chromium.connect_over_cdp(origin, timeout=15000)
                try:
                    p = client.contexts[0].pages[0]
                    p.set_default_timeout(7000)
                    p.wait_for_url('https://tauri.localhost/**')
                    print('WebView2',client.version, p.url, p.evaluate('[innerWidth,innerHeight,devicePixelRatio]'),flush=True)
                    errors = []
                    p.on('pageerror',lambda exc:errors.append(str(exc)))
                    try:
                        p.reload(wait_until='networkidle')
                        p.get_by_role('button',name='开始守护').click()
                        expect(p.locator('#cash')).to_have_text('180')
                        p.wait_for_timeout(350)
                        p.screenshot(path=evidence/'windows.png')
                        tile=p.locator('[data-site="2"]').bounding_box()
                        p.mouse.click(tile['x']+tile['width']/2,tile['y']+tile['height']/2)
                        p.locator('[data-kind=pod]').click()
                        expect(p.locator('#cash')).to_have_text('90')
                        p.locator('#launch').click()
                        p.wait_for_timeout(1100)
                        p.locator('[data-act=pause]').click()
                        expect(p.locator('#panel-title')).to_have_text('休息一下')
                        p.locator('.middle').click()
                        p.keyboard.press('F11')
                        p.wait_for_function('document.fullscreenElement !== null')
                        p.keyboard.press('Escape')
                        p.wait_for_function('document.fullscreenElement === null')
                        assert not p.locator('#panel').is_visible()
                        p.locator('[data-act=pause]').click()
                        p.locator('[data-act=home]').click()
                        expect(p.locator('[data-act=start]')).to_be_visible()
                        assert not errors, errors
                        print('开局、建塔扣费、开波与暂停、全屏、退出全屏和返回营地通过。')
                    except Exception:
                        print('界面',p.locator('body').inner_text()[:240],errors)
                        p.screenshot(path=evidence/'windows-error.png')
                        raise
                finally:
                    client.close()
        finally:
            if app.poll() is None:
                app.terminate()
                app.wait(timeout=10)
            time.sleep(.9)


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder',type=Path,nargs='?',default=ROOT/'src-tauri'/'target'/'release')
    parser.add_argument('--evidence',type=Path,default=ROOT/'test-results'/'desktop')
    args=parser.parse_args()
    verify(args.folder.resolve(),args.evidence.resolve())
