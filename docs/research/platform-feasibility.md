---
scope: "Project 10086 从 Web 迁移至微信小游戏、Android、iOS 和 Windows 的条件、取舍与验收"
keywords: ["微信小游戏", "Canvas 2D", "Capacitor", "Tauri", "Electron", "分包", "平台验证"]
module: "平台适配"
triggers: "选择宿主、制作实验包、核对渠道门槛或评估移植代价时"
last_updated: "2026-12-29"
---

# Project 10086 跨平台可行性预研

> 版本: v1.0 | 状态: 未实施 | 维护人: 项目组 | 最后更新: 2026/12/29

**推荐顺序为 Web 原生 Canvas 2D、微信小游戏独立入口、Capacitor 手机应用、Tauri Windows 安装包。** 战斗规则、数据、固定步进和可重放输入始终共用。每个宿主分别接管视口、输入、音频、资源与持久化。先拿同一张地图验证迁移成本，再扩充素材。

本文记录方案与实验条件。**查阅日期统一为 2026-12-29**。下表和各节的依据来自官方文档、项目发行页和包注册表。建议与通过条件用于后续验收。实际通过情况以逐平台测试记录为准。版本是当日可取得的稳定发行快照，项目依赖以锁文件为准。

## 平台决策矩阵

| 目标 | 依据与版本 | 复用范围、体积和调试 | 选择与代价 |
| --- | --- | --- | --- |
| M1 Web | [Canvas 2D](https://developer.mozilla.org/zh-CN/docs/Web/API/CanvasRenderingContext2D) 属于浏览器 API，按浏览器实测版本记录 | 游戏直接加载编译代码和素材。能用浏览器性能工具与自动化输入复现实战 | 先交付静态 Web 构建。预算按首屏下载量、纹理解码和画布像素分别核算 |
| M2 微信小游戏 | [基础库更新日志](https://developers.weixin.qq.com/miniprogram/dev/framework/release/) 首项为 3.18.3，2026-12-04。[小游戏类型包 3.8.24](https://registry.npmjs.org/minigame-api-typings/3.8.24) 为 MIT，仅提供开发期声明 | 复用模拟、配置及经过验证的绘图指令。重做依赖 DOM 的菜单、字体装载、音频解锁和触控绑定。开发者工具与真机需分别取证 | 采用平台 JS 入口和原生画布。优先排查按钮、包体及素材格式，避免后期批量重做 |
| M3 Android / iOS | [Capacitor 9.2.1](https://github.com/ionic-team/capacitor/releases/tag/9.2.1)，2026-12-22，[MIT](https://raw.githubusercontent.com/ionic-team/capacitor/9.2.1/LICENSE) | 复用 Web 的场景与界面，打包静态文件及原生外壳。通过 Android Studio、Xcode 和 WebView 调试，实际 APK、IPA 大小待测 | 首选移动壳。保留两个原生项目的构建、签名、升级和设备验证成本 |
| M4 Windows | [Tauri 2.13.1](https://github.com/tauri-apps/tauri/releases/tag/tauri-v2.13.1)，2026-12-12。[Rust 核心](https://crates.io/api/v1/crates/tauri/2.13.1)、[CLI 2.13.1](https://registry.npmjs.org/@tauri-apps/cli/2.13.1)、[JS API 2.13.0](https://registry.npmjs.org/@tauri-apps/api/2.13.0) 均标明 Apache-2.0 或 MIT | 复用 Web 构建，系统 WebView2 渲染。需 Rust / MSVC，分别定位窗口、渲染和原生桥接问题 | 选 NSIS 的 `-setup.exe` 作为首款 Windows 安装包。需验证 WebView2 缺失、离线安装和系统运行时更新 |
| Windows 备选 | [Electron 45.8.2](https://github.com/electron/electron/releases/tag/v45.8.2)，2026-12-18，[MIT](https://raw.githubusercontent.com/electron/electron/v45.8.2/LICENSE) | [随包提供 Chromium 与 Node.js](https://www.electronjs.org/docs/latest/)。[发行资产数据](https://api.github.com/repos/electron/electron/releases/tags/v45.8.2) 中 win32-x64 运行时 zip 为 158,598,101 字节，约 151.3 MiB，尚未含游戏 | 仅在 WebView2 的兼容差异或部署条件持续阻断时重评。需跟进[最近三个稳定主版本的支持窗口](https://www.electronjs.org/docs/latest/tutorial/electron-timelines) |

**取舍依据。** 封装工具不会改变同一张画布的游戏规则，也不能保证固定帧率。对本项目，首要成本是适配微信无 DOM 环境和不同设备的绘制吞吐。高密度弹道先在目标设备测帧时间，再决定是否把渲染器换成精灵批处理。换壳之前保持同一输入记录和同一份资源清单，避免将包内资源差异误判为运行时差异。

**发行边界。** 上述开源许可允许按条款商业使用。发布时保留所选许可及版权声明，逐项检查转发的三方组件。Tauri 可选 [MIT](https://raw.githubusercontent.com/tauri-apps/tauri/tauri-v2.13.1/LICENSE-MIT) 或 [Apache-2.0](https://raw.githubusercontent.com/tauri-apps/tauri/tauri-v2.13.1/LICENSE-APACHE-2.0)。Electron 另有 [Chromium 许可文件](https://raw.githubusercontent.com/electron/electron/v45.8.2/script/zip_manifests/dist_zip.win.x64.manifest)。游戏名称、音画内容、平台 SDK、商店分发和签名资格另行核验。

## 微信小游戏的首要风险

### 小程序页面与小游戏的实际差别

| 维度 | 普通小程序 | 微信小游戏 | 对工程的约束 |
| --- | --- | --- | --- |
| 入口与页面 | [目录结构](https://developers.weixin.qq.com/miniprogram/dev/framework/structure.html) 由 `app.js`、`app.json` 和各页面 JS、WXML 等组成 | [新手教程](https://developers.weixin.qq.com/minigame/dev/guide/develop/start.html) 指定 `game.js` 为主入口、`game.json` 为运行配置。[进阶指南](https://developers.weixin.qq.com/minigame/dev/guide/develop/develop.html) 明确无 DOM 和 CSS | 构建独立 JS 入口，不把 `index.html` 直接导入小游戏。模拟模块禁止在加载时读取浏览器全局对象 |
| 绘制与交互 | [Canvas 组件](https://developers.weixin.qq.com/miniprogram/dev/component/canvas.html) 位于页面，可绑定触摸事件 | [首次创建画布](https://developers.weixin.qq.com/minigame/dev/api/render/canvas/wx.createCanvas.html) 得到唯一上屏画布，之后创建离屏画布。[2D 上下文](https://developers.weixin.qq.com/minigame/dev/api/render/canvas/RenderingContext.html) 可处理绘制 | 先创建主画布，再创建缓存层。地图坐标、按钮命中区域和绘制必须使用同一视口变换 |
| 运行环境 | 小程序专用页面组件和页面样式 | [运行环境](https://developers.weixin.qq.com/minigame/dev/guide/runtime/env.html) 列出 iOS 的 JavaScriptCore、Android 的 V8 与开发工具的 NW.js。[适配说明](https://developers.weixin.qq.com/minigame/dev/guide/runtime/adapter.html) 明确浏览器兼容层覆盖有限 | 不依赖 `window`、`document`、浏览器资源 URL 或 CSS 布局。若 Web 采用 DOM 按钮，小游戏需另绘并映射成同一组操作 |
| 资源与存储 | 页面文件随项目编译。普通小程序有自己的上传白名单 | [小游戏代码包](https://developers.weixin.qq.com/minigame/dev/guide/base-ability/code-package.html) 使用不同白名单。[文件系统](https://developers.weixin.qq.com/minigame/dev/guide/base-ability/file-system.html) 将包文件与本地临时、缓存、用户文件分开 | 游戏资产只使用逻辑标识符。平台加载器映射为包内根路径、已下载路径或 Web 构建 URL，存档不保存临时文件路径 |
| 发布 | [成员权限及发布流程](https://developers.weixin.qq.com/miniprogram/dev/framework/quickstart/release.html) 由后台角色控制 | [游戏类目](https://developers.weixin.qq.com/minigame/introduction/guide/type.html) 有专门约束。测试号可体验，不能上传发布或验证商业化 | 区分本地构建、预览扫码、体验版和正式版，分别留证。注册、类目与正式提审由负责人处理 |

**两份官方配置文档存在分歧。** [通用开发者工具文档](https://developers.weixin.qq.com/miniprogram/dev/devtools/projectconfig.html#compileType) 及[微信官方示例的特定提交](https://github.com/wechat-miniprogram/minigame-demo/blob/022541146e72f4b0366205c6e45feccb275df7ca/project.config.json) 写 `compileType: "game"`，[小游戏专页](https://developers.weixin.qq.com/minigame/dev/devtools/projectconfig.html#compileType) 写 `minigame`。实验模板优先前者。首次导入前用目标稳定工具新建空白小游戏核对生成值，确认项目识别为小游戏并能加载 `game.js`。个人设置 `project.private.config.json` 留在本机。

### 运行时接入建议

下表是需要单独验证的平台动作。微信[基础库按客户端版本灰度](https://developers.weixin.qq.com/minigame/dev/guide/runtime/client-lib/)，每次实测同时记录[客户端版本及 SDKVersion](https://developers.weixin.qq.com/minigame/dev/api/base/system/wx.getAppBaseInfo.html)、机型、系统、工具版本。建议首轮实验选支持表内能力的基础库，最低兼容版本待覆盖率与真机结果确定。

| 环节 | 官方依据 | 实验动作和通过条件 |
| --- | --- | --- |
| 方向和像素比 | [游戏配置](https://developers.weixin.qq.com/minigame/dev/reference/configuration/app.html)、[窗口信息](https://developers.weixin.qq.com/minigame/dev/api/base/system/wx.getWindowInfo.html)、[胶囊位置](https://developers.weixin.qq.com/minigame/dev/api/ui/menu/wx.getMenuButtonBoundingClientRect.html)、[尺寸变化](https://developers.weixin.qq.com/minigame/dev/api/ui/window/wx.onWindowResize.html) | `getWindowInfo` 自 2.20.1 可用。`safeArea` 可能缺失且按正竖屏描述。按方向复核，扣除胶囊遮挡后计算逻辑视口。像素比只影响画布分辨率，避免触点二次放大 |
| 点击和取消 | [开始](https://developers.weixin.qq.com/minigame/dev/api/device/touch-event/wx.onTouchStart.html)、[结束](https://developers.weixin.qq.com/minigame/dev/api/device/touch-event/wx.onTouchEnd.html)、[取消](https://developers.weixin.qq.com/minigame/dev/api/device/touch-event/wx.onTouchCancel.html)、[触点字段](https://developers.weixin.qq.com/minigame/dev/api/device/touch-event/Touch.html) | 按 `identifier` 跟踪指针，取 `changedTouches` 的 `clientX/Y` 逆变换到世界坐标。手势取消、拖出按钮、多指抬起均不得重复扣费 |
| 时钟和焦点 | [帧回调](https://developers.weixin.qq.com/minigame/dev/api/render/frame/requestAnimationFrame.html)、[隐藏](https://developers.weixin.qq.com/minigame/dev/api/base/app/life-cycle/wx.onHide.html)、[回前台](https://developers.weixin.qq.com/minigame/dev/api/base/app/life-cycle/wx.onShow.html) | 隐藏时冻结步进、清掉手势，停音并保留玩家暂停状态。回前台重设时钟基准，等待玩家继续，避免补算后台战斗 |
| 音乐与音效 | [WebAudioContext](https://developers.weixin.qq.com/minigame/dev/api/media/audio/WebAudioContext.html)、[InnerAudioContext](https://developers.weixin.qq.com/minigame/dev/api/media/audio/wx.createInnerAudioContext.html)、[音频中断](https://developers.weixin.qq.com/minigame/dev/api/base/app/app-event/wx.onAudioInterruptionBegin.html) | 2.19.0 起可实验 `wx.createWebAudioContext()` 的振荡器、增益和缓冲源。分别验证静音、来电、恢复与连发。长音轨若改用独立播放器，关卡卸载时释放实例 |
| 图片和内存 | [创建图片](https://developers.weixin.qq.com/minigame/dev/api/render/image/wx.createImage.html)、[加载回调](https://developers.weixin.qq.com/minigame/dev/api/render/image/Image.html)、[内存告警](https://developers.weixin.qq.com/minigame/dev/api/device/memory/wx.onMemoryWarning.html) | 先绑定加载成功与失败，再设路径。失败显式可重试。卸掉未使用主题图、离屏纹理和粒子缓存。2048 × 2048 的 RGBA8 单份像素约 16 MiB，另有解码和渲染开销 |
| 配置和进度 | [写入](https://developers.weixin.qq.com/minigame/dev/api/storage/wx.setStorageSync.html)、[读取](https://developers.weixin.qq.com/minigame/dev/api/storage/wx.getStorageSync.html) | 平台文档标明单键至多 1 MB、总计 10 MB。只存小型带版本数据，在结算和设置改变后保存。模拟存储失败、升级与被清理，提示写入失败并保留可用旧档 |

### 代码包与文件

1. **按发行包设计容量。** [分包加载](https://developers.weixin.qq.com/minigame/dev/guide/base-ability/subPackage/useSubPackage.html) 列出的主包上限为 4M，主包与全部分包合计 30M，独立分包单个至多 4M，普通分包受总量限制。项目建议主包先预留约四分之一余量，容纳启动、首关必需资源和出错重试界面。最终以工具的代码包分析和上传校验为准。
2. **按主题拆分。** 在 `game.json` 中声明 `subpackages`。目录包提供自己的 `game.js`，`wx.loadSubpackage` 成功后开放主题。失败时保留原场景并支持重试。`wx.preDownloadSubpackage` 需要基础库 3.4.9 或更高，预下载完仍需执行加载。第一张地图不依赖该优化。
3. **复核真实资源。** [上传白名单](https://developers.weixin.qq.com/minigame/dev/guide/base-ability/code-package.html) 包含 PNG、JPG、JSON、MP3、WAV 等，查阅时未列 WebP。即使模拟器能读也不能据此推断可上传。若 Web 发布为 WebP，保留可追溯的源图，为小游戏导出 PNG 透明图和 JPG 背景并核对裁切、透明度及图集坐标。
4. **区分读写空间。** [包文件规则](https://developers.weixin.qq.com/minigame/dev/guide/base-ability/file-system.html) 要求相对包根定位且不可改写，避免以点斜杠开头。用户目录取 `wx.env.USER_DATA_PATH`。本地缓存和用户文件共用 200 MB 常规额度，和键值存储分立。远端扩展包才需要核对[服务器域名与 HTTPS 要求](https://developers.weixin.qq.com/minigame/dev/guide/base-ability/network.html)，不能把本机开发地址带入发布包。

### 微信渠道前置条件

必须先确认原创正式名称、主体、类目和运营方式。查阅[资质审核 IAA](https://developers.weixin.qq.com/minigame/introduction/guide/zzsh-iaa.html)、[资质审核 IAP](https://developers.weixin.qq.com/minigame/introduction/guide/zzsh-iap.html) 与[小程序备案](https://developers.weixin.qq.com/minigame/introduction/guide/xcxba.html)后，由负责人按账号实际要求准备材料。项目尚未决定虚拟支付和商业化，不能提前代选分类。

注意[小游戏备案](https://developers.weixin.qq.com/minigame/introduction/guide/nrjs.html)对 IAA 单机流程列出特定安排，[版本审核](https://developers.weixin.qq.com/minigame/introduction/guide/bbsh.html)则写有小程序备案前置条件。不能推断本项目必然享受例外。提审前以账号实际流程复核两项备案的状态、隐私说明、适龄提示及引擎信息，留存人工确认。正式名称和主体应在提交备案前定稿。

## 手机应用与桌面端

### 手机应用

**建议以同一份 Web 生产资源装入 Capacitor，再替换宿主能力。** [安装文档](https://capacitorjs.com/docs/getting-started) 说明 `webDir` 应指向静态构建目录，`npx cap sync` 负责拷贝并同步原生依赖。同步后断网冷启动，确保界面、图片、音乐不依赖开发服务器。

- [环境文档](https://capacitorjs.com/docs/getting-started/environment-setup) 要求 Node.js 24 及以上。9.x 的 [Android](https://capacitorjs.com/docs/android) 路线要求 Android Studio 至少 2026.1.4，支持 API 26 起的设备，[升级说明](https://capacitorjs.com/docs/updating/9-0) 的编译与目标 SDK 为 37。还须验证所选 Web 构建语法和设备 WebView，系统版本合格不能证明绘制效果达标。
- [iOS](https://capacitorjs.com/docs/ios) 使用 WKWebView，目标为 iOS 16 起，原生构建需要 macOS、Xcode 27 或更高版本和命令行工具。模拟器优先查布局，真机再查耳机断开、音量切换、来电、返回前台和低电量行为。
- [应用生命周期](https://capacitorjs.com/docs/apis/app) 对接前后台事件及 Android 返回键。首次返回先退出局部菜单，再进入暂停。用 [Preferences](https://capacitorjs.com/docs/apis/preferences) 保存少量序列化进度和设置，遵守其隐私清单要求。官方[存储指南](https://capacitorjs.com/docs/guides/storage)指出 WebView 本地存储可能被系统回收。测试覆盖同标识覆盖安装、旧版迁移、清除数据和重新安装。
- [Android 签名](https://developer.android.com/studio/publish/app-signing)要求安装或升级的 APK 带有签名。[Apple 构建上传](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/)与商店审核分开，[审核指南 4.2](https://developer.apple.com/app-store/review/guidelines/#minimum-functionality)关注超越简单网站封装的体验和持续娱乐价值。提交前验证原生返回、离线关卡、音频焦点及安装升级。调试包、已签名候选和商店通过分开记录，发布凭证由获授权的维护人管理。

### Windows

**先用系统 WebView2 验证可玩性，再决定是否加离线运行时。** [开发前提](https://v2.tauri.app/start/prerequisites/) 包括 Rust、Microsoft C++ Build Tools 与 WebView2。按[安装器文档](https://v2.tauri.app/distribute/windows-installer/)，缺少运行时的机器默认需要在线引导。离线安装器约增加 127 MB，固定运行时约增加 180 MB，这两项属于官方估计的额外开销。

只加载本地生产文件。使用 [Tauri 窗口能力](https://v2.tauri.app/reference/acl/capability/) 限定全屏、窗口设置与存档所需权限。对比 100%、125%、150% 缩放及双屏移动，检查鼠标命中、窗口最小尺寸、切回桌面暂停、重启保留进度和覆盖安装。若验证 Electron 备选，保持[渲染器沙箱和上下文隔离](https://www.electronjs.org/docs/latest/tutorial/security)，用同一地图对比安装体积、冷启动与内存。

## 可复现实验与放行标准

先固定关卡版本、种子、操作序列和期望终局。不同平台复用同一组逻辑断言，绘制和音频另验。以下各级只在相应证据齐备时才可登记通过。

| 阶段 | 最小操作 | 可判定结果 | 仍不能证明 |
| --- | --- | --- | --- |
| 本地无浏览器模拟 | 在不提供 DOM 和微信 API 的 JS 环境运行整关。在相同的模拟步数执行建造、清障、升级和特色机制操作 | 多次执行时每波资源、剩余生命、敌人数量与终局一致 | 设备绘制、音效、平台打包 |
| 小游戏实验包 | 单独打出主入口、配置和首关资源。对成品检查依赖、文件后缀、引用路径、体积。用最小宿主替身检查启动、触控、暂停和存取 | 包中没有必须依赖浏览器才能启动的入口，素材能逐个解析，重复触控只触发一次操作 | 微信 API 的具体实现、开发者工具兼容性、上传资格 |
| 微信官方工具 | 在[稳定版开发者工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html) 新建或导入小游戏。检查包分析、中文、点击、音效、倍速和一次重开，再切换基础库版本 | 能从冷启动进入实战，完整结算并读回进度。注入缺失分包时可回到可操作界面 | iOS、Android 真机表现 |
| 微信客户端 | 用 iOS 和 Android 扫码，各完成一胜一负及多次重开。负载最高波切换后台 15 秒，触发系统音频中断。结合[真机调试](https://developers.weixin.qq.com/minigame/dev/guide/runtime/debug/remote-debug.html)、[性能监控](https://developers.weixin.qq.com/minigame/dev/guide/performance/perf-action-device-monitor.html)或 [Perfstream](https://developers.weixin.qq.com/minigame/dev/guide/performance/Perfstream/perfstream.html) 观察 | 记录帧时间中位数、P95、峰值内存、回收后趋势、首屏可操作耗时。恢复无补帧漏怪、按钮无遮挡、音频无叠播。分别给出设备结论 | 正式审核与分发 |
| 手机及 Windows 候选 | 全新安装和覆盖安装各一次。离线启动、切换方向或窗口、进出全屏、删档恢复、连续对局及退出重启 | 记录安装包、运行时版本和签名状态。检查本地资源、设置、进度和旧版本兼容性 | 未覆盖系统和设备的表现 |

**失败与回退。** 实验不能启动时，先定位是平台入口、文件、绘制、输入还是存储，再缩小到单张精灵与单个按钮。修复单个适配层后沿用原有种子和操作记录重验。若暂时撤回某个壳，保留 Web 构建和原始存档，禁止用较旧客户端覆盖较新且无法识别的存档。

**资料边界。** 微信开放文档在通用网页检索入口不可读取，以上微信条目均通过官方站点直接请求核对正文。[开发者工具下载页](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)和[稳定版日志](https://developers.weixin.qq.com/miniprogram/dev/devtools/log.html)的版本列表动态加载，未从静态正文确认工具安装包的精确版本。工具版本、基础库版本和类型包版本需分别登记。

## 修改记录

| 日期 | 版本 | 修改内容 |
| --- | --- | --- |
| 2026/12/29 | v1.0 | 明确微信小游戏的包与运行边界、手机和桌面封装取舍及分级验证要求。 |
