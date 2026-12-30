---
scope: "《保卫郭郭》Windows x64 内部验收包的第三方许可收集、复核和随包交付"
keywords: ["Windows", "Cargo.lock", "WebView2Loader.dll", "第三方许可", "SHA-256"]
module: "发布运维"
triggers: "制作 Windows 便携版、升级 Rust 依赖或更换 WebView2 加载库时"
last_updated: "2026-12-30"
---

# Windows 便携版第三方许可手册

> 版本: v1.1 | 状态: 当前实现 | 维护人: 项目组 | 最后更新: 2026/12/30

内部验收包在游戏程序和加载库旁放一份完整的 `THIRD-PARTY-NOTICES.txt`。它列出 Windows 依赖、源码获取地址、许可和版权声明。游戏仍需要电脑预装 [WebView2 Runtime](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)。不要把运行时安装包或开发目录一起压缩。

## 生成与复核

先按 [Windows 构建说明](../platforms/windows.md)准备好 x64 程序和配套 DLL。在同一个构建环境中使用 Python 3.11 以上版本、原构建使用的 Rust GNU 工具链和完整的 Cargo 缓存。需要保留缓存内的 `.crate` 原始归档及工具链内的标准库版权说明。

在仓库根目录打开 PowerShell。使用默认 Cargo 缓存时无需设置环境变量。若项目使用 `src-tauri/target/local-registry`，工具会在未指定 `CARGO_HOME` 时采用该目录。首次运行允许从指定的公开来源补齐本地缺失的声明。

```powershell
python.exe -B -X utf8 tools/windows-notices.py --fetch
if ($LASTEXITCODE -ne 0) { throw '许可资料未齐，停止打包' }
```

后续去掉 `--fetch` 即可离线复核。若已将程序复制到独立目录，用 `--dll` 指定那份 DLL，确保核对的是将要交付的文件。

```powershell
python.exe -B -X utf8 tools/windows-notices.py --dll src-tauri/target/release/WebView2Loader.dll
if ($LASTEXITCODE -ne 0) { throw '许可核对失败，停止打包' }
$folder = 'test-results/windows-notices'
$report = Get-Content -Raw -Encoding UTF8 -LiteralPath "$folder/windows-notices.json" | ConvertFrom-Json
$hash = (Get-FileHash -LiteralPath "$folder/THIRD-PARTY-NOTICES.txt" -Algorithm SHA256).Hash
if ($report.issues.Count -or $hash -ne $report.notices_sha256) { throw '许可文本与记录不符' }
```

| 输出 | 用途 |
| --- | --- |
| `THIRD-PARTY-NOTICES.txt` | 0.8.0 候选包的标题应为「《保卫郭郭》Windows x64 第三方许可与声明」。仅在命令成功且校验相符后，原样复制到便携包根目录。组件名称后的编号对应文末正文 |
| `windows-notices.json` | 内部复核用。记录目标平台、锁文件哈希、组件版本、来源、各原始文本的 SHA-256、未决项和随包文本哈希 |
| `sources/` | 仅保存按 SHA-256 命名的补充许可和声明，供离线复核。缓存与生成物均留在忽略目录内 |

## 核对依据

- [收集工具](../../tools/windows-notices.py)读取 [Cargo.lock](../../src-tauri/Cargo.lock)，通过 [Cargo metadata](https://doc.rust-lang.org/cargo/commands/cargo-metadata.html) 的 `--locked --offline --filter-platform x86_64-pc-windows-gnu` 获取依赖图。包含构建工具，范围可能大于最终链接进程序的代码。按锁文件校验本地归档，读取包内及子目录中的许可、版权和声明文件，相同字节的正文只收录一次。
- `alloc-stdlib` 和 `webview2-com` 系列缺失的许可取自对应发行提交的 [Dropbox](https://github.com/dropbox/rust-alloc-no-stdlib/blob/0a81fd6928ea3b33c8cd484aa4575d50ffb98012/LICENSE) 与 [webview2-rs](https://github.com/wravery/webview2-rs/blob/edc2caf886175ccaebe86078c9cfe1ae2a187328/LICENSE) 上游仓库。`selectors` 声明 MPL-2.0，采用 [Mozilla 标准正文](https://www.mozilla.org/media/MPL/2.0/index.txt)。工具还从构建工具链读取 Rust 标准库版权声明，转成纯文本收录。
- 微软的加载库单独核对。[Microsoft.Web.WebView2 1.0.3800.47 许可](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3800.47/License)要求二进制分发时保留版权、条件与免责声明，未经许可不得使用微软或贡献者的名义背书。工具在内存中核对 [NuGet 发行包](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3800.47)及其 x64 DLL，只缓存 `LICENSE.txt` 和 `NOTICE.txt`。版本、来源及预期 SHA-256 固定在工具中。

## 异常与交付边界

缺少依赖、声明或校验不符时停止打包。先查看命令输出和当次生成的 `issues`，修复缓存或恢复同一构建的 DLL 后重跑。升级依赖时核对新版本的官方原文和二进制，再更新来源与哈希。不要跳过校验或沿用上次成功的清单。

此工具只核对上述文件。MinGW 链接对象、前端代码和素材由发布人员另行核对。跨组织分发前按 [MPL 2.0 第 3 节](https://www.mozilla.org/en-US/MPL/2.0/#responsibilities)核实适用组件的源码获取方式，若改动过受许可覆盖的文件，需提供对应改动后的源码。公开发行、签名与渠道审核依照[发布手册](release.md)执行。

## 修改记录

| 日期 | 版本 | 修改内容 |
| --- | --- | --- |
| 2026/12/30 | v1.1 | 补充随包声明标题的游戏名核对要求。 |
| 2026/12/29 | v1.0 | 记录 Windows 许可收集、离线核对、随包文件与分发边界。 |
