"""用独立的 Chromium 页面对照晴风草甸原版第九波和连续出敌场景。"""

import argparse
import hashlib
import json
import math
import statistics
import subprocess
from html import escape
from importlib.metadata import version
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import Browser, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
RESULTS = ROOT / "test-results" / "load"
VIEWPORT = {"width": 1366, "height": 768}
BUILD = """
import { build, version } from 'esbuild'
import { writeFileSync } from 'node:fs'
import os from 'node:os'
const bundle = await build({
  entryPoints: ['tests/load/scene.ts'], bundle: true, write: false,
  format: 'iife', target: 'es2022', minify: true, charset: 'utf8'
})
writeFileSync(process.argv[1], bundle.outputFiles[0].contents)
console.log(JSON.stringify({
  node: process.version, esbuild: version, system: os.version(), cpu: os.cpus()[0]?.model,
  memoryGiB: Math.round(os.totalmem() / 2 ** 30)
}))
"""


def build(directory: Path) -> dict:
    bundle = directory / "scene.js"
    process = subprocess.run(
        ["node", "--input-type=module", "-e", BUILD, str(bundle)],
        cwd=ROOT, check=True, stdout=subprocess.PIPE, encoding="utf-8",
    )
    # 临时页面只读本仓插画和独立测试包，无需启动服务或覆盖 dist。
    public = escape((ROOT / "public").as_uri())
    html = (
        f'<!doctype html><meta charset="utf-8"><base href="{public}/">'
        '<style>canvas{position:absolute;inset:0}</style>'
        f'<body><script src="{escape(bundle.as_uri())}"></script>'
    )
    (directory / "index.html").write_text(html, encoding="utf-8")
    environment = json.loads(process.stdout)
    environment["bundleSha256"] = hashlib.sha256(bundle.read_bytes()).hexdigest()
    environment["version"] = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    return environment


def timing(values: list[float]) -> dict:
    ordered = sorted(values)
    return {
        "meanMs": round(statistics.mean(ordered), 3),
        "p50Ms": round(statistics.median(ordered), 3),
        "p95Ms": round(ordered[math.ceil(len(ordered) * 0.95) - 1], 3),
    }


def measure(browser: Browser, directory: Path, mode: str) -> dict:
    context = browser.new_context(viewport=VIEWPORT, device_scale_factor=1)
    try:
        page = context.new_page()
        page.goto((directory / "index.html").as_uri())
        result = page.evaluate(
            """mode => Promise.race([
              window.measure(mode),
              new Promise((_, reject) => setTimeout(() => reject(Error('采样超时')), 30000))
            ])""",
            mode,
        )
        page.screenshot(path=directory / f"{mode}.png")
    finally:
        context.close()

    rows = result["samples"]
    intervals = [round(row["interval"], 3) for row in rows]
    active = [row["simulation"] for row in rows if row["steps"]]
    seconds = sum(intervals) / 1000
    result["summary"] = {
        "seconds": round(seconds, 3),
        "intervals": len(rows),
        "fps": round(len(rows) / seconds, 2),
        "above33_3Pct": round(100 * sum(ms > 33.3 for ms in intervals) / len(rows), 2),
        "interval": timing(intervals),
        "simulationActiveFrames": timing(active),
        "simulationMsPerTick": round(sum(active) / (result["end"] - result["start"]), 4),
        "draw": timing([row["draw"] for row in rows]),
    }
    for key in ("enemies", "shots", "towers"):
        counts = [row[key] for row in rows]
        result["summary"][key] = {
            "min": min(counts), "mean": round(statistics.mean(counts), 2), "max": max(counts)
        }
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs", type=int, choices=range(1, 4), default=1, help="每个场景的采样次数")
    parser.add_argument("--compare", action="store_true", help="分组测试降低动态插画平滑质量、画布宽高减半的效果")
    args = parser.parse_args()
    modes = ["normal", "stress"]
    if args.compare:
        modes.extend(["stress-low", "stress-half"])
    RESULTS.mkdir(parents=True, exist_ok=True)
    runs = []
    with TemporaryDirectory(dir=RESULTS) as folder, sync_playwright() as pw:
        directory = Path(folder)
        environment = build(directory)
        browser = pw.chromium.launch(headless=True)
        try:
            gpu = browser.new_browser_cdp_session().send("SystemInfo.getInfo")["gpu"]
            environment.update(
                playwright=version("playwright"), chromium=browser.version, headless=True,
                renderer=gpu["auxAttributes"].get("glRenderer"),
                canvas=gpu["featureStatus"].get("2d_canvas"),
                compositing=gpu["featureStatus"].get("gpu_compositing"),
                viewport=VIEWPORT, dpr=1,
            )
            for _ in range(args.runs):
                for mode in modes:
                    result = measure(browser, directory, mode)
                    runs.append(result)
                    print(result["scenario"], json.dumps(result["summary"]), flush=True)
                modes.append(modes.pop(0))
        finally:
            browser.close()
        output = directory / "profile.json"
        data = json.dumps({"environment": environment, "runs": runs}, ensure_ascii=False)
        output.write_text(data, encoding="utf-8")
        for mode in modes:
            snapshot = directory / f"{mode}.png"
            snapshot.replace(RESULTS / snapshot.name)
        output.replace(RESULTS / output.name)
    print("test-results/load/profile.json")


if __name__ == "__main__":
    main()
