"""为《保卫郭郭》Windows 内部验收包收集第三方许可。只使用 Python 标准库。"""

import argparse
import hashlib
import html
import io
import json
import os
import re
import subprocess
import tarfile
import tomllib
import zipfile
from pathlib import Path, PurePosixPath
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[1]
TAURI = ROOT / "src-tauri"
OUT = ROOT / "test-results" / "windows-notices"
TARGET = "x86_64-pc-windows-gnu"
TOOLCHAIN = f"+stable-{TARGET}"
REGISTRY = "registry+https://github.com/rust-lang/crates.io-index"
NOTICE = re.compile(r"^(?:licen[cs]e|notice|copying|copyright|unlicense|third.party)(?:$|[._-])", re.I)

# 仅在该版本的 .crate 没有随附文本时补取。固定提交来自包内 .cargo_vcs_info.json。
RAW = "https://raw.githubusercontent.com"
WEBVIEW_MIT = "0dcf41516e608bbcb6cdc5229feb7b86fe4a643b85e7df251133c93408fdac73"
WEBVIEW_SOURCE = f"{RAW}/wravery/webview2-rs/edc2caf886175ccaebe86078c9cfe1ae2a187328/LICENSE"
SUPPLEMENTS = {
    "webview2-com-0.39.1": (WEBVIEW_SOURCE, WEBVIEW_MIT),
    "webview2-com-sys-0.39.1": (WEBVIEW_SOURCE, WEBVIEW_MIT),
    "webview2-com-macros-0.8.1": (
        f"{RAW}/wravery/webview2-rs/dffa41a8a46d3f5565eefbff2de57d38d399f158/LICENSE", WEBVIEW_MIT,
    ),
    "alloc-stdlib-0.3.0": (
        f"{RAW}/dropbox/rust-alloc-no-stdlib/0a81fd6928ea3b33c8cd484aa4575d50ffb98012/LICENSE",
        "c0c56f26d9c051cac4d200c34c84e7ae9aaa853e01a982a1df08b09931e518ae",
    ),
    # selectors 声明 MPL-2.0，采用 Mozilla 发布的标准许可正文。
    "selectors-0.41.0": (
        "https://www.mozilla.org/media/MPL/2.0/index.txt",
        "3f3d9e0024b1921b067d6f7f88deb4a60cbe7a78e76c64e3f1d7fc3b779b9d04",
    ),
}

SDK = "1.0.3800.47"
NUGET = f"https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/{SDK}/microsoft.web.webview2.{SDK}.nupkg"
SDK_SHA = "56c9f26bdd07916a2d1949fb58a5c7e434dfa1173577dca879206050c4e718db"
DLL_SHA = "86545b66cdb0603bc26b626fb9ad610cb6e71f28d468f5ea66df23b03dda96d5"
SDK_TEXTS = {
    "LICENSE.txt": "0af8f1b807512aae39c2ac1aa4d0cae65cabecb6fd554b8439a5162a0d6eca55",
    "NOTICE.txt": "106423785c5b7eba0a8e61d1837f2132e9c828e20ad530f565d981c1df60dd90",
}


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def verify(data: bytes, expected: str, name: str) -> None:
    if digest(data) != expected:
        raise ValueError(f"{name} 的 SHA-256 不匹配")


def download(url: str, checksum: str, fetch: bool) -> bytes:
    if not fetch:
        raise ValueError("缺少本地许可缓存，请在允许联网时使用 --fetch")
    with urlopen(url, timeout=30) as response:
        data = response.read(12 * 1024 * 1024)
    verify(data, checksum, url)
    return data


def microsoft(dll: Path, cache: Path, fetch: bool) -> dict[str, bytes]:
    verify(dll.read_bytes(), DLL_SHA, "WebView2Loader.dll")
    if any(not (cache / sha).is_file() for sha in SDK_TEXTS.values()):
        # SDK 只在内存中打开。对照 x64 原件后，只保存两份文本。
        with zipfile.ZipFile(io.BytesIO(download(NUGET, SDK_SHA, fetch))) as sdk:
            verify(sdk.read("runtimes/win-x64/native/WebView2Loader.dll"), DLL_SHA, "NuGet x64 加载库")
            for name, sha in SDK_TEXTS.items():
                data = sdk.read(name)
                verify(data, sha, name)
                (cache / sha).write_bytes(data)
    texts = {}
    for name, sha in SDK_TEXTS.items():
        texts[name] = (cache / sha).read_bytes()
        verify(texts[name], sha, name)
    return texts


def crate_texts(folder: Path, checksum: str, cache: Path, fetch: bool) -> dict[str, bytes]:
    # 在 Cargo 的已校验归档内读取，避免混入解压目录中的工作副本和机器路径。
    archive = folder.parents[2] / "cache" / folder.parent.name / f"{folder.name}.crate"
    raw = archive.read_bytes()
    verify(raw, checksum, archive.name)
    texts = {}
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as package:
        for member in package:
            path = PurePosixPath(member.name)
            if member.isfile() and NOTICE.match(path.name):
                stream = package.extractfile(member)
                if stream is None:
                    raise ValueError(f"无法读取 {path.name}")
                texts[str(path.relative_to(folder.name))] = stream.read()
    if not texts:
        if folder.name not in SUPPLEMENTS:
            raise ValueError("缺少随包许可，尚未核实上游文本")
        url, sha = SUPPLEMENTS[folder.name]
        source = cache / sha
        if not source.exists():
            source.write_bytes(download(url, sha, fetch))
        data = source.read_bytes()
        verify(data, sha, url)
        texts[url] = data
    return texts


