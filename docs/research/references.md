---
scope: "追溯项目设计判断、发行版本和素材使用边界"
module: "调研"
keywords: ["竞品", "引擎", "可用性", "工具", "设计依据"]
triggers: "追溯设计取舍或核查外部资料与版本时"
last_updated: "2026-12-30"
---

# 研究证据与复核入口

> 版本: v1.3 | 状态: 草稿 | 维护人: Project 10086 制作组 | 最后更新: 2026/12/30

资料首次查阅于 2026-12-29，补充观察以各条查阅日为准。各矩阵将来源、观察和对项目的判断并列，保留原始网址，避免复制两份引文。商店评论仅代表发言者。涉及价格、授权或版本升级时重新核对发布方当日文件。

| 决策问题 | 证据与查找方式 |
|---|---|
| 首关为什么允许免费重试、清障和多种打法 | [竞品矩阵](competitor-analysis.md) 中 R 系列为四代休闲塔防，K 为 Kingdom Rush，B 为 Bloons TD，P 为植物塔防。画面采样、商店评论及开发者意图分列 |
| 连续建塔清障时，提示放在哪里 | [操作录像分段观察](competitor-analysis.md#从建塔到清障的连续操作)记录 2026-12-30 查阅的《保卫萝卜4》公开攻略、原片时间与本作回归项目 |
| 如何检验路线、清障和短时强化的价值 | [玩法研究](gameplay-analysis.md) 推导试验。下表是设计者分享与玩家反例 |
| 首关如何在手机上看清 | [美术与操作](art-direction.md) 比较原图、阅读顺序、可用性和首次接触脚本。[晴风草甸画风试验](visual-trial.md)记录公开画面观察与同局试验 |
| 引擎及发布条件 | [技术选型](technology-selection.md) 比较版本、许可、包体和改选代价。[平台可行性](platform-feasibility.md) 分开列出工具链、可运行实验和真机门槛 |

技术路线以[架构决策](../adr/0001-web-first.md)为准。研究表是比较依据，实际参数由配置给出。

## 对开发有直接影响的资料

| 出处 | 直接观察 | 项目决策或验证 |
|---|---|---|
| [Defender’s Quest 开发者 Lars Doucet](https://www.gamedeveloper.com/design/optimizing-tower-defense-for-focus-and-thinking---defender-s-quest) | 讨论单屏注意力、射程的额外收益与只有一种解法的敌人 | 首关避免滚屏和免疫。测塔位有效覆盖秒数，不能只按面板输出定价 |
| [Isle of Arrows 开发者入门说明](https://store.steampowered.com/news/posts/?enddate=1662556163&feed=steam_community_announcements) 中的 5 things to know | 入口处能查下一波敌人数量和类型。相邻建筑影响弓塔 | 波次只需点一次即可查组成。将邻近关系用于萤火的强化选择，不复制卡牌分布 |
| [Ironhide 开发者访谈](https://www.ironhidegames.com/News/Details/341) | 双英雄为组合操作提供了新选择 | 先限制为一种主动资源，检查手机端能否无拖动地完成一局 |
| [TapTap 玩家实战记录](https://www.taptap.cn/moment/493353988209509544) | 作者提到靠卖塔延迟消灭怪物以留出清障时间 | 将末波前完成清障列入测试，检查是否奖励了低效的拖延 |
| [W3C 触控目标](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html)、[交互动效](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html) | 增强目标建议 44 CSS px，非必要动效可关闭 | 主操作按钮按指尖设计。应用减少动态效果偏好，保留弹道与预警 |
| [Glenn Fiedler 的固定时间步](https://gafferongames.com/post/fix_your_timestep/)、[帧回调](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame) | 显示频率不恒定，可按累积时间消费固定步 | 同一输入分别在不同帧率和倍速下运行，检查完整局面与步数 |
| [Canvas 优化](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas)、[图集裁片](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/drawImage) | 绘图可从图集中截取矩形，重复图形可预绘 | 复用一套素材。基于测量决定缓存和像素预算 |
| [指针事件](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events/Using_Pointer_Events)、[页面可见性](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API) | 指针有取消路径，文档隐藏会触发可见性变化 | 取消手势不得支付费用，切回页面等待继续 |
| [音频实践](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices)、[本地存储](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage) | 音频启用受用户手势限制，本地存储受来源和隐私策略影响 | 首次交互再开声。验证禁用存储时保留会话，分开记录本地与跨端能力 |
| [Vite](https://vite.dev/guide/)、[Vitest](https://vitest.dev/guide/)、[Biome](https://biomejs.dev/reference/cli/)、[esbuild](https://esbuild.github.io/api/) | 工具各自提供开发构建、测试、静态检查和独立打包 | Web 与微信分别打包，使用同一份锁文件和战斗规则 |
| [Playwright 设备模拟](https://playwright.dev/python/docs/emulation)、[测试时钟](https://playwright.dev/python/docs/clock) | 能控制视口、触摸能力与时间推进 | 加快功能路径，性能记录使用真实时钟。模拟视口与物理手机结论分开 |
| [GitHub CLI 私有建仓](https://cli.github.com/manual/gh_repo_create)、[Actions 计费](https://docs.github.com/en/billing/concepts/product-billing/github-actions) | 仓库可设为私有，私库托管执行器有共享限额 | 远端须回读可见性。未确认可用免费额度时采用本地验证并记录证据 |

## 品牌与资产来源

0.8.0 本地候选版的游戏显示名为《保卫郭郭》，第一章仍为《星灯归林》。下方检索记录仅涉及当时的候选名。新名称的商标和商店上架资格尚未核验。

2026/12/29 查阅 [Codeensis 的同名英文游戏](https://codeensis.com/sproutguard)，已有作品使用 Sprout Guard，弃用这一候选英文名。中文工作名“芽灯小队”的普通搜索未给出显著同名结果，正式命名前仍需核对商店、目标市场与 [WIPO 品牌数据库](https://www.wipo.int/en/web/global-brand-database)。[生成服务条款](https://openai.com/policies/terms-of-use/)涉及输出权利与结果可能相似，实际发行要按适用账户条款、授权链和所在地法规复核。[原创资产台账](../art/assets.md)保留原件与生成依据。

## 证据边界

竞品媒体只作观察，不随仓库保存。图像资产的生成依据和商用核对另记在素材台账。中文名称普通搜索不能排除异体字、不同法域、未索引商店或在先使用。发布前应由权利方复核名称、商标、素材协议与目标市场。

## 修改记录

| 日期 | 版本 | 修改内容 |
|---|---|---|
| 2026/12/30 | v1.3 | 区分现行游戏名、首章名和旧工作名的检索证据。 |
| 2026/12/30 | v1.2 | 索引新增公开实录与分段观察。 |
| 2026/12/29 | v1.1 | 补充首关原景、林下、绘本对照依据。 |
| 2026/12/29 | v1.0 | 建立研究索引并关联玩法反例、运行环境、工具和发行证据。 |
