"""同一机器测试真实新旧离线包，核对更新请求清单、每份文件的完整性与断点。"""

import argparse
import hashlib
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

from offline import PRIMARY, START, check_bundle, serve
from play import Meadow, ROOT
from playwright.sync_api import expect, sync_playwright
from rollback import open_build, storage, switch


def inventory(folder: Path) -> dict[str, str]:
    assert (folder / "sw.js").is_file(), "请传入带 sw.js 的离线包"
    return {p.relative_to(folder).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in folder.rglob("*") if p.is_file() and p.name != "sw.js"}


def measure(work: Path, old: Path, new: Path):
    versions = [inventory(p) for p in (old, new)]
    scripts = []
    for source, folder in ((old, "one"), (new, "two")):
        assert not any(p.is_symlink() for p in source.rglob("*"))
        shutil.copytree(source, work / folder)
        script, = (source / "assets").glob("index-*.js")
        scripts.append(f"./assets/{script.name}")
    assert (old / "sw.js").read_bytes() != (new / "sw.js").read_bytes()
    with serve(work) as (server, origin), sync_playwright() as driver, driver.chromium.launch() as browser:
        with browser.new_context(viewport={"width": 1366, "height": 768}) as context:
            context.set_default_timeout(15000)
            url = origin + PRIMARY
            observer = context.new_page()
            observer.goto(origin + "/", wait_until="networkidle")
            page = open_build(context, url, scripts[0], cached=False)
            check_bundle(page, url, old)
            game = Meadow(page, False)
            game.click(START)
            game.site(2)
            game.click("[data-kind=pod]")
            game.click("#launch")
            game.leave()
            saved = storage(page)
            assert "project10086.run" in saved
            page.wait_for_load_state("networkidle")
            server.requests.clear()
            switch(server, "two", page, observer, url, saved)
            downloaded = list(server.requests)
            # 传统刷新路径必须取新版启动文件。首次离线启动检查新版所有缓存的原文。
            assert "sw.js" in downloaded
            fresh = open_build(context, url, scripts[1], cached=True)
            check_bundle(fresh, url, new)
            context.set_offline(True)
            fresh.reload(wait_until="networkidle")
            checksums = fresh.evaluate("""async files => {
                const hashes = {};
                for (const path of files) {
                    const response = await fetch('./' + path);
                    if (!response.ok) throw Error(path);
                    const hash = await crypto.subtle.digest('SHA-256', await response.arrayBuffer());
                    hashes[path] = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2,'0')).join('');
                }
                return hashes;
            }""", list(versions[1]))
            assert checksums == versions[1]
            assert storage(fresh) == saved
            expect(fresh.locator(START)).to_contain_text("继续第 1 波")
            fresh.locator(START).click()
            expect(fresh.locator('[data-site="2"]')).to_have_attribute("aria-label", "3 号豆荚连射 1 级")
            unchanged = sorted(name for name, digest in versions[1].items()
                               if versions[0].get(name) == digest and name.endswith((".webp", ".png", ".svg")))
            assert not set(unchanged).intersection(downloaded)
            assert set(downloaded) == (set(versions[1]) - set(unchanged)) | {"sw.js"}, downloaded
            full = sum(p.stat().st_size for p in new.rglob("*") if p.is_file())
            transfer = sum((new / name).stat().st_size for name in downloaded)
            return {"chromium": browser.version, "fullBytes": full, "requestedBytes": transfer,
                    "reusedImages": len(unchanged), "requested": downloaded, "verified": len(checksums)}


if __name__ == "__main__":
    if sys.platform == "win32" and not sys.stdout.isatty():
        sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("previous", type=Path)
    parser.add_argument("current", type=Path)
    args = parser.parse_args()
    output = ROOT / "test-results" / "updates"
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output) as path:
        os.environ["TEMP"] = os.environ["TMP"] = path
        report = measure(Path(path), args.previous.resolve(), args.current.resolve())
    print(f"本机回环按文件体积计，含工作线程，不含响应头与传输压缩。{report['verified']} 份离线资源校验后续局。")
    print(json.dumps(report, ensure_ascii=False))
    (output / "network.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
