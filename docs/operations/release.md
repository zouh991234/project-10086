---
scope: "芽灯小队的私有仓库接入、Web 候选构建、发布和回退"
keywords: ["GitHub Actions", "私有仓库", "发布", "回滚", "存档"]
module: "发布运维"
triggers: "首次推送、制作候选版本、升级依赖或处理故障时"
last_updated: "2026-12-30"
---

# 《芽灯小队》发布与回退手册

> 版本: v1.6 | 状态: 试玩运维 | 维护人: 项目组 | 最后更新: 2026/12/30

本手册规定发布条件。实际交付记录应分别给出本地检查、远程提交、CI、渠道版本和设备验收结果。打包后默认保留为内部候选，公开发布、付费、签名和商店提审另需授权。

## 首次推送前

1. 确认登录账户归属、目标所有者和仓库名 `project-10086`。仅创建本人的新 Private 仓库。若已重名、归属不清或需要组织授权，保留本地提交，停止相关远程操作。不要把已有仓库当作空仓覆盖。
2. 在仓库所有者的 [Billing](https://docs.github.com/en/billing/how-tos/products/view-productlicense-use) 核对当期计算与存储余量、并发任务及[超额停止设置](https://docs.github.com/en/billing/how-tos/set-up-budgets)。仅有邮件提醒仍可能收费。未经授权不修改账户预算，不使用付费资源。
3. **确保首次推送及随后触发的工作流均不超出免费额度。** 无法确认时先保留本地检查，工作流只允许[手动触发](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)或保持自动作业关闭。若推送会直接触发未受控的付费作业，先停止这一步。手动工作流需先进入默认分支。
4. 复核待推送历史。正式测试、锁文件、构建配置及权属明确的游戏资源随代码提交。排除密钥、账户资料、机器设置、真实存档、原始日志和临时构建。首次推送后重新核对 Private 标记、默认分支、远端提交 SHA 和对应工作流的最终结果。未触发、跳过、取消和失败都要单列。

### 成本与工作流

截至 **2026-12-29**，[GitHub Actions 计费说明](https://docs.github.com/en/billing/concepts/product-billing/github-actions)列出个人 Free 每月含 12 美元等值计算额度，与其他合资格任务共用。产物与 Packages 共享 500 MB，缓存另按每仓 10 GB 计算。存储按小时累计，删除文件不能撤销已发生的用量。以上为套餐示例，实际余额以所有者账户为准。

- [标准 Linux x64 双核](https://docs.github.com/en/billing/reference/actions-runner-pricing)每分钟消耗 0.006 美元等值额度，每个作业单独向上取整。例如一个限时 10 分钟的作业按 0.06 美元预估，重跑另算。建议先用单个 Linux 作业，设置超时，并[取消同分支过时检查](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)。
- 同日核对官方稳定发行版 [checkout v7.0.1](https://github.com/actions/checkout/releases/tag/v7.0.1)、[setup-node v7.2.0](https://github.com/actions/setup-node/releases/tag/v7.2.0)、[setup-python v7.1.0](https://github.com/actions/setup-python/releases/tag/v7.1.0)、[upload-artifact v7.0.2](https://github.com/actions/upload-artifact/releases/tag/v7.0.2)。这些是选型依据。实际采用版本看仓内工作流，按[官方安全建议](https://docs.github.com/en/actions/reference/security/secure-use)锁定依赖，验证作业仅需读取代码。
- 每月检查依赖与浏览器发行说明。引擎、打包器、Playwright、工作流组件分批升级，分别复验锁文件、同种子结果和截图。大图与录屏先评估版本增长。GitHub 对[超过 100 MiB 的普通文件](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github)有限制，[Git LFS](https://docs.github.com/en/billing/concepts/product-billing/git-lfs)按完整版本占用存储，CI 下载也消耗流量。核实额度后再决定迁移。

### 手动验收工作流

[候选检查模板](verify.yml)只定义 `workflow_dispatch`，没有推送触发器。核对仓库写入权限后将它放入默认分支的 `.github/workflows/verify.yml`。运行前由仓库所有者在界面核实免费计算与存储余量，才选择 `confirm_free_budget`。流程只读检出，检查锁文件、类型、配置、图集与单元测试，构建后顺序跑浏览器回归和离线更新。限时 20 分钟。仅显式选择 `archive` 才保存 Web、工坊与战役记录一天。无签名、上传商店或直接部署权限。工作流是否生效以默认分支文件和运行记录为准。

独立试玩先在受控构建机上编译静态资源，再打[离线包](../platforms/offline.md)。公开目录只放白名单里的 Web 成品。账号服务只部署[独立单文件](../development/account-server.md)，在公开目录之外运行。服务器不接收仓库源码、工坊、测试、移动工程、EXE 或开发者凭据。部署前准备完整旧版回退包并比较校验值。先试读候选，再原子切换静态目录。确认 HTTP 跳转、证书主机名、缓存范围和每个文件的 HTTPS 响应与构建一致。签发短期证书时登记到期时间和责任人，在到期前预留域名验证与换证时间，未核实的续费一律按未启用处理。

### 试玩站变更顺序

1. 核对授权主机、独立子目录与所属标记、活动版本指针、服务版本和磁盘余量。复核候选压缩包 SHA-256，保留上一份站点配置、静态目录和回退路径。不能把私人域名配置、证书私钥、登录名、数据文件或原始日志提交到仓库。
2. 账号程序、静态目录和存储目录各自独立。以无特权身份运行 Node 24，在 [systemd 专用数据目录](https://manpages.debian.org/bookworm/systemd/systemd.exec.5.en.html)持久化账号库。目录模式 0700，数据库模式 0600。按[资源控制](https://manpages.debian.org/bookworm/systemd/systemd.resource-control.5.en.html)设置单机试玩实例的上限。当前硬上限 256 MiB、CPU 配额为单核的 65%。变动后用合成账号实测登录和复演，确认原资源占用适合当前机器再调整。
3. [同源反向代理](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_pass)将专用入口的 `api/v1/` 映射至只监听回环的 `/v1/`。保持请求来源、会话和玩家标识，关闭缓存和访问日志，按[请求频率限制](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html)控制突发。变更先检查配置，失败恢复原文件。确认匿名会话为 `{"user":null}`，响应为 JSON 并带 `Cache-Control: no-store`。检查调用时不记录账号内容或响应头中的凭据。
4. 对比单文件摘要。客户端修订若与运行中的服务完全一致，无须重启。服务确需升级时先用临时库复演迁移和注销，核对备份、停写窗口、兼容版本与回退策略。不能用未经核对的快照复活已注销的账号或已撤回的工单。服务端数据由获授权的维护人负责，按[隐私请求手册](../development/privacy.md)查看与处置。
5. 将静态包解至新目录，核对数量、大小、类型和入口版本后原子切换。逐个比较 HTTPS 响应和成品，检查普通页面、旧离线包、断网重启、未登录入口和升级恢复。在隔离环境用临时账号确认跨设备写读和注销，测试完只删除本次测试账号。当前线上状态见[0.7.1 实测](../testing/0.7.1.md)，首章早期实测见[0.5.0 记录](../testing/0.5.0.md)。

## 制作候选版本

在候选提交的独立干净目录运行。使用 Node.js 24、仓库约定的 npm、Python 和匹配的 Playwright 浏览器。以下命令以仓库根为起点。Windows PowerShell 如禁用脚本入口，可调用 `npm.cmd`。

| 顺序 | 操作 | 完成信号 |
| --- | --- | --- |
| 1 | `npm ci` | 根据锁文件安装成功。若清单与锁文件不符，按[安装规则](https://docs.npmjs.com/cli/v11/commands/npm-ci/)回开发分支修复 |
| 2 | `npm run check` | 类型、代码规范、数据校验和 Vitest 全部通过 |
| 3 | `npm run balance` | 对照相同种子与输入的经济、漏怪和胜负变化，能解释关卡难度调整 |
| 4 | `npm run build` | 生成网页入口及完整资源。按资源清单核对缺失项、许可、版本、图片透明度和实际体积 |
| 5 | `npm run test:e2e` | 浏览器用例执行完成。对生产构建另按[验收矩阵](../testing/acceptance.md)核对目标设备和手动操作，缺失的测试环境单列 |

0.6.0 起另按[新增验收 A38–A42](../testing/acceptance.md)跑教学、首礼、传记、贵族和账号隔离。0.6.1 起再核对 A43–A46，覆盖空场保留萤火、沿用开局、再战、下一关提示、龟群预警与趁亮开波。0.6.2 起再查 A47–A51，执行 `npm run test:spark` 和 `npm run test:continuity`。拿起时记下余额与位置，覆盖选塔时拿起、跨波拖回、换向、误触和真实松手各一次。旧档升级后，在离线状态复查待放的技能、旧阵和倍速。核对首礼海报写着无需支付、确认时实付零元，没有支付请求、测试提示或真实消费记录。用已登录的域名服务控制台核对网站备案的完整编号与域名，页面只显示对应链接。备案不能替代商业发行审核。升级前保存原包和静态文件摘要。确认[断点格式](../development/saves.md)，回退到不支持英雄的旧包只能继续原有纯塔对局。

### 0.7 以后的带档检查

1. 按[验收矩阵 A52–A69](../testing/acceptance.md)复验清晶、合波、两种提前开波、追踪限制、重打、首屏、英雄与双桥邀请。旧网页进入第 4 波，用过英雄、速度为 2×、保留 4 枚萤火。回营后先观察更新，再点击「立即更新」。若打开两页，先证明不会强制刷新另一局。
2. 使用实际安装包的完整资源目录。普通 Web 只有 53 个文件，站点有 60 个。对照入口的修订、脚本、样式和全部文件摘要。确认工作线程控制页面，59 项缓存与归档相符，账号路径不进缓存。
3. 确认旧存档仍为 v2。断网后从预告合并第 4、5 波，拖动点灯，追踪普通奖章。回营确认 v3，再断网重载。检查合波状态、英雄冷却、倍速、追踪和萤火余额。重新联网后验证账号接口仍不缓存。
4. 仍在用较早账号服务时，先核对正在运行的程序摘要，使用同一份程序与临时内存库验证候选客户端的炫彩复算、登录、注销和跨设备同步。只变更本机断点不需要迁移账号库。

**候选档案**应包含提交 SHA、版本、锁文件、资源版本与使用凭据、存档格式、完整构建包和校验值、验收记录及上一可用版本。若缺少已确认的品牌或素材授权，只能保留在允许的内部范围。正式发布前核查账号、域名、图标、标题、音乐、字体、第三方声明与目标渠道资质。

**发布步骤**为更新变更日志、完成独立复审和人工放行、从已验收提交创建唯一的 `v主.次.补丁` 标签、校验归档、按授权切换目标渠道。临时 [Actions 产物会过期](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts)，正式包应独立保存。若使用 [GitHub Release](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)，先存草稿并附齐资料。启用不可变发布后，已发资产不能替换。首发验证冷启动、首关、结算、刷新读档及缓存更新后再扩大范围。

## 故障与回退

出现启动白屏、存档损坏、重复扣金币、无法完成关卡或资源权属疑问时暂停分发。记录受影响的平台、版本、操作与首个异常，保留故障包及上一可用包，避免在玩家原档上试修。

| 情况 | 处理与确认 |
| --- | --- |
| CI 失败 | 区分环境、依赖和代码错误。确认额度后只重试可恢复故障。[重跑](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)沿用原提交，代码修复必须验证新提交 |
| Web 版本异常 | 先在隔离环境用新版合成存档验证旧版读取与写回。兼容后按授权整包切回上一版本，保留旧资源供打开中的页面使用。空缓存和带缓存各验证一次 |
| 存档不兼容 | 先保留原值及版本。用副本执行升级，再读回核对关卡、星级与音量。若旧版会覆盖新字段，停止降级，先发布兼容修复。仅在用户明确授权且备份完整时恢复受影响的键，不清空整站数据 |
| 代码需撤回 | 通过[撤销合并的复审流程](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/reverting-a-pull-request)或新增反向提交修复主分支。不得移动已发标签或强推改写历史。已安装应用按渠道政策暂停推广或发布更高版本的修复包 |

**0.7.1 静态站点回退。** 保留已核验的 `94aa0e6` 完整站点包，可恢复到 0.7.0 并保留合波入口。需要撤回合波入口时另保留 `382fc66`。这是能读写 v3、尚无新合波入口的兼容构建。若故障需要撤回合波界面，用该包验证旧局能继续并保存，再按上面的静态整包流程切换。服务端账号程序仍按 `aa88349` 单独管理。仅回退静态页面时保留服务和账号库。新包验证还需覆盖[断网插画重试](../platforms/offline.md)，不能把带重试序号的地址加入预缓存。普通 0.6.2 和早期 0.6.3 构建都不能继续 v3。禁止把仅能保留原文当作可用回退。细节见[断点迁移](../development/saves.md)。

恢复后复跑触发故障的操作、一次完整胜负闭环和存档升级，记录恢复的版本、验证范围与未覆盖设备。无历史包的首次发布若失败，撤下故障入口，保留测试环境等待修复。

## 修改记录

| 日期 | 版本 | 修改内容 |
| --- | --- | --- |
| 2026/12/30 | v1.6 | 记录 0.7.1 图片重试参数、站点包回退目标和独立账号程序验证范围。 |
| 2026/12/30 | v1.5 | 补入合波断点、兼容回退与多页真实换版验收。 |
| 2026/12/30 | v1.4 | 纳入拖放、换局与英雄档复核。 |
| 2026/12/30 | v1.3 | 补充萤火保留、沿用开局与密集波提醒的发布前验证。 |
| 2026/12/30 | v1.2 | 纳入首礼、英雄传记、教学及兼容备份要点。 |
| 2026/12/29 | v1.1 | 说明账号服务隔离、静态切换、隐私回退和线上核对。 |
| 2026/12/29 | v1.0 | 制定私有仓库成本控制、候选构建、发布与存档恢复流程。 |
