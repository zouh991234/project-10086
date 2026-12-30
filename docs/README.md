---
scope: "项目入口、设计、扩展、验证和交接"
keywords: ["文档索引", "保卫郭郭"]
module: "文档索引"
triggers: "需要核对项目入口、设计、扩展、验证和交接时"
last_updated: "2026-12-30"
---

# 工程文档导航

> 版本: v1.9 | 状态: 当前实现 | 维护人: Project 10086 制作组 | 最后更新: 2026/12/30

第一次运行先看[项目说明](../README.md)。当前进度以[路线图](../ROADMAP.md)和[变更记录](../CHANGELOG.md)为准。先区分设计提案、已提交代码、本机测试与正式发行。

| 想解决的问题 | 应看材料 |
|---|---|
| 为什么选这套玩法与技术 | [研究依据](research/references.md)、[竞品](research/competitor-analysis.md)、[玩法](research/gameplay-analysis.md)、[技术](research/technology-selection.md)、[平台](research/platform-feasibility.md)、[画风](research/art-direction.md)、[晴风草甸三种实机对照](research/visual-trial.md) |
| 核心体验、星级、塔与敌人 | [GDD](game-design/GDD.md)、[森林图鉴](game-design/fieldbook.md)、[首关经济](balancing/model.md)、[合波与点灯实测](balancing/rush.md)、[十关策略与点灯实验](balancing/campaign.md)、[石窟和环池的购买时机](balancing/route-pressure.md)、[章末首领](game-design/finale.md)、[成就条件](game-design/achievements.md) |
| 怎样教点灯、怎样做金色英雄与活动 | [第一枚萤火](balancing/first-lamp.md)、[守灯英雄与首期活动](game-design/first-festival.md)、[英雄数值和操作复演](balancing/hero-skills.md)、[守灯平衡](balancing/guardians.md)、[森林邮局](game-design/letters.md) |
| 第一章为何这样排、后续章如何立项 | [首章实证](game-design/chapters/field-report.md)、[回廊双炮](game-design/chapters/hive.md)、[点灯接力](game-design/chapters/relay.md)、[章节手册](game-design/chapters/README.md)、[潮汐邮港试航](game-design/chapters/tide.md)、[候选主题](game-design/chapters/worlds.md) |
| 飞行与双抗能不能纳入主线 | [风羽试炼](game-design/affinities.md)独立比较，未改十关与炫彩条件 |
| 模块、数据流、宿主边界 | [架构总览](architecture/overview.md)、[首版决策](adr/0001-web-first.md) |
| 新增塔、敌人、地图、关卡、主题与战斗调试 | [开发手册](development/guide.md)、[关卡工坊](development/editor.md) |
| 替换素材与声音 | [视觉规范](../DESIGN.md)、[素材台账](art/assets.md)、[配乐与声音](art/audio.md) |
| 游客、账号与老存档如何衔接 | [存档兼容](development/saves.md)、[账号架构](architecture/accounts.md)、[账号服务](development/account-server.md)、[隐私请求](development/privacy.md) |
| 如何寻找开发者看不到的问题 | [分工与验收](development/team.md)、[盲测办法](testing/blind-play.md)、[玩家首局与复测](testing/first-contact.md) |
| 怎么测、掉帧从哪里查 | [验收矩阵](testing/acceptance.md)、[0.9.0 验收](testing/0.9.0.md)、[0.8.0 验收](testing/0.8.0.md)、[0.7.2 验收](testing/0.7.2.md)、[0.7.1 验收](testing/0.7.1.md)、[0.7.0 验收](testing/0.7.0.md)、[0.6.2 验收](testing/0.6.2.md)、[0.6.1 验收](testing/0.6.1.md)、[0.6.0 验收](testing/0.6.0.md)、[0.5.3 验收](testing/0.5.3.md)、[压力测试](testing/load.md)、[0.5.0 至 0.5.2 验收](testing/0.5.0.md)、[0.4.0 历史验收](testing/0.4.0.md) |
| 如何做其他平台 | [离线试玩](platforms/offline.md)、[微信小游戏](platforms/wechat.md)、[移动应用](platforms/mobile.md)、[Windows](platforms/windows.md)、[Windows 联网](platforms/windows-account.md) |
| 如何录制实机样片 | [录制单与复录方法](releases/demo.md) |
| 双击试玩、重开和多份存档 | [离线便携版](testing/0.9.0.md#离线便携版)、[开发与回归](development/guide.md) |
| 如何交付、回退和报错 | [贡献流程](../CONTRIBUTING.md)、[安全报告](../SECURITY.md)、[发布手册](operations/release.md) |

## 修改记录

| 日期 | 版本 | 修改内容 |
|---|---|---|
| 2026/12/30 | v1.9 | 补录守灯、营地、图鉴、独立试验、首章证据和分工入口。 |
| 2026/12/30 | v1.8 | 加入塔阵轮换和双桥邀请的小屏验收。 |
| 2026/12/30 | v1.7 | 补充 0.7.1 换版、英雄命中、转屏重试和实测入口。 |
| 2026/12/30 | v1.6 | 加入 0.7.0 双波同守、实战对照和跨版本回退。 |
| 2026/12/30 | v1.5 | 关联拖动点灯、续局保护、跨端复测和原声演示。 |
| 2026/12/30 | v1.4 | 接入 0.6.1 验收与复玩记录。 |
| 2026/12/30 | v1.3 | 接入星冠降临、实操教学、技能数值和 0.6.0 验收。 |
| 2026/12/29 | v1.2 | 关联独立试玩、同局画风与新旧版本验收。 |
| 2026/12/29 | v1.1 | 增补第一章、复演、跨端账号、隐私与验收入口。 |
| 2026/12/29 | v1.0 | 建立实际入口与维护责任索引。 |
