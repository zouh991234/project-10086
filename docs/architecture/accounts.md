---
scope: "《芽灯小队》自愿注册、账号会话、跨设备存档、炫彩复算、隐私请求及上线条件"
keywords: ["账号", "会话", "注销", "SQLite", "X-Player-Id", "revision", "validateSave", "隐私请求"]
module: "账号与进度"
triggers: "接入账号服务、处理跨页换号和存档冲突、升级账号库或准备开放注册时"
last_updated: "2026-12-29"
---

# 《芽灯小队》账号与存档服务

> 版本 v1.1 | 状态 本机服务已验证，部署记录另列 | 维护人 芽灯小队项目组 | 最后更新 2026/12/29

## 玩家能做什么

- 游客直接进入游戏。未主动注册或登录就不创建服务端账号，离线游玩依照[本机存档规则](../development/saves.md)运行。
- 玩家自愿选择游戏账号名和口令，可在另一台设备登录、读取自己最后一次成功同步的进度。注册和登录本身都不上传进度。宿主先向玩家说明本地档与账号档的区别，确认要同步的内容。
- 玩家可在游戏内向芽灯小队项目组提交[隐私请求](../development/privacy.md)、查看答复或撤回。申请了解删除方式与实际注销分开操作。
- 玩家可退出当前设备，或验证现有口令后改密、注销。改密后其他设备需重新登录。注销删除服务端账号、会话、存档、隐私请求和答复，同名重新注册会获得全新的身份。
- 不要求手机、邮箱、实名、社交账号或第三方登录。提醒玩家使用不含个人信息的游戏名、保管好口令。当前没有通过联系方式或人工代改口令找回账号的流程。

## 部署边界与取舍

[账号模块](../../server/accounts/index.mjs)和[游戏校验器](../../tools/validate-save.ts)由[部署入口](../../server/entry.mjs)一同装载。宿主负责账号界面、本机进度、同步时机、[战斗模拟](overview.md)和绘制。服务只在收到未验证的炫彩证明时复算对应战斗，无需持续推进对局。服务离线、限流或校验失败时，宿主应保留未同步进度并允许游客继续玩。

| 选择 | 收益 | 使用边界 |
| --- | --- | --- |
| 同源 Cookie 和服务端会话 | 改密、退出和注销能立即撤销对应会话 | 浏览器与游戏同源，反向代理要保留 Cookie 和来源信息 |
| 单实例持有一个 SQLite 连接 | 不需要独立数据库服务，账号和关联数据可一起提交或回滚 | 文件放在本机持久磁盘。短事务串行写入，口令计算和存档规范化在写锁外执行 |
| 每个账号保留一个带版本的存档 | 可检测两个设备交错保存，接口独立于关卡与成就格式 | 不提供旧版本历史。冲突合并、存档迁移与成就判定由宿主和游戏校验器明确处理 |
| 每个账号只保留一条当前隐私请求 | 重复提交未处理的请求不会挤占多个位置 | 玩家可撤回，已回复后发起新请求会替换旧记录。运维只在授权主机上人工处理 |

## 启动和持有连接

使用 Node.js 24.9 或更新的 24.x 版本。**整机联调和部署使用[单文件构建与启动手册](../development/account-server.md)**，确保包含游戏进度校验。下列两条命令只用于基础账号模块调试，可任选一种。

```sh
node server/accounts/index.mjs
node server/accounts/index.mjs :memory: http://127.0.0.1:5173 8787
```

直接启动基础模块的参数依次为账号库文件、游戏来源、回环端口。默认值为 `:memory:`、`http://127.0.0.1:8787` 和 `8787`。内存库随实例关闭而清空。要保留进度，传入受保护的专用 SQLite 文件，父目录须已存在且位于仓库、静态站点和发布包以外。基础模块只做通用存档检查。正式接入由单文件入口注入游戏校验器。

```js
import { createAccountServer } from './server/accounts/index.mjs'

// 服务进程启动时只创建一次。database、origin 和 validateSave 由启动模块提供。
const server = createAccountServer({ database, origin, validateSave })
server.listen(8787, '127.0.0.1')

// 进程准备退出时停止接收请求，等已有请求结束，释放同一条数据库连接。
const shutdown = () => server.close()
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
```

