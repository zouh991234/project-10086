---
scope: "芽灯小队 Android 和 iOS 实验工程生成、网页同步、原生验证与回退"
keywords: ["Capacitor", "Android", "iOS", "WebView", "CocoaPods", "移动端"]
module: "平台适配"
triggers: "生成手机工程、重新同步网页、核查移动端测试范围或回退时"
last_updated: "2026-12-29"
---

# 《芽灯小队》移动端实验工程

> 版本: v1.0 | 状态: 当前实现 | 维护人: Project 10086 制作组 | 最后更新: 2026/12/29

**当前可生成 Android 和 iOS 工程，尚无可安装的 APK 或 IPA。** 两端都从仓库根的 `dist/` 复制同一份 Web 游戏，未配置开发服务器。手机上的离线启动、交互、性能和存档仍需实测。

## 生成和复查

在仓库根使用 Node.js 24、npm 11。先按[发布手册](../operations/release.md)准备 Web 依赖。每条命令成功后再继续。PowerShell 禁用脚本入口时用 `npm.cmd`。

```sh
npm run build
npm --prefix mobile ci --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org
npm --prefix mobile run sync
npm --prefix mobile run verify
```

- [独立锁文件](../../mobile/package-lock.json)固定 [Capacitor 9.2.1](https://github.com/ionic-team/capacitor/releases/tag/9.2.1) 的 CLI、Core 和两端运行库。依赖未变时可跳过第二条。更新游戏后要重新构建 Web 并同步。
- [同步脚本](../../mobile/sync.mjs)首次运行通过 [cap add](https://capacitorjs.com/docs/cli/commands/add) 生成工程并复制资源，已有工程运行 [cap sync](https://capacitorjs.com/docs/cli/commands/sync)。脚本只为 CLI 子进程关闭遥测。两端应用名和内部标识来自[配置](../../mobile/capacitor.config.json)，分别为「芽灯小队」和 `app.project10086.sprout`，显示版本取自 [mobile/package.json](../../mobile/package.json)。
- 同步结束自动校验。单独运行 `verify` 只读，检查应用名、内部标识、版本、本地依赖引用、资源文件清单和每个文件的内容。看到 Android、iOS 各一行「与 dist 逐字节一致」才算两端通过。CLI 生成的 `cordova.js` 和 `cordova_plugins.js` 应为空，单独校验。

| 平台 | 本机生成目录 | 游戏文件相对该目录的位置 |
| --- | --- | --- |
| Android | `mobile/.local/android/` | `app/src/main/assets/public/` |
| iOS | `mobile/.local/ios/` | `App/App/public/` |

原生工程和 `mobile/node_modules/` 都由本机生成。同步会替换工程里的网页和版本号，游戏改动应回到源文件。不要在生成目录放私钥、个人存档或需要长期保留的原生代码。

## 本次验证

2026-12-29 在 Windows、Node.js 24.9.0、npm 11.6.0 下，使用独立缓存按锁文件离线重装，分别完成首次生成、已有工程同步和单独校验。Web 构建从首轮 11 个文件更新为 12 个文件后，两端均重新同步并逐字节核对通过，共 2,674,475 字节。该数值只计游戏资源，后续以实际构建输出为准。临时在 Android 副本加入多余文件、在 iOS 副本的首页末尾添加一个字节，校验分别报错。恢复后再次同步和校验通过。

- Android 生成的 Gradle 配置使用 Java 21、编译 SDK 37，最低 API 26。当前命令行 Java 为 8，未发现 Android Studio 或 Android SDK。没有执行 Gradle 编译。模板声明了网络权限，当前游戏资源取自包内，仍须验证断网冷启动。
- iOS 默认 Swift Package Manager 在本机创建目录符号链接时返回 `EPERM`。采用 CLI 支持的 CocoaPods 模板，Podfile 通过相对路径引用本地 `@capacitor/ios`。本机没有 CocoaPods 和 Xcode，CLI 明确跳过 `pod install` 和 `xcodebuild clean`。只核对了 Xcode 工程、Podfile 和资源，未验证原生依赖安装或编译。

## 原生验收和回退

1. 在已获授权的[原生开发环境](https://capacitorjs.com/docs/getting-started/environment-setup)重新生成工程。[Android](https://capacitorjs.com/docs/android) 用 Android Studio 打开生成目录，核对 SDK 和 Gradle JDK，再选模拟器运行。[iOS](https://capacitorjs.com/docs/ios) 在 macOS 使用 Xcode 27 及以上、CocoaPods 和 iOS 16 及以上模拟器。确认同步日志中的 `pod install` 成功后再打开 `mobile/.local/ios/App/App.xcworkspace`。工作区目录存在不足以证明依赖已安装。
2. 两端模拟器和真机分别记录系统、设备和 WebView 版本。断网冷启动，检查画面、声音和文字。横竖切换后在屏幕边缘建塔、升级和暂停。密集波次切后台 15 秒，恢复后确认没有补算漏怪。另测音频中断、Android 返回键、一胜一负、重开、重启和覆盖安装后的读档。
3. 目前沿用 Web 的输入、生命周期和本地存储，尚未接入原生返回键或独立的持久化插件。按[验收矩阵](../testing/acceptance.md)逐端记录结果，图标、权限、签名和上架资格须在发行前另行核查。
4. 资源差异先检查根目录 Web 构建，再重新同步。原生模板不完整时，先关闭 IDE，确认没有需保留的改动，将对应生成目录移至独立备份处，再执行 `sync` 和 `verify`。撤回实验时停用对应工程即可，保留 Web 构建、原始存档和锁文件。已有设备数据按[回退手册](../operations/release.md)确认兼容后再处理。

## 修改记录

| 日期 | 版本 | 修改内容 |
| --- | --- | --- |
| 2026/12/29 | 0.2.0 | 新增两端工程生成、资源校验、工具链缺口、设备验收及回退步骤。 |
