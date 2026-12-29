---
scope: "芽灯小队 Windows x64 本地构建、运行与验收"
keywords: ["Windows", "Tauri", "WebView2", "MinGW", "全屏", "存档"]
module: "桌面端"
triggers: "生成 Windows 试玩版、排查窗口和存档问题、准备桌面验收时"
last_updated: "2026-12-29"
---

# 《芽灯小队》Windows 试玩版

> 版本: v1.0 | 状态: 当前实现 | 维护人: Project 10086 制作组 | 最后更新: 2026/12/29

将 `yadeng-xiaodui.exe` 和 `WebView2Loader.dll` 放在同一目录，双击程序。电脑须已有 [Microsoft Edge WebView2 Runtime](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)。游戏内置关卡和素材，运行时无需启动开发服务器。当前只构建未签名的 x64 程序，不生成安装包。

窗口默认 1280 × 720，可拖动边缘调整，最小 800 × 450。按 F11 切换全屏。全屏时按 Esc 先回到窗口，窗口模式下的 Esc 沿用游戏的取消选择、暂停和关闭弹窗操作。

## 在仓库根构建

先按[发布手册](../operations/release.md)准备 Web 依赖。以下命令适用于已配置 Rust GNU、MinGW-w64 和本地 Cargo 依赖缓存的 Windows PowerShell。运行前确认 `gcc.exe`、`ar.exe`、`windres.exe` 可用。Tauri 的[官方 Windows 环境](https://v2.tauri.app/start/prerequisites/)使用 Microsoft C++ Build Tools，下面给出本项目的 GNU 构建路径。

```powershell
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'Web 构建失败' }
cargo.exe +stable-x86_64-pc-windows-gnu build --manifest-path src-tauri/Cargo.toml --release --offline --locked -j 4
if ($LASTEXITCODE -ne 0) { throw 'Windows 构建失败' }
Get-Item -LiteralPath src-tauri/target/release/yadeng-xiaodui.exe, src-tauri/target/release/WebView2Loader.dll
```

缺少依赖时离线构建会停止。按 [Cargo.lock](../../src-tauri/Cargo.lock) 准备齐对应版本后再运行。每次改动关卡、画面或音效后都要先更新 `dist`。[构建脚本](../../src-tauri/build.rs)跟踪该目录和窗口图标的修改。

## 宿主边界

- [Tauri 配置](../../src-tauri/tauri.conf.json)将 `../dist` 嵌入程序。Rust 管理窗口，WebView2 执行与 Web 版相同的 TypeScript 构建并绘制 Canvas。两端共用战斗规则，帧率需在相同关卡和输入下分别测量。
- [窗口入口](../../src-tauri/src/main.rs)仅允许导航到内置游戏首页，拒绝新窗口和下载。按[窗口权限](https://v2.tauri.app/security/capabilities/)和[内容安全策略](https://v2.tauri.app/security/csp/)限制访问，不向游戏开放文件、进程或网络接口。界面保留塔位坐标和图集裁片所需的行内样式。
- 进度保存在 WebView2 的本地存储中，与普通浏览器分开。升级时保留应用标识 `app.project10086.sprout` 和本地来源 `https://tauri.localhost/`。更改 [useHttpsScheme](https://v2.tauri.app/reference/config/#usehttpsscheme) 会切换存储来源，原进度可能无法读取。
- [程序图标](../../src-tauri/icons/icon.ico)取自[角色原图](../../art-source/actors.png)的飞鼠栗栗。以左上角为原点，从 (36, 836) 裁取 381 × 385 像素，左右各补 2 像素透明边，导出 256、64、48、32、16 像素图层。

## 验收与排查

1. 在独立目录只保留程序和加载库。断网启动，核对中文、图标、声音、关卡与设置。若提示缺少加载库，恢复同一构建的 DLL。若机器缺少运行时，按[运行时分发说明](https://v2.tauri.app/distribute/windows-installer/)单独准备，加载库不能代替运行时。
2. 在 100%、125% 和 150% 系统缩放下反复缩放窗口、切换全屏。确认点击命中、Esc 单次操作和切回桌面暂停，恢复后没有补算敌人移动。
3. 完成胜负各一局，调整音量，退出重启后核对星级和设置。按[验收矩阵](../testing/acceptance.md)另测冷启动、密集波帧时间和连续重开内存。构建成功只说明程序已生成。
4. 安装、覆盖升级、回退与签名另行验证。回退前备份进度，旧版本无法识别新存档时停止降级。

## 修改记录

| 日期 | 版本 | 修改内容 |
| --- | --- | --- |
| 2026/12/29 | v1.0 | 记录 Windows 本地构建、窗口按键、存档来源和验收方法。 |