- 返回值是 `http.Server` 实例。省略监听地址时绑定 `127.0.0.1`，也可显式传入 `::1`。`listen(0)` 可分配临时回环端口。只接受回环 TCP 监听。关闭后重新创建实例。
- 游戏与账号接口共用对外 HTTPS 来源。假定浏览器请求 `/play/api/v1/session`，同机反向代理去掉 `/play/api`，Node 收到 `/v1/session`。`origin` 填游戏对外的协议、主机和端口，不能带业务路径。只有本机回环调试允许明文 HTTP。
- 代理复用到 Node 的 HTTP/1.1 连接，原样转发 `Origin`、`Sec-Fetch-Site`、`Cookie`、`X-Player-Id` 和返回的 `Set-Cookie`，不要缓存或记录账号请求内容。Node 不用转发头判断公网协议和客户端地址。应用最多保持 64 条连接，请求头和完整请求的接收时限分别为 5 秒和 15 秒。
- 浏览器通过 `credentials: 'same-origin'` 随请求携带会话。连接断开不会退出账号，保持连接也不会延长会话。接口路径须排除在离线缓存与静态页面回退之外。[Windows 账号适配](../platforms/windows-account.md)由受限的原生接口持有进程内会话。

本机联调时可用同一个 `http.Agent` 持有连接。先启动默认内存库，再在仓库根按 ES 模块运行以下片段。两次匿名查询均应返回 200，第二次应复用连接。示例只输出状态和复用标记，运行后关闭客户端连接。

```js
import { Agent, get } from 'node:http'

const agent = new Agent({ keepAlive: true, maxSockets: 1 })
try {
  for (let i = 0; i < 2; i++) {
    const result = await new Promise((resolve, reject) => {
      const req = get('http://127.0.0.1:8787/v1/session', { agent }, (res) => {
        res.once('error', reject)
        res.once('end', () => resolve({ status: res.statusCode, reused: req.reusedSocket }))
        res.resume()
      })
      req.once('error', reject)
    })
    console.log(result)
  }
} finally {
  agent.destroy()
}
```

## 接口约定

成功均返回 HTTP 200 和 JSON。`user` 只含字符串 `id` 与 `name`。`id` 是稳定、随机生成的账号标识。表中的“页面身份”表示必须发送 `X-Player-Id`，其值取自**当前页面载入该账号进度时**的 `user.id`。服务器始终按会话确定账号，再比对该头，不能只凭头值读写。

| 方法与 Node 路径 | 请求体 | 登录 | 页面身份 | 成功结果 |
| --- | --- | --- | --- | --- |
| `GET /v1/session` | 无 | 可选 | 无 | `{user:null}` 或 `{user:{id,name}}` |
| `POST /v1/register` | `{name,password}` | 可选 | 无 | `{user}`，注册并登录 |
| `POST /v1/login` | `{name,password}` | 可选 | 无 | `{user}`，签发新会话 |
| `POST /v1/logout` | `{}` | 可选 | 新版发送，兼容旧版省略 | `{ok:true}`，清除当前会话，重复调用仍成功 |
| `POST /v1/password` | `{password,newPassword}` | 必需 | 必需 | `{ok:true}`，保留当前会话 |
| `POST /v1/delete` | `{password}` | 必需 | 必需 | `{ok:true}`，删除账号及关联数据 |
| `GET /v1/save` | 无 | 必需 | 必需 | `{revision,save}`，首次为 `{revision:0,save:null}` |
| `PUT /v1/save` | `{revision,save}` | 必需 | 必需 | `{revision,save}`，返回递增后的版本和实际保存的对象 |
| `GET /v1/privacy` | 无 | 必需 | 必需 | `{request:null}` 或本人当前的 `{request:{id,kind,createdAt,status,answer?}}` |
| `POST /v1/privacy` | `{kind}` | 必需 | 必需 | 返回当前请求。类别限 `access`、`correct`、`remove`、`other`，`cancel` 撤回 |

账号名仅允许 4 至 20 位 ASCII 字母、数字和下划线。查找和唯一性检查忽略大小写，显示保留注册拼写。口令按 Unicode 码点计算，长度 10 至 128，可含中文、表情和空格。保留首尾空格，拒绝不完整的代理项，禁止截断。

所有 POST 和 PUT 都要带与配置精确匹配的 `Origin`，使用未压缩的 `application/json` 和 UTF-8 编码，字段与表格一致。GET 可以省略 `Origin`，提供时也须匹配。浏览器提供 `Sec-Fetch-Site` 时只接受 `same-origin`。服务不开放跨域读取。响应标记 `Cache-Control: no-store`。

### 跨页换号和版本冲突

甲页载入账号 A 的进度后，乙页登录账号 B。两页共享 Cookie，甲页待上传的数据仍属于 A。甲页继续带 A 的标识，服务发现当前会话属于 B 就拒绝访问。这条规则也保护改密、注销与隐私请求。退出时如果携带的玩家编号与当前有效会话不符，返回 403 和 `player_mismatch`，不撤销会话，也不下发清除 Cookie 的响应。新客户端必须随退出请求传玩家编号。

