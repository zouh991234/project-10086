---
scope: "《芽灯小队》独立 Web 试玩包、主屏幕入口、离线更新与回退"
keywords: ["Web", "Service Worker", "离线", "主屏幕", "缓存", "回退"]
module: "Web 试玩"
triggers: "制作网页试玩包、添加到手机主屏幕、核查断网启动或切换版本时"
last_updated: "2026-12-29"
---

# 《芽灯小队》离线试玩

> 版本: v1.1 | 状态: 试玩 | 维护人: Project 10086 制作组 | 最后更新: 2026/12/29

首次联网打开试玩网址，在营地右上角点齿轮。浏览器下载完关卡和插画后，面板会显示「已可离线游玩」。出门前可断网重开一次，进入战场确认。若显示「离线包未就绪」，请恢复网络并重开。普通网页构建、工坊和不支持离线包的容器不显示该状态。

## 放到主屏幕

- [iPhone 的 Safari](https://support.apple.com/zh-cn/guide/iphone/iph42ab2f3a7/ios) 中打开试玩页，选择“共享” → “添加到主屏幕”。如果出现“作为网页 App 打开”，请开启，再点“添加”。
- [Android 的 Chrome](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=zh-Hans) 中打开试玩页，在“更多”菜单中选择安装应用或添加到主屏幕，按浏览器提示确认。菜单名称随版本而异。
- 若在聊天应用内找不到安装入口，可用系统浏览器打开。游戏不主动弹出安装要求，也不申请通知权限。

添加后请从主屏幕图标联网打开一次，再试断网启动。浏览器、内嵌网页和独立窗口可能使用不同的本机存储。**请在计划长期使用的入口开始游戏。** 无痕模式、清除站点数据、系统回收空间或更换设备可能导致缓存或进度丢失。游戏没有云端备份。

## 构建与发布

按[发布手册](../operations/release.md)准备通过检查的 Web 构建。命令从仓库根执行，最后两个参数分别换成全新目录和实际版本短提交号。

```sh
npm run build
node tools/offline.mjs dist test-results/offline/candidate 0.4.0-abc1234
```

[打包脚本](../../tools/offline.mjs)只读源目录，输出完整独立站点，拒绝复用已有目录。若要加备案页脚，先复制 `dist/`，在副本内改好页面，再将该副本作为源目录。**生成后不再改动 HTML、脚本和图片。** 任何改动都应重新生成整包，否则浏览器会拒绝有差异的资源。Windows 与移动端仍使用普通 `dist/`，微信和工坊保留各自入口。

1. 在 HTTPS 站点选择专用子目录，公开网址以 `/` 结尾。整包保持相对目录结构，目录首页和 `index.html` 返回同一份静态 HTML。不要与其他页面混放，不在站点根目录启用。不要设置扩大控制范围的响应头。
2. 确认 `sw.js`、`offline.js` 和游戏脚本返回 JavaScript 类型，`manifest.webmanifest` 返回 `application/manifest+json`，图片和 CSS 返回对应类型。资源无需登录，缺失文件直接返回 404。避免替换响应正文或把资源重定向到其他地址。
3. 对首页、`sw.js`、`offline.js`、清单与同名覆盖的资源设置 `Cache-Control: no-cache`。原子切换目录，保留上一整包和旧页仍需的资源。浏览器可用空间应能同时容纳新旧两份资源。
4. 用新浏览器环境联网访问，在开发者工具的“应用”中检查工作线程范围等于试玩子目录，缓存条数等于构建输出。关闭所有试玩页面，断网重开，核对图标、选关、建塔、开波、保存回营和再次续玩。

## 更新、隔离与回退

[注册脚本](../../tools/offline/register.js)只在试玩目录首页和 `index.html` 注册[同目录的 Service Worker](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/register)。[应用清单](../../tools/offline/manifest.webmanifest)的启动地址和范围均为 `./`，省略 `id`，使[浏览器以实际启动地址识别应用](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/id)。保持上线后的试玩路径稳定。

[缓存逻辑](../../tools/offline/sw.js)按完整作用域和内容版本分开存放，安装时逐项[校验资源内容](https://developer.mozilla.org/en-US/docs/Web/API/RequestInit#integrity)，全部成功才可使用。只匹配清单内的完整 GET 地址，另将目录首页导航映射到缓存的 `index.html`。参数不同的地址、其他页面、第三方请求和区间请求交给浏览器处理。域名根站和相邻目录的缓存不参与清理。本机进度沿用游戏的存档键，同一浏览器存储分区内的同源路径可能共享进度。

联网重开或刷新可触发浏览器检查更新。下载失败会保留旧版。下载完成后，[新版会等待旧版窗口全部关闭](https://web.dev/articles/service-worker-lifecycle#waiting)。先保存回营，关闭所有试玩标签和主屏幕窗口，再重新进入。仅刷新一个标签时仍可能看到旧版。

设置页监听[安装状态](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorker/statechange_event)和[待激活版本](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerRegistration/waiting)。显示「新版已就绪」后先保存回营，关闭所有试玩页，再重新打开。安装状态不能保证系统日后不会清除缓存。

回退前按[存档说明](../development/saves.md)核对旧版能否正确读写新版进度。已安装工作线程的站点不能直接换回缺少 `sw.js` 的网页目录。将上一个确认可用的静态包连同所需页脚用现行 `tools/offline.mjs` 重新封装，指定独立回退版本号，在原路径切换整包，再执行联网更新、关闭、重开。不要清空站点数据或强制接管正在运行的游戏。

使用 `python -B tests/browser/rollback.py <旧版静态目录> dist` 验证真实跨版本切换。两个参数都是未注入离线脚本的独立 Web 构建。0.3.0 的旧包从提交 `3661393` 单独构建。脚本验证原版首关三星、升级后第二关保存、回退后重玩与调整音效、再次升级后离线重启续玩。旧版看不到新版战斗记录，必须保留其原文，不能删除。

## 图标和回归

主屏幕图标沿用[Windows 图标](windows.md)的自有[栗栗原画](../../art-source/actors.png)。从左上角坐标 (36, 836) 裁取 381 × 385 像素，置于松叶色 `#247B58` 方形底板中心。普通图标底板边长 448，使用 Lanczos 缩放成 192 和 512 像素，另导出 180 像素的 Apple 图标。可裁切图标使用 600 像素底板，导出 512 像素，主体留在[中央安全圆](https://web.dev/articles/maskable-icon)内。[四张 PNG](../../tools/offline/icons/)随构建工具保存，打包不需要额外编码器。

安装[固定版本 Playwright](../../tests/browser/requirements.txt)与配套 Chromium 后，执行 `python -B tests/browser/offline.py`。[回归脚本](../../tests/browser/offline.py)在本机临时端口提供两个测试版本，使用独立浏览器资料和测试存档。覆盖安装条件、断网重启、插画解码、开波保存、更新失败、双页面升级、回退与邻站隔离。两版共用同一套战斗规则。手机真实安装、正式 HTTPS 配置、各厂商存储回收策略和跨存档版本兼容性须单独核验。

## 修改记录

| 日期 | 版本 | 修改内容 |
| --- | --- | --- |
| 2026/12/29 | v1.1 | 增加营地状态和跨版本回退步骤。 |
| 2026/12/29 | v1.0 | 记录独立 Web 试玩包构建、离线启动、主屏幕入口、更新与回退。 |
