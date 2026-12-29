---
scope: "Windows 试玩包的本地游戏、可选账号接口、会话边界和回归"
keywords: ["Windows", "Tauri", "WinHTTP", "游戏账号", "云存档", "Cookie"]
module: "桌面账号"
triggers: "制作 Windows 账号包、排查登录或同步、调整接口或回退到单机包时"
last_updated: "2026-12-29"
---

# Windows 游戏账号与本地运行

> 版本: v1.3 | 状态: 试玩 | 维护人: Project 10086 制作组 | 最后更新: 2026/12/29

**0.5.0 和 0.5.1 均通过真实 HTTPS 服务完成 Web 与 Windows 账号包联调。** 游戏、插画和战斗模拟随 [Windows 程序](windows.md)留在本机，游客可以断网玩。同一账号成功同步后可跨端读取最高星、奖章和佩戴状态。续玩断点、声音设置和教学标记[只存本机](../development/saves.md)。

## 选择构建方式

| 目标 | 打包进程中的 `YADENG_ACCOUNT_URL` | 结果 |
| --- | --- | --- |
| 单机包 | 不设置这个变量 | 不注册账号命令，不注入 `window.yadengAccount`，不启动账号线程 |
| 账号包 | 由打包者在受控环境注入经批准的 HTTPS 接口根地址 | 本地游戏可调用十个账号动作。玩家运行时不能更改服务器 |

[构建检查](../../src-tauri/build.rs)和[地址解析](../../src-tauri/src/account/endpoint.rs)要求 ASCII 域名、独立子目录和末尾的 `/api/v1/`。只使用默认 HTTPS 端口 443。不能附加用户名、口令、端口、查询串或片段。地址只在打包时设置，实际入口、个人路径和生产配置均不提交 Git。**地址会嵌入 EXE，不能用它传递秘密。** 改地址须重新构建。若关闭账号功能，移除进程变量并重建单机包，保留原应用标识和本地来源。

先按[桌面构建步骤](windows.md)准备 `dist/`、Rust GNU 工具链和离线依赖缓存。在独立 PowerShell 进程中运行以下两组单测。示例保留域名仅检查打包开关，不会发送请求。

```powershell
$env:YADENG_ACCOUNT_URL = $null
cargo.exe +stable-x86_64-pc-windows-gnu test --manifest-path src-tauri/Cargo.toml --release --offline --locked -j 3
if ($LASTEXITCODE -ne 0) { throw '单机包测试失败' }
try {
    $env:YADENG_ACCOUNT_URL = 'https://play.example.invalid/forest/api/v1/'
    cargo.exe +stable-x86_64-pc-windows-gnu test --manifest-path src-tauri/Cargo.toml --release --offline --locked -j 3
    if ($LASTEXITCODE -ne 0) { throw '账号包测试失败' }
} finally {
    $env:YADENG_ACCOUNT_URL = $null
}
```

实际账号包在另一个已注入批准地址的独立打包进程中构建，切勿使用上面的示例域名。以下命令须在仓库根执行。

```powershell
if (-not $env:YADENG_ACCOUNT_URL) { throw '缺少账号服务地址，请检查打包环境' }
cargo.exe +stable-x86_64-pc-windows-gnu build --manifest-path src-tauri/Cargo.toml --release --offline --locked -j 3
if ($LASTEXITCODE -ne 0) { throw '账号包构建失败' }
```

## 接口与会话

