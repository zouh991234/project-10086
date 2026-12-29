---
scope: "芽灯小队 Windows x64 本地构建、运行与验收"
keywords: ["Windows", "Tauri", "WebView2", "MinGW", "全屏", "存档", "帧间隔", "JS 堆"]
module: "桌面端"
triggers: "生成 Windows 试玩版、排查窗口和存档问题、准备桌面验收时"
last_updated: "2026-12-30"
---

# 《芽灯小队》Windows 试玩版

> 版本: v1.6 | 状态: 试玩 | 维护人: Project 10086 制作组 | 最后更新: 2026/12/30

**0.6.0 提供未签名的 Windows x64 便携试玩版。** 解压后保留同目录的 `yadeng-xiaodui.exe`、`WebView2Loader.dll` 和 `THIRD-PARTY-NOTICES.txt`，双击 EXE。电脑须已有 [Microsoft Edge WebView2 Runtime](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)。关卡、插画与战斗都在本机运行，游客可直接游玩。安装包和签名仍待完成。

[账号包](windows-account.md)可通过同一游戏账号在 Web 和 Windows 间同步最高星、奖章与佩戴状态。退出程序后需重新登录。战斗断点、英雄、贵族、星露、名片框、声音设置和教学标记留在各自设备，详见[存档说明](../development/saves.md)。

窗口默认 1280 × 720，可拖动边缘调整，最小 800 × 450。[全屏按键](../../src-tauri/src/fullscreen.js)由窗口预先注册。F11 切换全屏，全屏时 Esc 只退回窗口，窗口模式下的 Esc 沿用游戏的取消选择、暂停和关闭弹窗操作。

## 在仓库根构建

