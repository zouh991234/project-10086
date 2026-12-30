"""对照两个普通 Web 构建的首关冷启动。每个样本使用独立的空白游客环境。"""

import argparse
import gzip
import hashlib
import json
import platform
import statistics
import time
from collections.abc import Iterator
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib.metadata import version
from pathlib import Path
from threading import Lock, Thread

from playwright.sync_api import Browser, Error, sync_playwright

from play import Meadow

OUT = Path(__file__).resolve().parents[2] / "test-results" / "startup" / "summary.json"
RATE = 500_000  # 所有并行响应共享，4 Mbps
LATENCY = 50
CHUNK = 8192
SCREENS = {"desktop": (1366, 768, False), "portrait": (390, 844, True)}
MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css",
        ".webp": "image/webp", ".svg": "image/svg+xml"}

# 只观察原生帧和真实输入。塔位按钮不接收指针，中心必须实际命中战场画布。
MEASURE = """
(() => {
  const m = window.startupSample = {};
  const now = () => performance.now();
  function hit(el) {
    const r = el.getBoundingClientRect();
    return r.width && r.height && document.elementFromPoint(r.x + r.width/2, r.y + r.height/2);
  }
  document.addEventListener('click', e => {
    if (e.isTrusted && e.target.closest('.home [data-act=start]')) m.start = now();
  }, true);
  document.addEventListener('pointerup', e => {
    if (e.isTrusted && e.target.id === 'world') m.siteUp = now();
  }, true);
  function watch() {
    if (!m.menu) {
      const b = document.querySelector('.home [data-act=start]:enabled');
      if (b && +getComputedStyle(b.closest('.home')).opacity > 0 && b.contains(hit(b))) m.menu = now();
    } else if (m.start && !m.board) {
      const site = document.querySelector('#game.playing [data-site="2"]');
      if (site && hit(site) === document.querySelector('#world')) m.board = now();
    } else if (m.siteUp) {
      const tip = document.querySelector('#tip');
      const pod = document.querySelector('[data-kind=pod]:enabled');
      if (tip?.innerText.includes('选一种塔') && pod && pod.contains(hit(pod))) {
        m.selection = now();
        return;
      }
    }
    requestAnimationFrame(watch);
  }
  requestAnimationFrame(watch);
})()
"""


def bundle(root: Path) -> tuple[dict[str, bytes], dict[str, str | int]]:
    """先读入静态资源，避免采样期间构建目录变化或磁盘缓存冷热影响两组。"""
    if not (root / "index.html").is_file() or (root / "sw.js").exists():
        raise ValueError("请提供普通 Web 构建目录")
    files: dict[str, bytes] = {}
    digest = hashlib.sha256()
    for pattern in ("index.html", "sprig.svg", "assets/*.js", "assets/*.css", "art/**/*.webp"):
        for path in sorted(root.glob(pattern)):
            if not path.resolve().is_relative_to(root.resolve()):
                raise ValueError("资源指向构建目录之外")
            name = path.relative_to(root).as_posix()
            files[name] = path.read_bytes()
            digest.update(name.encode() + b"\0" + hashlib.sha256(files[name]).digest())
    if b"game-api" in files["index.html"] or b"offline.js" in files["index.html"]:
        raise ValueError("对照只接受普通 Web 包")
    return files, {"sha256": digest.hexdigest(), "files": len(files), "bytes": sum(map(len, files.values()))}


