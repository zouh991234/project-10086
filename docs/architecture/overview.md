---
scope: "《芽灯小队》的运行入口、模拟边界、战斗时序及平台数据流"
keywords: ["架构", "Combat", "固定步长", "战斗事件", "Canvas", "存档", "平台适配"]
module: "系统架构"
triggers: "接手工程、定位跨模块问题、改动模拟契约或接入新宿主时"
last_updated: "2026-12-29"
---

# 《芽灯小队》架构总览

> 版本: v1.0 | 状态: 当前实现 | 维护人: Project 10086 制作组 | 最后更新: 2026/12/29

《芽灯小队》是一款单机塔防游戏。每局由一个 `Battle` 实例持有战斗状态。玩家端、关卡工坊和无画面策略测试共用这套规则，各自负责收集操作、提供时间和消费结果。

## 从哪里进入

| 使用场景 | 入口与产物 | 由谁驱动战斗 |
| --- | --- | --- |
| Web 玩家端 | [index.html](../../index.html) → [main.ts](../../src/main.ts) → `dist/` | [Session](../../src/ui/session.ts) 管理一局的输入、时钟、画面、音效和结算 |
| [关卡工坊](../development/editor.md) | [editor.html](../../editor.html) → [编辑器入口](../../src/editor/main.ts) → `dist-editor/` | [Trial](../../src/editor/trial.ts) 深拷贝草稿试跑，不读写玩家进度 |
| 平衡分析 | [balance.ts](../../tools/balance.ts) → [strategies.ts](../../tools/strategies.ts) | `simulate` 在指定步号提交命令，逐步采集战斗统计 |
| [微信小游戏](../platforms/wechat.md) | [游戏入口](../../src/platform/wechat/game.ts) → [打包脚本](../../tools/wechat.mjs) → `dist-wechat/game.js` | 宿主自行处理触摸、生命周期与画布按钮，复用战斗和绘制 |
| [Windows](../platforms/windows.md) 与[移动端](../platforms/mobile.md) | [Tauri](../../src-tauri/) 嵌入 `dist/`， [Capacitor](../../mobile/) 同步 `dist/` | 各自的 WebView 运行 Web 玩家端，修改游戏后先重建 Web |

工具链以 [package.json](../../package.json)、[锁文件](../../package-lock.json) 和 [tsconfig.json](../../tsconfig.json) 为准。Node.js 24 与 npm 11 管理构建，TypeScript 采用严格模式。Vite 生成网页，微信入口单独用 esbuild 打包。选型依据见 [ADR-0001](../adr/0001-web-first.md)。

## 模块和数据流

```text
data/*.json + data/levels/*.json
             │
             ▼
      content.ts ────► 配置校验、图鉴、选关、波次预告
             │
             ▼
关卡与种子 → Battle ◄── command(操作) ── 玩家输入 / 工坊试跑 / 策略
             ▲
             └──────── step() ───────── 宿主时钟 / 逐步模拟
             │
             ├─ 局面与统计 ──► 战场、操作栏、结算、策略摘要
             ├─ drain() ────► 宿主分发事件给动效、音频与提示
             └─ 成功命令记录 ► 同版本、同配置、同种子复跑

Web 宿主 ──► Progress ──► StoragePort ──► 当前来源的本地存储
微信宿主 ──► Progress ──► StoragePort ──► 微信同步存储
```

| 模块 | 职责和修改边界 |
| --- | --- |
| [内容登记](../../src/core/content.ts) 与[校验](../../src/core/validate.ts) | 从 [data](../../data/) 静态导入 `TOWERS`、`ENEMIES` 和 `LEVELS`。命令行检查整套登记，工坊在导入、导出和试跑前校验单关 |
| [战斗契约](../../src/core/types.ts) 与[战斗主流程](../../src/core/battle.ts) | `Combat` 对外提供状态、指令、步进、事件和查询。经济、清障、点灯、漏怪和星级由模拟统一裁决 |
| [路径](../../src/core/path.ts) 与[攻击](../../src/core/combat.ts) | 每个入口独立计算折线长度。按射程和剩余路程选敌，推进已锁定目标的弹道 |
| [时钟](../../src/core/clock.ts) | 将宿主传入的前台毫秒数换算为整数步。核心不读取系统时钟、DOM、音频、网络或平台存储 |
| [绘制](../../src/rendering/) | `Viewport` 投影，`Board` 绘制战场，`atlas` 和 `actors` 绘制角色，`Effects` 管理短时反馈。只能读取战斗状态 |
| [Web 界面](../../src/ui/) | `menu.ts` 处理营地与弹窗内容，`hud.ts` 更新资源、预告和塔位控件，`session.ts` 将输入转换为命令 |
| [声音](../../src/audio/) | `sound.ts` 管理音乐和音效通道，`score.ts` 与 `synth.ts` 编排并合成声音。手势解锁前不积压音效 |
| [宿主适配](../../src/platform/) 与[存档](../../src/storage/profile.ts) | Web 和微信各自载入包内图像、接收平台事件并提供读写接口。进度模块校验格式、迁移和合并星数 |