先按[发布手册](../operations/release.md)准备 Web 依赖。以下命令适用于已配置 Rust GNU、MinGW-w64 和本地 Cargo 依赖缓存的 Windows PowerShell。运行前确认 `gcc.exe`、`ar.exe`、`windres.exe` 可用。Tauri 的[官方 Windows 环境](https://v2.tauri.app/start/prerequisites/)使用 Microsoft C++ Build Tools，下面给出本项目的 GNU 构建路径。未设置 `YADENG_ACCOUNT_URL` 时生成单机包。需要联机时按[账号包构建说明](windows-account.md)单独配置和测试。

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
- [窗口入口](../../src-tauri/src/main.rs)仅允许导航到内置游戏首页，拒绝新窗口和下载。按[窗口权限](https://v2.tauri.app/security/capabilities/)和[内容安全策略](https://v2.tauri.app/security/csp/)限制文件、进程与网络访问。账号包仅为主窗口提供固定账号命令，由 Rust 访问打包时指定的 HTTPS 服务。界面保留塔位坐标和图集裁片所需的行内样式。
- 进度保存在 WebView2 的本地存储中，与普通浏览器分开。升级时保留应用标识 `app.project10086.sprout` 和本地来源 `https://tauri.localhost/`。更改 [useHttpsScheme](https://v2.tauri.app/reference/config/#usehttpsscheme) 会切换存储来源，原进度可能无法读取。
- [程序图标](../../src-tauri/icons/icon.ico)取自[角色原图](../../art-source/actors.png)的飞鼠栗栗。以左上角为原点，从 (36, 836) 裁取 381 × 385 像素，左右各补 2 像素透明边，导出 256、64、48、32、16 像素图层。

## 验收与排查

1. 将便携版完整解压到独立目录。断网启动，核对中文、图标、声音、关卡与设置。若提示缺少加载库，恢复同一构建的 DLL。若机器缺少运行时，按[运行时分发说明](https://v2.tauri.app/distribute/windows-installer/)单独准备，加载库不能代替运行时。
2. 在 100%、125% 和 150% 系统缩放下反复缩放窗口、切换全屏。确认点击命中、Esc 单次操作和切回桌面暂停，恢复后没有补算敌人移动。
3. 完成胜负各一局，调整音量，退出重启后核对星级和设置。按[验收矩阵](../testing/acceptance.md)另测冷启动、密集波帧时间和连续重开内存。构建成功只说明程序已生成。
4. 安装、覆盖升级、回退与签名另行验证。回退前备份进度，旧版本无法识别新存档时停止降级。

## 0.6.0 Windows x64 便携包

- `06006b5` 附带账号入口的构建使用锁定依赖离线编译。前序候选单机、账号两种编译模式各过相同的 8 个 Rust 测试。最终核对 242 个 Cargo 依赖与 163 份不同声明，未决 0。EXE、DLL、中文说明和声明四份均从 ZIP 解压并逐个比对原件。EXE 23,147,520 字节，SHA-256 前 12 位 `cf916a926465`。ZIP 15,248,962 字节，前 12 位 `cfff4b8fa485`。
- Windows 11 10.0.26300、Radeon 880M、WebView2 154.0.4258.37，内容区和画布均为 1280 × 720，96 DPI。实际运行解压后的 EXE，切 AWM 海报、免费领取、设为出战、建豆荚，M14 发动后下一式变为 AWM。暂停、F11、Esc、回营保存与页面重载后仍是魔王郭和 AWM。未使用线上账号注册。
- 另一组首次启动到按钮可操作上界 796.2 ms，首次内容绘制 104 ms。重启分别 830 ms 和 164 ms。首波 10.001 秒，1,199 个间隔，119.99 FPS，帧间隔 P95 为 8.4 ms，回调 P95 为 0.4 ms，无超过 33.3 ms 的样本。按十次空木台，点击到下一帧的 P50 / P95 为 2.65 / 9.7 ms。暂停 2.004 秒记录 0 次页面 RAF 回调。
- 强制回收后，重开第 0、1、5、10 次 JS 堆为 3.478、3.671、3.717、3.818 MiB，节点 254、256、256、256，监听器 78、78、78、79。短期堆读数上升，不能据此判断长期泄漏。独立双倍速对局在第 113 步保存，真正退出并重新启动后继续到 164 步。完整验收与包边界见[0.6.0](../testing/0.6.0.md)。

## 0.5.3 的 Windows x64 试玩

- 以 `fd53445` 构建。使用已锁定的 GNU 工具链离线编译。独立游客模式和指定试玩账号服务的模式各过 8 个 Rust 测试。两组使用同一套用例。
- 核对归档内 EXE、WebView2Loader.dll、中文说明与第三方声明共四个文件。声明工具检查 242 个 Cargo 依赖，汇总 163 份不同文本，未决条目为 0。该范围不覆盖 MinGW 链接对象、Web 前端与素材、另装的 WebView2 Runtime。仍需独立完成发行许可审查。
- 在 WebView2 154.0.4258.37 真实窗口确认开局、建塔扣款、开波、暂停、全屏与 Esc 退出及返回营地。[本版验收](../testing/0.5.3.md)另列成品校验和平台覆盖范围。没有针对该包申请签名、生成安装器、重测外部账号注册或上架。

### 0.5.3 便携版实测

Windows 11 10.0.26300，AMD Radeon 880M，WebView2 154.0.4258.37，96 DPI、DPR 1，窗口和画布均为 1280 × 720。Canvas 2D 与 GPU 合成启用。两次分别保存到 `test-results/windows53-performance/performance.json` 和 `test-results/windows53-long/performance.json`，均为同一 EXE。

- **首波**。首次启动至营地可操作的上界为 856.4 ms，同目录再开为 662.6 ms。10.001 秒内 1,200 个帧间隔，每秒 119.99 次回调。间隔 P50 / P95 为 8.3 / 8.5 ms，回调同步耗时 P95 为 0.6 ms。暂停 2,015.2 ms 内无页面 RAF。十次点击至下一帧确认状态的 P50 / P95 为 2.7 / 3.6 ms。关闭后重启读回第 114 步，2× 续玩推进到第 160 步。
- **长测**。同一脚本传入 `--performance --restarts 120`。预热后第 1、30、60、90、120 次重开，强制 GC 后的 JS 堆依次为 3.195、3.439、3.532、3.569、3.607 MiB。上述各点 DOM 节点均为 243，文档 2 份，监听器 74–75 个。重启从第 112 步续玩到第 167 步。读数只覆盖该机脚本堆和帧回调，不代表显存、整机内存、物理显示延迟或所有刷新率。

## 真实窗口回归与性能取样

安装[固定版本的 Playwright](../../tests/browser/requirements.txt) 后，从仓库根依次运行。示例指向 0.6.0 交付目录，省略目录时使用 `src-tauri/target/release`。取样期间让游戏保持前台，避免同时编译、录屏或执行其他性能测试。

```powershell
python -B -X utf8 tests/browser/windows.py outputs/v0.6.0/Windows --evidence test-results/windows60-smoke-repeat
python -B -X utf8 tests/browser/windows.py outputs/v0.6.0/Windows --performance --evidence test-results/windows60-performance-repeat
```

[窗口脚本](../../tests/browser/windows.py)只给本次启动的 WebView2 指定临时用户目录和本机回环调试端口。常规回归检查开局、建塔扣费、开波、暂停、F11、Esc 和返回营地。性能模式另存 `performance.json` 和截图。再次取样时更换 `--evidence` 目录以保留原记录。

| 项目 | 取样方法与读数含义 |
| --- | --- |
| 启动 | 从启动 EXE 到首次确认营地主按钮可点击，包含自动化连接与检查时间，记录为上界。分别报告空白用户目录首次启动和同一目录再次启动。页面首次内容绘制以页面导航为起点。 |
| 第一波 | 窗口内容区为 1280 × 720 CSS 像素，记录系统 DPI、设备像素比和画布像素。晴风草甸第 3、4 号塔位建豆荚，原速预热 1 秒后采 10 秒。相邻游戏 RAF 时间戳之差用于计算 P50、P95 和超过 33.3 ms 的占比。FPS 为间隔数除以累计间隔秒数。 |
| 点击和暂停 | 另开一局，连续点空木台 10 次，记录从点击事件时间戳到下一次 RAF 确认选中状态切换的时间。这是软件估算，未包含显示器呈现。暂停后另取 2 秒统计页面 RAF 回调次数和同步耗时。 |
| 连续重开 | 默认记录预热后与重开第 1、5、10 次。增加 `--restarts` 时加测每 30 次与末次。各次回到空场布阵，等过场结束、强制 GC 后记录 JS 已用堆、DOM 节点和监听器。JS 堆仅覆盖脚本运行时，不能据此推算进程总内存、显存或长期泄漏。 |
| 退出续玩 | 双倍速打碎第 9 号塔位蜜晶，保存回营并正常关闭窗口。用同一隔离目录重启 EXE，检查波次、步号、塔位、金币、萤火和倍速，再确认战斗继续推进。 |

### 0.5.1 便携版实测

`aa8102d` 使用 Windows 11、WebView2 154.0.4258.37、Radeon 880M 和 150% 缩放。1280 × 720 窗口绘制到 1920 × 1080 画布。EXE 为 22,452,224 字节，SHA-256 前 12 位 `80df72a75386`。真实窗口已操作开局、建造、暂停恢复、F11、Esc 和保存回营。重启后两倍速续玩从第 113 步到第 177 步。

首波 10 秒中记录 1,200 个帧间隔，P95 为 8.5 ms，回调本身 P95 为 0.5 ms。暂停 2 秒无帧回调。十次点击到下一帧的 P50 为 4.0 ms，P95 为 7.3 ms。重开第 1 次至第 10 次，文档 1 份、DOM 节点 214、监听器 69，回收后 JS 堆由 3.153 MiB 增至 3.308 MiB。回调频率不代表物理屏幕的实际显示延迟。记录在 `test-results/windows51-performance/performance.json`。

### 0.5.0 便携版实测

Windows 11、WebView2 154.0.4258.37 实窗通过开局、暂停、F11 全屏、Esc 退回窗口和重启续玩检查。交付目录 `outputs/v0.5.0/Windows` 的 EXE 为 22,451,712 字节，SHA-256 前 12 位 `c8149cb5ac87` 与 `test-results/windows05-performance/performance.json` 一致。[Web 与 EXE 联机验收](windows-account.md)另列。

Playwright 1.62.0 驱动前台窗口，内容区 1280 × 720 CSS 像素，144 DPI，设备像素比 1.5，画布 1920 × 1080。Canvas 2D 和 GPU 合成均已启用。

| 观察项 | 读数 |
| --- | --- |
| 菜单可点击时间上界 | 首次 1,131.3 ms，重启 734.1 ms。页面首次内容绘制分别为 96 和 148 ms |
| 晴风草甸第一波 | 10 秒内 1,200 个帧间隔，每秒 120 次回调。间隔 P50 / P95 为 8.3 / 8.4 ms，最大 8.9 ms。回调同步耗时 P95 为 0.5 ms |
| 点击与暂停 | 10 次点击至下一帧确认状态切换的 P50 / P95 为 3.15 / 4 ms。暂停 2,001.2 ms 内页面 RAF 回调 0 次 |
| 重开后强制 GC | 基线、第 1、5、10 次的 JS 已用堆依次为 3.025、3.077、3.139、3.229 MiB，累计增加 0.204 MiB。DOM 节点从 212 增至 214 后保持稳定，文档 1 份，监听器 69 个 |
| 关闭后再打开 | 首波第 113 步保存，重启读回同一步，2× 续玩后推进至第 176 步。135 金、1 枚萤火、第 3 号塔位一级豆荚与第 9 号空塔位均保留 |

性能取样仅覆盖本机首波与短时重开。RAF 回调频率不能代表显示器实际呈现帧数。密集波、不同缩放、长时内存、安装与覆盖升级仍需单独验证。

### 0.4.0 便携版历史对照

**本机真实窗口冒烟和性能脚本通过。** [0.4.0 验收记录](../testing/0.4.0.md)使用的便携版 EXE 的 SHA-256 前 12 位为 `16db43001aa4`。本表来自 `test-results/windows-final-04/performance.json`，不与较早的同版本程序合并。

2026/12/29 在 Windows 11 10.0.26300 上用 Playwright 1.62.0 驱动前台窗口。处理器 AMD Ryzen AI 9 H 365，内存约 31 GiB，显卡 Radeon 880M。窗口内容区 1280 × 720，144 DPI，设备像素比 1.5，画布 1920 × 1080。WebView2 154.0.4258.37 使用 D3D11，报告 Canvas 2D 和 GPU 合成均已启用。

| 观察项 | 本次读数 |
| --- | --- |
| 菜单可点击时间上界 | 首次启动 2,857.9 ms，同一测试用户目录重启 1,116.8 ms。两次页面首次内容绘制分别为 200 和 188 ms |
| 第一波 | 1,190 个帧间隔共 10.001 秒，每秒 118.99 次回调。间隔 P50 / P95 为 8.3 / 8.6 ms，最大 33.3 ms，超过 33.3 ms 的占比为 0。回调同步耗时 P95 为 0.9 ms |
| 点击与暂停 | 10 次点击至下一帧确认状态切换的 P50 / P95 为 7.4 / 10.4 ms。暂停 2,011.7 ms 内记录到 0 次页面 RAF 回调 |
| 重开后强制 GC | 基线、第 1、5、10 次的 JS 已用堆依次为 2.915、2.961、3.049、3.146 MiB，累计增加 0.231 MiB。四次均为 1 份文档、212 个 DOM 节点、65 个 JS 监听器 |
| 关闭后再打开 | 第 1 波第 114 步保存，重启后读回第 114 步，继续后复查到第 210 步。保留 135 金、1 枚萤火、2× 倍速、第 3 号塔位的一级豆荚和已清空的第 9 号塔位 |

以上为单次 Tauri 与 WebView2 真实窗口取样。帧回调频率不能证明屏幕实际呈现帧数，短时强制 GC 也不能排除长期内存增长。桌面密集波、其他显示缩放比例、多轮启动、安装升级和签名仍按[验收矩阵](../testing/acceptance.md)单独验证。

## 修改记录

| 日期 | 版本 | 修改内容 |
| --- | --- | --- |
| 2026/12/30 | v1.6 | 补入 0.6.0 解压实测、技能断点和性能取样。 |
| 2026/12/29 | v1.5 | 记录 0.5.3 便携包校验、两种编译模式、窗口操作、续玩与 120 次重开。 |
| 2026/12/29 | v1.4 | 记录 0.5.1 账号便携包运行、按键和性能实测。 |
| 2026/12/29 | v1.3 | 记录构建、全屏按键、账号与本机存档边界，补充 0.5.0 实窗性能及重启续玩结果，保留 0.4.0 对照。 |