@contextmanager
def serve(files: dict[str, bytes], *, compressed: bool = False) -> Iterator[str]:
    # 只压缩线上实际启用 gzip 的入口文件。开始计时前准备好响应体，不把测试机编码时间算给玩家。
    encoded = {
        name: gzip.compress(data, compresslevel=1, mtime=0)
        for name, data in files.items()
        if compressed and Path(name).suffix in (".html", ".js", ".css")
    }
    # 分块预约同一个发送时刻表，线程只在分配时隙时持锁，不能让并行请求各自获得 4 Mbps。
    lock = Lock()
    next_send = 0.0

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: object) -> None:
            pass

        def do_GET(self) -> None:
            nonlocal next_send
            name = self.path.split("?", 1)[0].lstrip("/") or "index.html"
            if name not in files:
                self.send_error(404)
                return
            use_gzip = name in encoded and "gzip" in self.headers.get("Accept-Encoding", "")
            data = encoded[name] if use_gzip else files[name]
            time.sleep(LATENCY / 1000)
            self.send_response(200)
            self.send_header("Content-Type", MIME[Path(name).suffix])
            if use_gzip:
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Vary", "Accept-Encoding")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            for start in range(0, len(data), CHUNK):
                block = data[start:start + CHUNK]
                with lock:
                    next_send = max(next_send, time.monotonic()) + len(block) / RATE
                    deadline = next_send
                time.sleep(max(0, deadline - time.monotonic()))
                self.wfile.write(block)

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        worker = Thread(target=server.serve_forever, args=(0.05,))
        worker.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/"
        finally:
            server.shutdown()
            worker.join()


