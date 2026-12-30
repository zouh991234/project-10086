"""在同一条限速链路上观察前台首次选塔与完整离线安装。只使用本机独立站点包。"""

import argparse
import hashlib
import json
import statistics
import time
from collections import Counter
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock, Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from play import Meadow, ROOT
from startup import CHUNK, LATENCY, MEASURE, MIME, RATE, SCREENS

SCOPE = "/trial/"
TYPES = {**MIME, ".png": "image/png", ".webmanifest": "application/manifest+json"}


def package(root):
    if not (root / "sw.js").is_file() or not (root / "offline.js").is_file():
        raise ValueError("需要含离线脚本的独立站点包")
    files = {}
    for path in sorted(root.rglob("*")):
        if path.is_file():
            if path.suffix not in TYPES or not path.resolve().is_relative_to(root.resolve()):
                raise ValueError("包内有无法确认的文件")
            files[path.relative_to(root).as_posix()] = path.read_bytes()
    return files


@contextmanager
def link(files, rate):
    lock = Lock()
    next_send = 0.0
    etag = {key: '"' + hashlib.sha256(data).hexdigest() + '"' for key, data in files.items()}
    requests = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            nonlocal next_send
            path = urlsplit(self.path).path
            name = path[len(SCOPE):] or "index.html"
            if not path.startswith(SCOPE) or name not in files:
                self.send_error(404)
                return
            data = files[name]
            start = time.monotonic()
            with lock:
                elapsed = (start - origin) * 1000
                record = {"name": name, "start": round(elapsed), "bytes": 0}
                requests.append(record)
            time.sleep(LATENCY / 1000)
            fresh = self.headers.get("If-None-Match") == etag[name]
            self.send_response(304 if fresh else 200)
            self.send_header("Cache-Control", "no-cache")
            self.send_header("ETag", etag[name])
            if not fresh:
                self.send_header("Content-Type", TYPES[Path(name).suffix])
                self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            if fresh:
                return
            for offset in range(0, len(data), CHUNK):
                chunk = data[offset:offset+CHUNK]
                with lock:
                    next_send = max(next_send, time.monotonic()) + len(chunk) / rate
                    deadline = next_send
                time.sleep(max(0, deadline - time.monotonic()))
                self.wfile.write(chunk)
                with lock:
                    record["bytes"] += len(chunk)
            record["end"] = round((time.monotonic() - origin) * 1000)

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        worker = Thread(target=server.serve_forever, args=(0.05,))
        worker.start()
        try:
            origin = time.monotonic()
            yield f"http://127.0.0.1:{server.server_port}{SCOPE}", requests
        finally:
            server.shutdown()
            worker.join()


def sample(browser, files, screen, rate):
    width, height, touch = SCREENS[screen]
    with link(files, rate) as (url, log), browser.new_context(
        viewport={"width": width, "height": height}, is_mobile=touch,
        has_touch=touch, device_scale_factor=2 if touch else 1
    ) as context:
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.set_default_timeout(45_000)
        page.add_init_script(MEASURE + """
          navigator.serviceWorker.addEventListener("controllerchange", () => {
            startupSample.offline = performance.now()
          })
        """)
        page.goto(url, wait_until="domcontentloaded")
        game = Meadow(page, touch)
        page.wait_for_function("startupSample.menu > 0")
        game.click(".home [data-act=start]")
        page.wait_for_function("startupSample.board > 0")
        game.site(2)
        page.wait_for_function("startupSample.selection > 0")
        game.click("[data-kind=pod]")
        expect(page.locator("#cash")).to_have_text("90")
        page.wait_for_function("startupSample.offline > 0", timeout=120_000)
        marks = page.evaluate("startupSample")
        count = page.evaluate("""async () => {
            const names = await caches.keys()
            if (names.length !== 1) throw Error("离线包数量异常")
            return (await (await caches.open(names[0])).keys()).length
        }""")
        assert count == len(files)-1, count
        context.set_offline(True)
        response = page.reload(wait_until="networkidle")
        assert response and response.from_service_worker
        expect(page.locator(".home [data-act=start]")).to_be_visible()
        assert not errors, errors
        counts = Counter(r["name"] for r in log if r["bytes"])
        return {
            "marks": {key: round(value, 1) for key, value in marks.items()},
            "bytes": sum(r["bytes"] for r in log),
            "extra": {key: n for key, n in counts.items() if n > 1}, "requests": log
        }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("builds", type=Path, nargs="+")
    parser.add_argument("--runs", type=int, default=1)
    parser.add_argument("--screens", nargs="+", choices=SCREENS, default=list(SCREENS))
    parser.add_argument("--rate", type=int, default=RATE)
    parser.add_argument("--output", type=Path, default=ROOT/"test-results"/"startup"/"offline.json")
    args = parser.parse_args()
    bundles = {root.name: package(root) for root in args.builds}
    if len(bundles) != len(args.builds) or args.rate < 160_000 or args.runs < 1:
        parser.error("构建目录不能重名，速率至少 160000 字节/秒，至少运行 1 次")
    samples = {screen: {name: [] for name in bundles} for screen in args.screens}
    with sync_playwright() as pw, pw.chromium.launch(headless=True) as browser:
        output = {"chromium": browser.version, "rate": args.rate, "latency": LATENCY, "samples": samples}
        for i in range(args.runs):
            for j, screen in enumerate(args.screens):
                order = list(bundles)
                if (i+j)%2:
                    order.reverse()
                for name in order:
                    result = sample(browser, bundles[name], screen, args.rate)
                    samples[screen][name].append(result)
                    print(screen, name, result["marks"], result["bytes"], result["extra"], flush=True)
        summary = {}
        for screen, groups in samples.items():
            summary[screen] = {key: {
                field: statistics.median(item["marks"][field] for item in series)
                for field in ("menu", "board", "selection", "offline")
            } for key, series in groups.items()}
        output["medians"] = summary
        print(summary)
        args.output.parent.mkdir(exist_ok=True, parents=True)
        args.output.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
