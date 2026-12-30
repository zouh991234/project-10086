---
scope: "《保卫郭郭》Android 和 iOS 实验工程生成、网页同步、原生验证与回退"
keywords: ["Capacitor", "Android", "iOS", "WebView", "CocoaPods", "移动端"]
module: "平台适配"
triggers: "生成手机工程、重新同步网页、核查移动端测试范围或回退时"
last_updated: "2026-12-30"
---

# 《保卫郭郭》移动端实验工程

> 版本: v1.12 | 状态: 实验 | 维护人: Project 10086 制作组 | 最后更新: 2026/12/30

**0.9.0 完成双端静态资源核对，尚无可安装的 APK 或 IPA。** Android、iOS 工程各核对了 57 个普通 Web 文件。两端都使用普通 `dist/`，不使用独立的[离线试玩包](offline.md)。改名后的设备显示、离线启动、交互、账号接入、性能和存档仍需实测。

## 生成和复查

在仓库根使用 Node.js 24、npm 11。先按[发布手册](../operations/release.md)准备 Web 依赖。每条命令成功后再继续。PowerShell 禁用脚本入口时用 `npm.cmd`。

```sh
npm run build
npm --prefix mobile ci --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org
npm --prefix mobile run sync
npm --prefix mobile run verify
```

- [独立锁文件](../../mobile/package-lock.json)固定 [Capacitor 9.2.1](https://github.com/ionic-team/capacitor/releases/tag/9.2.1) 的 CLI、Core 和两端运行库。依赖未变时可跳过第二条。更新游戏后要重新构建 Web 并同步。
- [同步脚本](../../mobile/sync.mjs)逐端检查工程目录。目录不存在时通过 [cap add](https://capacitorjs.com/docs/cli/commands/add) 生成工程并复制资源，已有目录则运行 [cap sync](https://capacitorjs.com/docs/cli/commands/sync)。脚本只为 CLI 子进程关闭遥测。两端应用名和内部标识来自[配置](../../mobile/capacitor.config.json)，分别为「保卫郭郭」和 `app.project10086.sprout`，显示版本取自 [mobile/package.json](../../mobile/package.json)。
- 同步结束自动校验。单独运行 `verify` 只读，检查应用名、内部标识、版本、本地依赖引用、资源文件清单和每个文件的内容。看到 Android、iOS 各一行「与 dist 逐字节一致」才算两端资源校验通过。CLI 生成的 `cordova.js` 和 `cordova_plugins.js` 应为空，单独校验。

已有工程单独执行 `cap sync` 可能保留创建时的名称。项目的 `npm --prefix mobile run sync` 在两端生成或同步完成后，按 `appName` 更新下表中的三处原生显示名。文件路径均相对于各自的工程目录。

| 平台 | 本机生成目录 | 游戏文件目录 | 原生显示名 |
| --- | --- | --- | --- |
| Android | `mobile/.local/android/` | `app/src/main/assets/public/` | `app/src/main/res/values/strings.xml` 中的 `app_name`、`title_activity_main` |
| iOS | `mobile/.local/ios/` | `App/App/public/` | `App/App/Info.plist` 中的 `CFBundleDisplayName` |

脚本忽略注释，要求三个字段在各自模板中各出现一次且值为字符串。字段缺失、重复或格式不符时会报错。单独运行 `verify` 遇到旧名也会报错，不会改写。分别核对新建工程和已有工程的显示名。沿用旧工程时保留应用标识和签名配置，签名及覆盖安装仍需单独验证。

原生工程和 `mobile/node_modules/` 都由本机生成。同步会替换工程里的网页和版本号，游戏改动应回到源文件。不要在生成目录放私钥、个人存档或需要长期保留的原生代码。

## 0.9.0 资源验收

从 `c6a8105` 的干净副本构建。将普通 Web 复制到隔离的两份宿主模板。每端 57 件、10,812,255 字节逐字节相同，另有宿主自带的两个零字节文件 `cordova.js` 和 `cordova_plugins.js`。两端共 83 个非网页文件保持不变，应用标识和显示名按模板核对。未在设备上运行。

Android 项目要求 JDK 21 和 SDK 37，本次构建环境未备齐 SDK、Gradle 依赖和对应编译工具链。iOS 仍需 macOS 与 Xcode。没有生成、签名、上传或安装 APK、IPA。网页的触屏模拟与宿主文件相同均不能替代这些步骤。

## 0.7.2 资源验收

在 `0f6553e` 依次运行同步和独立验证，Android、iOS 各 53 件文件，与普通 Web 逐字节相同。未生成 APK 或 IPA，窄屏字号、转屏与系统安全区仍须真机复核。

## 0.7.1 资源验收

以 `a52743f` 构建并同步，单独执行 `npm --prefix mobile run verify`。Android 与 iOS 工程的文件数量、相对路径和每个文件内容均与普通 Web 相同。尚未验收安装包。真机追加弱网补图、转屏中止拖动、切后台时取消等待、低动态示范和旧局换人五项。

## 0.7.0 资源验收

使用 `94aa0e6` 普通 Web 资源，运行 `npm --prefix mobile run sync` 和 `npm --prefix mobile run verify`。两套工程内的资源数量、路径、字节和根构建一致。网页版的合波、拖动、切换应用和重试需要在各端原生 WebView 上重新验收。单独检查系统返回键、手势导航和后台挂起。

## 0.6.2 资源验收

`3eee9c4` 的普通 Web 包已执行 `npm --prefix mobile run sync` 与独立的 `npm --prefix mobile run verify`。两端的文件路径、大小与正文一致。浏览器的模拟触控已覆盖拖动、回拉、切屏与多指取消。首次安装和覆盖安装仍需在各自的原生壳验证屏幕边缘手势、来电中断、后台恢复和单次扣费，步骤见[验收矩阵](../testing/acceptance.md)。

## 0.6.1 资源验收

`cb8abde` 使用普通 Web 包。`sync` 后自动验证，再单独执行 `verify`，每端的 53 个相对路径与文件内容一致。原生编译、安装、真机和账号入口仍未覆盖。上版每端 10,647,983 字节，本版减少 299,730 字节。

## 0.6.0 资源验收

使用 `06006b5` 的普通 Web 产物，运行上面的 `sync` 与独立 `verify`。两次结果均为每端 53 个文件，与 `dist` 的路径和字节全等。未接入线上账号入口。当前 Windows 环境没有 CocoaPods 和 Xcode，iOS 原生依赖安装与构建未执行。Android 也没有完成原生构建、签名与设备安装。浏览器模拟触控的[验收记录](../testing/0.6.0.md)不能代替真机验收。

## 0.5.3 资源验收

提交 `fd53445` 构建的普通网页，分别执行 `npm --prefix mobile run sync` 和 `npm --prefix mobile run verify`，两端文件名、数量和内容均吻合。动作图分批加载、奖章追踪与小屏样式来自相同的 Web 资源。没有执行原生签名、安装、原生音频焦点与真机性能验收。

### 0.5.2 资源对照

提交 `22ff70e` 的 `sync` 和独立 `verify` 均通过，41 个文件合计 9,861,687 字节，包含换关续玩保护。iOS 同步跳过了不可用的 CocoaPods 和 Xcode 步骤。手机版仍使用独立游客档。

### 0.5.1 资源对照

`aa8102d` 对应 41 个文件、9,861,487 字节。重建普通网页，再执行同步和单独验证。两个工程都与正式候选网页逐字节一致。原生编译和实机条件仍按下表列为待验证。

### 0.5.0 资源对照

使用 Capacitor 9.2.1，`sync` 和独立执行的 `verify` 均通过。下表只统计随包复制的 Web 游戏资源，原生模板、运行库和安装包体积另计。

| 平台 | 与普通 Web 构建逐字节核对 | 文件数 | 字节数 | 待验证条件 |
| --- | --- | ---: | ---: | --- |
| Android | 通过 | 41 | 9,860,853 | 缺 Android SDK，未验证 Gradle 编译、签名、安装、模拟器和真机 |
| iOS | 通过 | 41 | 9,860,853 | 缺 Xcode 和 CocoaPods，未验证 Pods 安装、编译、签名、安装、模拟器和真机 |

### 0.4.0 资源历史对照

2026/12/29 在 Windows、Node.js 24.9.0、npm 11.6.0 和 Capacitor 9.2.1 环境核对[0.4.0 候选构建](../testing/0.4.0.md)。字节数只统计复制到每个工程的 Web 游戏文件，不包含原生模板、系统运行库或安装包。

| 平台 | 与普通 Web 构建逐字节核对 | 文件数 | 字节数 | 原生验收 |
| --- | --- | ---: | ---: | --- |
| Android | 通过 | 38 | 8,204,987 | 未验证 Gradle 编译、安装、模拟器和真机 |
| iOS | 通过 | 38 | 8,204,987 | 未验证 Pods 安装、Xcode 编译、安装、模拟器和真机 |

### 原生工具链与历史对照

- Android 模板的 Gradle 配置使用 Java 21、编译 SDK 37，最低 API 26。模板声明网络权限，游戏资源取自包内，断网冷启动仍须在实际宿主验证。
- iOS 采用 CocoaPods 模板，Podfile 通过相对路径引用本地 `@capacitor/ios`。验收机没有 CocoaPods 和 Xcode，不能据同步成功判断原生依赖安装或编译成功。
- 0.2.0 首次生成工程时，Swift Package Manager 创建目录符号链接返回 `EPERM`，改用 CocoaPods 模板。该轮曾在 Android 副本加入多余文件、在 iOS 副本首页末尾添加一个字节，校验均报错，恢复后通过。这两项故障注入没有计入 0.4.0 实测。

## 原生验收和回退

1. 在已获授权的[原生开发环境](https://capacitorjs.com/docs/getting-started/environment-setup)重新生成工程。[Android](https://capacitorjs.com/docs/android) 用 Android Studio 打开生成目录，核对 SDK 和 Gradle JDK，再选模拟器运行。[iOS](https://capacitorjs.com/docs/ios) 在 macOS 使用 Xcode 27 及以上、CocoaPods 和 iOS 16 及以上模拟器。确认同步日志中的 `pod install` 成功后再打开 `mobile/.local/ios/App/App.xcworkspace`。工作区目录存在不足以证明依赖已安装。
2. 两端模拟器和真机分别记录系统、设备和 WebView 版本。断网冷启动，检查画面、声音和文字。横竖切换后在屏幕边缘建塔、升级和暂停。密集波次切后台 15 秒，恢复后确认没有补算漏怪。另测音频中断、Android 返回键、一胜一负、重开、重启和覆盖安装后的读档。
3. 目前沿用 Web 的输入、生命周期和本地存储，尚未接入原生返回键或独立的持久化插件。按[验收矩阵](../testing/acceptance.md)逐端记录结果，图标、权限、签名和上架资格须在发行前另行核查。
4. 资源差异先检查根目录 Web 构建，再重新同步。原生模板不完整时，先关闭 IDE，确认没有需保留的改动，将对应生成目录移至独立备份处，再执行 `sync` 和 `verify`。撤回实验时停用对应工程即可，保留 Web 构建、原始存档和锁文件。已有设备数据按[回退手册](../operations/release.md)确认兼容后再处理。

## 修改记录

| 日期 | 版本 | 修改内容 |
| --- | --- | --- |
| 2026/12/30 | v1.12 | 记录 0.9.0 两端同步的逐件结果、额外空文件与原生工具链缺口。 |
| 2026/12/30 | v1.11 | 说明 0.8.0 新建和已有工程的原生显示名同步、只读复查与安装验证范围。 |
| 2026/12/30 | v1.10 | 核对 0.7.2 双端资源和版本标识。 |
| 2026/12/30 | v1.9 | 同步 0.7.1 两端资源，记录需在原生 WebView 复验的操作。 |
| 2026/12/30 | v1.8 | 同步 0.7.0 客户端并核对两端资源，保留真机和渠道缺口。 |
| 2026/12/30 | v1.7 | 更新 0.6.2 的两端资源同步与待实机核对项目。 |
| 2026/12/30 | v1.6 | 补记 0.6.1 的资源同步与独立校验。 |
| 2026/12/30 | v1.5 | 核对 0.6.0 两端工程与网页资源，保留原生验证边界。 |
| 2026/12/29 | v1.4 | 同步 0.5.3 普通网页，区分工程内容和真机支持。 |
| 2026/12/29 | 0.5.2 | 换关修正后重新同步，并逐文件验证。 |
| 2026/12/29 | 0.5.1 | 复查 Android 与 iOS 工程的 41 个文件并保留先前验收。 |
| 2026/12/29 | 0.5.0 | 更新两端资源同步与校验结果，保留 0.4.0 资源对照、0.2.0 工程记录及设备验收、回退步骤。 |
