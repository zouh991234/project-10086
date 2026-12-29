---
scope: "项目入口、设计、扩展、验证和交接"
keywords: ["文档索引", "芽灯小队"]
module: "文档索引"
triggers: "需要核对项目入口、设计、扩展、验证和交接时"
last_updated: "2026-12-29"
---

# 工程文档导航

> 版本: v1.0 | 状态: 当前实现 | 维护人: Project 10086 制作组 | 最后更新: 2026/12/29

第一次运行先看[项目说明](../README.md)。当前进度以[路线图](../ROADMAP.md)和[变更记录](../CHANGELOG.md)为准。先区分设计提案、已提交代码、本机测试与正式发行。

| 想解决的问题 | 应看材料 |
|---|---|
| 为什么选这套玩法与技术 | [研究依据](research/references.md)、[竞品](research/competitor-analysis.md)、[玩法](research/gameplay-analysis.md)、[技术](research/technology-selection.md)、[平台](research/platform-feasibility.md)、[画风](research/art-direction.md) |
| 核心体验、星级、塔与敌人 | [GDD](game-design/GDD.md)、[首关经济](balancing/model.md)、[两章策略与点灯实验](balancing/campaign.md) |
| 模块、数据流、宿主边界 | [架构总览](architecture/overview.md)、[首版决策](adr/0001-web-first.md) |
| 新增塔、敌人、地图、关卡、主题与战斗调试 | [开发手册](development/guide.md)、[关卡工坊](development/editor.md) |
| 替换素材与声音 | [视觉规范](../DESIGN.md)、[素材台账](art/assets.md)、[配乐与声音](art/audio.md) |
| 老存档如何升级 | [存档兼容](development/saves.md) |
| 怎么测、掉帧从哪里查 | [验收矩阵](testing/acceptance.md)、[压力测试](testing/load.md)、[0.4.0 实测](testing/0.4.0.md) |
| 如何做其他平台 | [离线试玩](platforms/offline.md)、[微信小游戏](platforms/wechat.md)、[移动应用](platforms/mobile.md)、[Windows](platforms/windows.md) |
| 如何录制实机样片 | [录制单与复录方法](releases/demo.md) |
| 如何交付、回退和报错 | [贡献流程](../CONTRIBUTING.md)、[安全报告](../SECURITY.md)、[发布手册](operations/release.md) |

## 修改记录

| 日期 | 版本 | 修改内容 |
|---|---|---|
| 2026/12/29 | v1.0 | 建立实际入口与维护责任索引。 |