```js
// 由页面保存本次操作所属的账号和版本，禁止在发送前换用其他账号的新标识。
async function upload({ ownerId, revision, save }) {
  const response = await fetch('./api/v1/save', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Player-Id': ownerId },
    body: JSON.stringify({ revision, save }),
  })
  const result = await response.json()
  if (!response.ok) return { ok: false, error: result.error, message: result.message }
  return { ok: true, ownerId, revision: result.revision, save: result.save }
}
```

1. 加载或恢复时读取会话。游客保持本地流程。已登录则捕获 `user.id`，用它读档，保留对应版本。用户切换后停止旧账号的待处理操作，迟到的旧响应也不能写入新账号的页面。
2. 每次 PUT 发送上一次成功同步的版本。服务以账号为范围比较版本，首次创建从 0 到 1，后续每次成功加 1。即使另一连接在校验期间更新，数据库仍只允许原版本匹配的写入。
3. 遇到 `player_mismatch` 或 `login_required`，保留原玩家的待同步副本，重新读取会话并确认归属。遇到 `revision_conflict`，读取同一账号最新进度，按游戏规则合并或请玩家选择后再提交。禁止直接替换版本号重发旧内容。
4. 请求中断时不能推断是否已提交。先读取会话和最新版本，再决定是否需要重新保存。退出、注销和换号后按产品约定隔离本机副本，服务无法清除浏览器中的游客档或其他设备上的副本。

### 存档与校验器

[存档层](../../server/accounts/saves.mjs)只接受非负安全整数版本和普通 JSON 对象。存档按紧凑 JSON 的 UTF-8 字节数计量，最高 256 KiB，最多嵌套 64 层容器，拒绝非有限数值。整个 PUT 请求最多 260 KiB，账号表单最多 4 KiB，有无 `Content-Length` 均执行限制。

`validateSave(save, previousSave)` 是可选同步函数。首存的 `previousSave` 为 `null`，以后为同一账号上次成功保存的对象。校验器只接触存档，不接收账号凭据。输入先通过通用检查，版本冲突时不调用校验器。返回的规范化对象再次检查后落库。抛错、返回 Promise、非法对象或超限结果都返回 400，保留旧档与旧版本，隐藏异常详情。

部署包使用[字段校验](../../src/player/schema.ts)限制游戏版本、星级、成就和佩戴值。关卡星数与普通成就取较高记录，旅程成就按合并后的星数重算。提交一份新的炫彩证明时，[复算器](../../tools/verify-medal.ts)核对指定关卡、种子、输入顺序和通关步号，并以真实战斗结果判定。每次仅处理一项，已在云端验证的同一奖章无需反复复算。数据库只保留规范化进度，证明的操作序列不落库。复算能说明一组操作达成条件，不能判断操作者身份。`revision` 只用于并发控制，独立于[档案与续玩格式版本](../development/saves.md)以及数据库版本。

### 错误和客户端处理

应用错误统一返回 `{error:string,message:string}`，其中 `message` 为中文。客户端按错误码分支，保留未同步数据。底层连接失败或代理超时时可能没有 JSON 响应。

| 状态 | 典型错误码 | 处理 |
| --- | --- | --- |
| 400 | `invalid_name`、`invalid_password`、`invalid_json`、`invalid_fields`、`invalid_revision`、`invalid_save`、`invalid_kind` | 修正输入或请求类别。存档校验失败时保留原档 |
| 401 | `invalid_credentials`、`login_required` | 分别提示核对口令、重新登录 |
| 403 | `invalid_origin`、`player_mismatch` | 分别检查同源代理、暂停旧页面操作并重新同步 |
| 404 | `not_found` | 核对方法和代理去掉前缀后的路径 |
| 409 | `name_taken`、`revision_conflict` | 分别提示换名、重新读取同账号最新进度 |
| 413、415 | `body_too_large`、`save_too_large`、`json_required` | 缩小数据或修正 JSON 请求格式 |
| 429、503 | `rate_limited`、`account_busy` | 按 `Retry-After` 提示稍后重试，禁止连续重发口令 |
| 500 | `internal_error` | 保留本机状态，确认服务恢复后重新读取 |

## 账号保护与隐私