def rust_library() -> tuple[str, bytes]:
    root = subprocess.check_output(["rustc", TOOLCHAIN, "--print", "sysroot"], text=True).strip()
    version = subprocess.check_output(["rustc", TOOLCHAIN, "--version"], text=True).strip()
    return version, (Path(root) / "share/doc/rust/COPYRIGHT-library.html").read_bytes()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true", help="允许从固定的官方地址补齐缺失的许可缓存")
    parser.add_argument("--dll", type=Path, default=TAURI / "target/release/WebView2Loader.dll")
    args = parser.parse_args()
    cache = OUT / "sources"
    cache.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    local = TAURI / "target/local-registry"
    if local.is_dir():
        env.setdefault("CARGO_HOME", str(local))
    metadata = json.loads(subprocess.check_output(
        ["cargo", TOOLCHAIN, "metadata", "--format-version", "1", "--locked", "--offline",
         "--filter-platform", TARGET, "--manifest-path", "src-tauri/Cargo.toml"],
        cwd=ROOT, env=env,
    ))
    lock = (TAURI / "Cargo.lock").read_bytes()
    checksums = {(p["name"], p["version"]): p["checksum"]
                 for p in tomllib.loads(lock.decode())["package"] if p.get("source") == REGISTRY}
    graph = metadata["resolve"]
    ids = {node["id"] for node in graph["nodes"]} - {graph["root"]}
    packages = sorted((p for p in metadata["packages"] if p["id"] in ids), key=lambda p: (p["name"], p["version"]))
    texts: dict[str, str] = {}
    components = []
    issues = []

    def record(name: str, license_id: str, source: str, sha: str, files: dict[str, bytes]) -> None:
        refs = {}
        for path, data in sorted(files.items()):
            text = data.decode("utf-8-sig")
            if path == "COPYRIGHT-library.html":
                text = html.unescape(re.sub(r"<[^>]+>", "", text))
                text = re.sub(r"\n(?:[ \t]*\n)+", "\n\n", text)
            if not text.strip():
                raise ValueError(f"{path} 内容为空")
            refs[path] = digest(data)
            texts[refs[path]] = text
        components.append({"name": name, "license": license_id, "source": source, "sha256": sha, "texts": refs})

    for p in packages:
        name, version = p["name"], p["version"]
        key = f"{name}-{version}"
        try:
            if p["source"] != REGISTRY or (name, version) not in checksums or not p["license"]:
                raise ValueError("来源、锁文件校验值或许可标识待核对")
            folder = Path(p["manifest_path"]).parent
            sha = checksums[name, version]
            files = crate_texts(folder, sha, cache, args.fetch)
            record(key, p["license"], f"https://crates.io/api/v1/crates/{name}/{version}/download", sha, files)
        except (OSError, ValueError, tarfile.TarError) as exc:
            issues.append(f"{key}  {exc if isinstance(exc, ValueError) else type(exc).__name__}")

    try:
        files = microsoft(args.dll, cache, args.fetch)
        record(f"Microsoft.Web.WebView2 {SDK} (WebView2Loader.dll x64)", "BSD-3-Clause", NUGET, SDK_SHA, files)
    except (OSError, ValueError, zipfile.BadZipFile, KeyError) as exc:
        issues.append(f"WebView2Loader.dll  {exc if isinstance(exc, ValueError) else type(exc).__name__}")
    try:
        rust, data = rust_library()
        record(rust, "Apache-2.0 OR MIT 及文件例外", "share/doc/rust/COPYRIGHT-library.html", digest(data),
               {"COPYRIGHT-library.html": data})
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        issues.append(f"Rust 标准库声明  {type(exc).__name__}")

    lines = ["《保卫郭郭》Windows x64 第三方许可与声明", "",
             "清单包含本平台的 Cargo 依赖和构建工具。各组件保留原许可条件。",
             "组件下列出对应源码或发行包。可按编号查阅后附文本。", ""]
    numbers = {sha: f"[{i:03d}]" for i, sha in enumerate(texts, 1)}
    for entry in components:
        refs = " ".join(numbers[sha] for sha in entry["texts"].values())
        lines.extend([f"{entry['name']}    {entry['license']}    {refs}", entry["source"], ""])
    for sha, text in texts.items():
        lines.extend([f"{numbers[sha]}  {'-' * 60}", text, ""])
    if issues:
        lines = ["许可资料未齐，请勿随包分发。", *issues]
    notices = "\n".join(lines).encode()
    report = {"target": TARGET, "cargo_lock_sha256": digest(lock), "cargo_packages": len(packages),
              "expected_dll_sha256": DLL_SHA, "components": components, "issues": issues,
              "outside_scope": ["MinGW 链接对象", "前端代码及素材", "另行安装的 WebView2 Runtime"],
              "notices_sha256": digest(notices)}
    (OUT / "THIRD-PARTY-NOTICES.txt").write_bytes(notices)
    (OUT / "windows-notices.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Windows x64 共 {len(packages)} 个 Cargo 依赖，{len(texts)} 份不同文本，{len(issues)} 项待核实。")
    for issue in issues:
        print(issue)
    return 1 if issues else 0


if __name__ == "__main__":
    raise SystemExit(main())