def sample(browser: Browser, files: dict[str, bytes], screen: str, *, compressed: bool = False) -> dict:
    width, height, touch = SCREENS[screen]
    with serve(files, compressed=compressed) as url, browser.new_context(
        viewport={"width": width, "height": height}, has_touch=touch, is_mobile=touch,
        device_scale_factor=2 if touch else 1, service_workers="block",
    ) as context:
        context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(url) else route.abort())
        page = context.new_page()
        page.set_default_timeout(20_000)
        errors = []
        page.on("pageerror", lambda _: errors.append("脚本异常"))
        page.on("requestfailed", lambda _: errors.append("请求失败"))
        page.on("response", lambda response: errors.append("资源缺失") if response.status >= 400 else None)
        page.add_init_script(MEASURE)
        game = Meadow(page, touch)
        stage = "营地命中"
        try:
            page.goto(url, wait_until="domcontentloaded")
            page.wait_for_function("window.startupSample.menu > 0")
            stage = "开始守护到塔位命中"
            game.click(".home [data-act=start]")
            page.wait_for_function("window.startupSample.board > 0")
            stage = "第三号木台选塔"
            game.site(2)
            page.wait_for_function("window.startupSample.selection > 0")
            stage = "后台图片补齐"
            page.wait_for_load_state("networkidle")
        except Error as exc:
            raise ValueError(f"{stage}未完成，{type(exc).__name__}") from exc
        if errors:
            raise ValueError(f"{stage}有异常，{errors[0]}")
        marks = page.evaluate("window.startupSample")
        if compressed:
            sizes = page.evaluate(r"""() => [
              ...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')
            ].filter(entry => entry.entryType === 'navigation' || /\.(css|js)$/.test(entry.name))
              .map(entry => [new URL(entry.name).pathname.slice(1) || 'index.html', entry.encodedBodySize,
                             entry.decodedBodySize])""")
            if len(sizes) < 3 or any(
                plain != len(files[name]) or wire != len(gzip.compress(files[name], compresslevel=1, mtime=0))
                for name, wire, plain in sizes
            ):
                raise ValueError("浏览器未收到预期的 gzip 入口内容")
        pictures = page.evaluate("""() => performance.getEntriesByType('resource')
          .filter(r => r.name.endsWith('.webp')).map(r => ({
            name: new URL(r.name).pathname.slice(1), bytes: r.encodedBodySize,
            beginMs: r.startTime, endMs: r.responseEnd
          }))""")
        if not pictures or any(pic["bytes"] != len(files[pic["name"]]) for pic in pictures):
            raise ValueError("浏览器图片字节与本地文件不符")
        # 只加总已经接收完整的响应体。下载中的部分字节没有计入相应阶段。
        metrics = {
            "menuReadyMs": marks["menu"],
            "startClickMs": marks["start"],
            "towerReadyMs": marks["board"],
            "clickToTowerMs": marks["board"] - marks["start"],
            "towerPointerUpMs": marks["siteUp"],
            "selectionReadyMs": marks["selection"],
            "clickToSelectionMs": marks["selection"] - marks["start"],
            "towerInputToSelectionMs": marks["selection"] - marks["siteUp"],
            "menuCompleteImageBytes": sum(p["bytes"] for p in pictures if p["endMs"] <= marks["menu"]),
            "towerCompleteImageBytes": sum(p["bytes"] for p in pictures if p["endMs"] <= marks["board"]),
            "idleImageBytes": sum(p["bytes"] for p in pictures),
        }
        for pic in pictures:
            for field in ("beginMs", "endMs"):
                pic[field] = round(pic[field], 1)
        return {"metrics": {k: round(v, 1) for k, v in metrics.items()}, "pictures": pictures}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("old", type=Path, help="普通 Web 旧包目录")
    parser.add_argument("new", type=Path, help="普通 Web 新包目录")
    parser.add_argument("--runs", type=int, default=3, help="每个版本、每种屏幕的样本数")
    parser.add_argument("--gzip", action="store_true", help="模拟试玩站对 HTML、脚本、样式使用的 gzip 1 级压缩")
    parser.add_argument("--output", type=Path, default=OUT, help="冷启动对照报告 JSON")
    args = parser.parse_args()
    if args.runs < 1:
        parser.error("--runs 至少为 1")
    builds = {"old": bundle(args.old), "new": bundle(args.new)}
    samples = {screen: {"old": [], "new": []} for screen in SCREENS}
    with sync_playwright() as pw, pw.chromium.launch(headless=True, args=["--mute-audio"]) as browser:
        environment = {
            "system": f"{platform.system()} {platform.release()}", "python": platform.python_version(),
            "playwright": version("playwright"), "headlessChromium": browser.version,
            "screens": {key: {"size": [w, h], "touch": touch, "dpr": 2 if touch else 1}
                        for key, (w, h, touch) in SCREENS.items()},
            "network": {"mode": "local HTTP/1.0, gzip 1" if args.gzip else "local HTTP/1.0, uncompressed", "sharedBodyBytesPerSecond": RATE,
                        "delayBeforeHeadersMs": LATENCY, "chunkBytes": CHUNK},
            "scenario": "每次新游客上下文，原生时钟，点击开始守护，实点第三号木台，确认选塔提示和豆荚按钮命中",
            "timing": "菜单与塔位取首个中心可命中的动画帧，菜单透明度须大于零。点击时间取浏览器可信事件。",
            "bytes": "阶段图片字节只计截至该帧已完成的 WebP 响应体，idle 包含动作图。",
        }
        for i in range(args.runs):
            for j, screen in enumerate(SCREENS):
                for label in (("old", "new") if (i + j) % 2 == 0 else ("new", "old")):
                    row = sample(browser, builds[label][0], screen, compressed=args.gzip)
                    samples[screen][label].append(row)
                    m = row["metrics"]
                    print(f"{screen} {label} {i + 1}/{args.runs}  menu {m['menuReadyMs']} ms  "
                          f"click to tower {m['clickToTowerMs']} ms  selection OK", flush=True)
    medians = {
        screen: {label: {key: statistics.median(row["metrics"][key] for row in rows)
                         for key in rows[0]["metrics"]} for label, rows in groups.items()}
        for screen, groups in samples.items()
    }
    report = {"environment": environment, "builds": {key: value[1] for key, value in builds.items()},
              "runs": args.runs, "medians": medians, "samples": samples}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(medians, indent=2))


if __name__ == "__main__":
    try:
        main()
    except ValueError as exc:
        raise SystemExit(f"冷启动采样中止，{exc}") from None
    except (OSError, Error) as exc:
        raise SystemExit(f"冷启动环境不可用，{type(exc).__name__}") from None