- [口令与会话](../../server/accounts/credentials.mjs)使用异步 scrypt，独立随机盐 16 字节，派生值 32 字节，参数 `N=16384, r=8, p=5`，单次 `maxmem` 为 32 MiB。用 `timingSafeEqual` 比较派生值，未知账号也执行一次计算，登录失败使用统一提示。更换参数前先增加口令格式标识及旧格式验证路径。
- 每实例最多同时执行 1 项口令操作，按先后顺序再等 2 项。超出返回 503，建议 2 秒后重试。注册、登录、改密和注销共用 60 秒固定窗口，每个大小写归一的账号名最多 12 次，全实例最多 60 次，成功和失败均计入。超出返回 429，建议 60 秒后重试。窗口在进程内维护，重启清空。多实例不共享额度。
- 新会话用 32 字节安全随机数，浏览器只在 Cookie 中接收，库中只保存 SHA-256 摘要、账号标识和到期时间。Cookie 使用 `HttpOnly`、`SameSite=Strict`、`Path=/`，不设置 `Domain`。对外 HTTPS 时加 `Secure` 和 `__Host-` 前缀。禁止将口令、Cookie、完整请求体或存档写入日志和分析系统。
- [登录与撤销](../../server/accounts/accounts.mjs)按 7 天固定期限执行，不随访问续期。每次都检查到期时间。启动时清理过期记录，运行时由后续请求触发清理，间隔至少 60 秒。注册或登录会替换浏览器携带的旧会话。改密和注销先验证当前口令，提交时复核身份及口令是否已变化。
- [账号库](../../server/accounts/database.mjs)包含 `accounts`、`sessions`、`saves` 和 `privacy_requests` 四张业务表。账号和存档保留至注销，退出只删除当前会话。注销在一个事务中通过外键级联删除账号、全部会话、存档、隐私请求及回复，启用 `secure_delete`。备份、磁盘快照和本机副本需要单独制定保留与删除策略。
- [隐私服务](../../server/accounts/privacy.mjs)不收玩家自由文本、姓名或联系方式。人工工单列表只显示随机编号、UTC 请求时间与类别。回复写入、撤回及运维权限边界见[隐私请求处理](../development/privacy.md)。
- 将来可在稳定账号标识下增加独立身份绑定表，按渠道和渠道内标识做唯一约束。绑定、解绑和找回应重新验证身份，防止误合并进度。微信和手机号仅预留设计方向，当前无第三方授权、短信发送、号码采集或相关数据库字段。

## 迁移、验证与上线条件

账号库使用 `application_id` 标识用途，`user_version` 记录结构版本。空库在事务内按顺序创建 v1 账号和会话、v2 存档、v3 隐私请求。已有 v1、v2 由服务启动时自动升级。工单命令不会触发升级。其他应用的非空库及更高版本会拒绝启动。升级前停写并备份一致副本，在隔离环境演练升级、重启、读档、注销与回退。需要降级时停止服务，用兼容版本和对应副本整体恢复，先核对备份后的新增进度、撤回和注销请求，防止恢复已删除账号及其工单。

从仓库根运行 `node --test server/accounts/test.mjs`。[测试](../../server/accounts/test.mjs)只用合成输入、临时回环端口和临时 SQLite 库，覆盖会话生命周期、跨页换号、口令限流与排队、连接复用、大小边界、规范化、并发冲突、升级、过期回收及删除失败回滚。HTTPS 用例检查安全 Cookie 响应标志，固定期限用例使用模拟时钟。

本机在 Windows、Node.js 24.9.0 下通过 19 项服务测试，包括跨页退出、隐私请求隔离、回复撤回与 v3 迁移。打包成品还在回环服务与本地命令行之间验证了工单处理。该版本的 `node:sqlite` 会提示实验性警告。目标 Node.js 24.14.1 的 HTTP、SQLite 和 scrypt 接口已对照对应版本的官方文档，真实环境结论以部署验收为准。

**开放注册前的验收清单**

1. 在目标 Node 版本、实际内存配额和并发条件下检查哈希排队、峰值内存、磁盘容量与服务恢复。按流量为代理增加连接、请求体和访问频率限制，避免单个来源耗尽共享额度。
2. 在真实 HTTPS 来源与反向代理后验证安全 Cookie、前缀转换、服务断开和重启。检查代理、监控及备份不留敏感请求内容。限制数据库目录权限，落实磁盘和备份保护。
3. 使用隔离的浏览器资料和合成档验证游客离线、主动同步、双页换号、双设备冲突、炫彩复算、改密、工单回复和撤回、注销与本地副本处理。按[验收矩阵](../testing/acceptance.md)记录浏览器与真机结果。
4. 项目负责人确认注册前隐私说明、数据用途与保存期限、注销及备份删除政策、异常处理与恢复演练，再决定是否开放。按[发布与回退手册](../operations/release.md)完成正式审批。

## 修改记录

| 日期 | 版本 | 修改内容 |
| --- | --- | --- |
| 2026/12/29 | v1.1 | 接入单文件服务、炫彩复算、隐私请求、v3 迁移和跨页退出校验。 |
| 2026/12/29 | v1.0 | 定义自愿注册、同源会话、跨页身份检查、带版本存档、资源限制和上线条件。 |