[主窗口](../../src-tauri/src/main.rs)只加载内置游戏入口。[Tauri 权限](../../src-tauri/capabilities/account.json)只对本地主窗口授予 `allow-account-request`，生成权限由构建脚本维护。网页的 `connect-src` 仅允许本机 Tauri IPC 地址。不得为游戏打开任意 HTTP、远程导航、文件或命令行能力。参见 [Tauri 权限机制](https://v2.tauri.app/security/capabilities/)。

网页使用[冻结的账号接口](../../src-tauri/src/account/bridge.js)调用 `window.yadengAccount.request(action, body, playerId)`，异步返回 `{status, data}`。GET 使用空请求体。参数无效、连接失败、超出大小限制或响应格式不符时会拒绝请求，界面应保留本机状态。HTTP 业务错误保留状态码与错误字段，遇到 409 须重新读取版本再处理冲突。

| 动作 | 接口根地址之后的路径 | 需要本次登录的玩家编号 |
| --- | --- | --- |
| `register`、`login` | POST 同名路径 | 否 |
| `session` | GET `session` | 否 |
| `logout`、`password`、`delete` | POST 同名路径 | 是 |
| `readSave`、`writeSave` | GET、PUT `save` | 是 |
| `getPrivacy`、`sendPrivacy` | GET、POST `privacy` | 是 |

隐私请求只发送 `kind` 字段。查阅、更正、删除、其他和撤回分别用 `access`、`correct`、`remove`、`other`、`cancel` 表示。提交删除请求和立即注销账号是两项独立操作。查询或提交后返回 `request`，值为空时没有当前请求。有记录时仅保留编号、类别、创建时间、状态和可选答复。状态分为待处理（`open`）和已答复（`answered`）。

[原生适配器](../../src-tauri/src/account/mod.rs)决定路径和请求方法。请求的 `Origin` 为批准地址的 HTTPS 源。需要玩家编号时由宿主填入 `X-Player-Id`，服务端仍须用当前会话核对身份。请求 JSON 上限 256 KiB，响应体上限 272 KiB。账号请求在独立线程串行执行，最多排队四项。

[WinHTTP 传输](../../src-tauri/src/account/winhttp.rs)使用系统证书校验、直连和有限超时，不跟随重定向，也不使用系统账号自动认证。服务端应下发 `Secure`、`HttpOnly`、`SameSite=Strict` 的 Cookie，其 `Path` 须覆盖外部接口路径。会话仅由 [WinHTTP 的进程内会话缓存](https://learn.microsoft.com/en-us/windows/win32/winhttp/cookie-handling-in-winhttp)管理，网页只接收约定的业务字段。不要将会话凭据写入本地存档、页面日志或截图。退出登录和注销仅在服务端明确成功后清除本机会话。若旧页面的玩家编号与登录账号不一致，服务端拒绝退出，宿主保留当前会话。网络中断时不可将退出或注销误报为成功。退出程序后再次联机需要重新登录。

启动时即使读到上次登录的玩家编号，[原生线程](../../src-tauri/src/account/mod.rs)也会先检查当前进程的会话句柄。若句柄为空，查询 `session` 直接返回未登录，不等待网络超时。进入营地后可重新登录，继续使用该账号留在本机的档案。

## 0.5.0 与 0.5.1 跨端验收

单机与账号两种构建配置的 [Rust 单测](../../src-tauri/src/account/tests.rs)各通过 8 项，覆盖十项动作、隐私记录字段筛选和旧页面退出被拒绝时的会话保护。另已核对单窗口权限和模拟环境中的 JS 入参、返回值、接口冻结与嵌套页隔离。

下表记录 Windows 11、WebView2 154 的真实窗口与 Web 试玩页使用同一 HTTPS 服务的结果。两轮均使用独立的临时账号，验收后已注销。0.5.1 使用 [Windows 便携包](windows.md)和实际网页入口，首关从空档执行 6,133 步、13 条指令，获得「一萤守草甸」。

| 操作 | 另一端实际结果 |
| --- | --- |
| Web 注册，首关三星通关，佩戴服务器复算通过的炫彩奖章 | EXE 登录同一账号后显示首关进度、佩戴的奖章和验证状态 |
| Windows 卸下奖章 | Web 同步后名片不再佩戴该奖章 |
| Web 发起隐私请求 | Windows 读取并成功撤回该请求 |
| Web 注销临时账号 | EXE 在下次同步时回到游客档 |

## 复验步骤

在隔离资料目录和已授权的测试环境验收。下列命令会启动真实窗口，先预留前台窗口使用时段。每轮使用新的证据目录。

```powershell
python -B -X utf8 tests/browser/windows.py --evidence test-results/windows-account-smoke
python -B -X utf8 tests/browser/windows.py --performance --evidence test-results/windows-account-perf
```

这两条命令检查主窗口、全屏、战斗、暂停和本地续玩，不覆盖真实账号生命周期。另用合成账号检查以下场景。

1. 单机包断网启动并通关。账号包在服务不可达时仍能以游客身份进入战场。
2. 注册后通关并完成同步，再从另一设备登录同一账号，核对最高星、已验证奖章和佩戴状态。另开一局保存回营，断点应只留在原设备。两台设备尝试更新同一版本时，旧版本不能静默覆盖新进度。
3. 退出后换账号，分别核对星级、成就、佩戴和存档归属。改口令后复核旧设备会话失效。正常退出 EXE 再启动，能继续本机游戏，云同步需重新登录。
4. 使用临时账号提交、查阅和撤回隐私请求。切换账号后检查历史页面不能读取新账号的请求或使新账号退出。仅用合成数据核对已答复状态与答复内容。
5. 使用该次测试创建的临时账号验证注销、重新登录失败和数据清理。保留版本、结果与脱敏错误类别，不收集真实凭据、响应头或玩家档案。

跨端记录仅覆盖表中场景。弱网、并发冲突、改口令后跨设备失效与其他硬件环境仍须按目标版本分别验收。

## 修改记录

| 日期 | 版本 | 修改内容 |
| --- | --- | --- |
| 2026/12/29 | v1.3 | 用 0.5.1 实际网页与交付的 Windows 账号包复验同步、隐私和注销。 |
| 2026/12/29 | v1.2 | 记录两种构建、进程内会话、隐私请求与退出核对，补充 0.5.0 Web 和 Windows 跨端验收。 |