## 从选关到结算

1. Web 启动时构造 `Progress`，按设置配置音频，载入营地所需插画。[ArtLibrary](../../src/platform/images.ts) 复用已加载图片和进行中的请求。预取失败后进入战场仍会请求所需资源，必需图片失败会显示重新加载入口。
2. [选关逻辑](../../src/ui/menu.ts) 以 `LEVELS` 顺序判定前置关，按 `level.id` 读最高星。第一关开放，后续关要求前一关至少一星。继续守护定位第一个尚未取得星数的关卡，全部通过后回到第一关。
3. `play` 检查关卡和解锁状态，载入底图与图集，创建 `Session`。每次重开都先释放旧帧回调、画布和塔位控件，再创建独立战斗。局内金币、灯火和蜜晶由新关卡初始化。
4. `Battle.command` 立即校验并执行建造、升级、出售、集火、点灯、开波、暂停或继续。成功才将当前 `tick` 和命令副本加入 `record`。被拒绝的操作返回原因，由界面提示。倍速和选中高亮由宿主管理。
5. Web 在成功命令及每帧步进后调用 `drain()`。这会取走并清空事件队列。需要新增反馈时在同一批事件上分发，第二次读取拿不到前一批事件。
6. Web 检测到终局后停止帧循环和背景音乐，胜利时才用 `Progress.award(level.id, stars)` 记分，然后显示结算。微信入口从胜利事件记分。设置与首次点灯教学另行保存。具体格式见[存档兼容与升级](../development/saves.md)。

### 时间和状态

`FixedClock.advance` 将每次传入的毫秒数限制在 0 到 250，乘以倍速和每秒 30 步的频率，累计满一步才调用 `step()`。余量用于下一帧和画面插值。Web 隐藏页面时暂停，继续时清空计时余量和上一帧时间，离开期间不补算。

| `phase` | 步进和转换 |
| --- | --- |
| `ready` | 布阵时步号不动，允许操作。首次 `launch` 进入 `active` |
| `active` | 生成到期编队并结算战斗。出场表耗尽且没有存活敌人时结束本波。末波判胜，否则按 `breakTicks` 进入休息或直接开下一波 |
| `break` | 仍可攻击指定蜜晶。倒计时归零自动开波，也可提前 `launch` |
| `won`、`lost` | 清空飞弹和集火，拒绝后续指令。重来需要新建战斗 |

`paused` 是独立标志。暂停时只接受 `resume`，不推进步号和冷却。每波以开波后的下一步为出场偏移零点，按编队时间排序。种子只影响部分敌人的一步延迟，编队首只和计划同刻出场者保持原安排。

**同一步的结算顺序**决定压线命中是否扣灯火。

1. 增加步号，进攻期生成到期敌人，清除已到期减速。
2. 推进冷却并选敌开火。射程内优先集火目标，否则取剩余路程最短的敌人，等距取先出场者。
3. 处理飞弹命中、伤害、奖励与状态变化。飞弹保留发射时的塔种和等级，目标消失即失效。
4. 移动存活敌人并扣除越线损失，清理失效集火与飞弹。灯火归零优先判负，再处理波间倒计时或清场。最后一只在越线前被击倒就不扣灯火。

改动次序时对照[战斗测试](../../tests/battle.test.ts)和[时钟测试](../../tests/timing.test.ts)。经济、技能与星级的设计依据见[游戏设计](../game-design/GDD.md)。

### 坐标和输入

逻辑世界固定为 1672 × 941。[Viewport](../../src/rendering/viewport.ts) 在高度大于宽度的 1.1 倍时将地形顺时针旋转 90°。角色先投影落点再正立绘制。Web 把静态地形和动态战场分在两张画布上，尺寸变化后重新计算投影并重绘地形。

Web 指针抬起时减去画布左上角，按 CSS 像素判断附近目标。塔位使用 `project`，移动敌人沿用 [Board.position](../../src/rendering/board.ts) 的插值和错位。需要世界坐标时使用 `unproject`。设备像素比只影响画布分辨率，命中坐标不再乘一次。攻击距离始终取逻辑位置。

## 验证与边界

从仓库根执行 `npm ci`、`npm run dev`。提交候选前按[开发手册](../development/guide.md)运行检查、构建和对应回归。规则复跑、浏览器实操、宿主替身和真机分别按[验收矩阵](../testing/acceptance.md)记账。

- `record` 仅保留本局成功命令，不含原始指针、失败原因、暂停时长或战斗快照。内容改动后须随记录保留对应规则、关卡和种子。
- 工坊试跑使用草稿副本。微信实验入口直接选择 `LEVELS[0]`，有独立的资源清单和操作栏。Web 新增关卡后需另核对微信打包范围。
- 本地进度不跨宿主同步。WebView 与浏览器使用各自存储，发布和降级遵循[发布与回退手册](../operations/release.md)。

## 修改记录

| 日期 | 版本 | 修改内容 |
| --- | --- | --- |
| 2026/12/29 | v1.0 | 说明各宿主入口、战斗状态与事件流、时序、坐标和本地进度边界。 |
