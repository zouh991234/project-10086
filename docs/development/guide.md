---
scope: "《芽灯小队》本地调试、扩展塔和敌人、关卡接入、平衡验证及主题资源维护"
keywords: ["开发手册", "调试", "防御塔", "怪物", "关卡", "平衡", "图集", "存档升级"]
module: "开发与内容制作"
triggers: "首次接手、复现战斗问题、增加内容、调整主题或准备候选验证时"
last_updated: "2026-12-29"
---

# 《芽灯小队》开发手册

> 版本: v1.0 | 状态: 当前实现 | 维护人: Project 10086 制作组 | 最后更新: 2026/12/29

从仓库根运行下列命令。先用[晴风草甸](../../data/levels/01-meadow.json)复现一局，确认现有行为，再改对应层。涉及多个平台时先看[架构总览](../architecture/overview.md)。游戏规则见 [GDD](../game-design/GDD.md)，画面和操作见 [DESIGN.md](../../DESIGN.md)。

## 启动与调试

使用 Node.js 24 和 [package.json](../../package.json) 指定的 npm 11.6.0。在新工作目录中按锁文件安装依赖。Windows PowerShell 若禁用脚本入口，可将 `npm` 换成 `npm.cmd`。

```sh
npm ci
npm run dev
```

打开终端给出的本地地址。根路径进入营地，`/editor.html` 打开独立工坊。开发结束后在该终端按 Ctrl+C 停止服务。要复查玩家构建，先执行 `npm run build`，再执行 `npm run preview`，确认访问预览地址。

**最短复现路径**是在晴风草甸找到世界坐标 (636, 521) 的木台，建造一级豆荚连射，再点 (652, 314) 的蜜晶，最后开始战斗。下表中的塔位从 0 编号。

| 要查的现象 | 建议断点与预期 |
| --- | --- |
| 点击无效或指错对象 | [main.ts](../../src/main.ts) 的 `pointerup` → [Session.hit](../../src/ui/session.ts) → `site`。主指针抬起时移动超过 16 CSS 像素会被忽略。核对画布局部坐标、旋转方向与当前选塔模式 |
| 金币、集火或射程异常 | [Battle.command](../../src/core/battle.ts) 查看 `input`、`tick`、返回原因和 `record`。首关 `site: 2` 建 `pod` 后 180 金变 90 金，可点名 `site: 8` 的蜜晶。布阵阶段不射击 |
| 同一步越线、漏怪或奖励异常 | 在 `Battle.step` 比较 `fire`、`impacts`、`moveEnemies` 前后的生命、剩余路程和 `stats`。用[战斗测试](../../tests/battle.test.ts)固定临界步复现 |
| 局面已变，画面或提示未变 | 查 `Session.receive` 收到的事件、`frame` 的刷新条件、[Hud.update](../../src/ui/hud.ts) 的缓存键和 [Board.draw](../../src/rendering/board.ts)。调试时不要额外调用 `drain()`，它会取走待消费事件 |
| 图像空白或声音缺失 | 在网络面板检查包内资源路径和加载结果。核对 [ArtLibrary.load](../../src/platform/images.ts) 的名称、图集裁片和 [Sound.unlock](../../src/audio/sound.ts) 触发手势，分别排查音量、开关和后台暂停 |

复现时保留关卡 ID、规则版本、配置、种子、步号和同一步的操作顺序。参考[策略测试中的 replay](../../tests/strategies.test.ts)，每步先按原顺序提交该步全部命令，再 `step()`。比较最早出现差异的操作、逐波统计与终局。界面拒绝的操作不会写入 `record`，要另记原始操作和失败提示。

## 增加防御塔

先定义这座塔要解决哪类敌群。沿用已有单体、范围、减速规则时，先填写配置，再接入图像和界面。新攻击机制需要补充模拟和测试。

1. 在[类型定义](../../src/core/types.ts)为 `TowerKind` 增加唯一 ID，在[校验器](../../src/core/validate.ts)的 `towerIds` 登记同名项，并在 [towers.json](../../data/towers.json) 增加对应对象。[内容表](../../src/core/content.ts)按 ID 读取整个 JSON。
2. 填写 `name`、`role`、正数 `speed` 和三级 `ranks`。`speed` 是每秒飞行的设计像素数。每级的 `cost`、`damage`、`interval` 是正整数，分别表示本次费用、单次伤害和冷却步数。`range` 为正，`radius` 非负，`slow` 大于等于 0 且小于 1。
3. 在目标关的 `available` 中加入 ID。排列顺序也决定建造栏与数字键顺序。按 [towerArt](../../src/rendering/atlas.ts) 约定登记一级、二级、三级裁片，例如 `pod`、`pod2`、`pod3`。
4. 更新[弹道和命中特效](../../src/rendering/effects.ts)中的配色与形态、[声音事件](../../src/audio/sound.ts)和[升级指标](../../src/ui/hud.ts)。核对图鉴、工坊预览、窄屏建造栏。微信实验版操作栏的第 4 格用于开波，增加同关可选塔数时要先处理[按钮布局](../../src/platform/wechat/game.ts)。
5. 若有新机制，在 [combat.ts](../../src/core/combat.ts) 处理选敌与弹道，在 [battle.ts](../../src/core/battle.ts) 处理命中、持续时间和结算。补测射程边界、目标提前消失、飞弹发出后升级与卖塔、重复奖励、点灯与暂停。

例如一级豆荚连射 `damage=16`、`interval=12`。连续有目标时理论单体秒伤为 `16 × 30 ÷ 12 = 40`。升级再付 80 金后总投入 170 金，布阵期售出退 170 金，开波后售出退 `floor(170 × 0.75) = 127` 金。

## 增加怪物

怪物 ID 同时用于编队、预告、图鉴和战场图集。基础属性在内容表里定义，特殊行为在模拟里实现。

1. 同步扩展 `EnemyKind`、校验器的 `enemyIds` 和 [enemies.json](../../data/enemies.json)。提供名称 `name`、特征说明 `trait`、基础生命 `hp`、每秒路程 `speed`、击杀金币 `gold`、越线损失 `leak` 和绘制尺寸 `size`。生命和损失取正整数，金币取非负整数，速度和尺寸取正数。
2. 在目标关的 `waves[].groups[]` 编入新敌人。出生生命为 `max(1, round(hp × hpScale))`。例如飞耳狐基础生命 54，倍率 1.25 时取 68。图鉴仍显示基础生命 54。
3. 在图集登记静态图和四帧动作，例如 `fox`、`fox0` 至 `fox3`。[drawEnemy](../../src/rendering/actors.ts) 有 `stride` 图集时按路程选帧，工坊试跑可使用静态图。给[工坊柱图](../../src/editor/editor.css)添加与 ID 对应的颜色，检查分组统计、预告和图鉴。
4. `trait` 只提供说明。新增首领行为可沿 `crown` 查看 `spawnEnemies`、`hit`、`moveEnemies` 及警报、声音和[失败建议](../../src/ui/menu.ts)。现有首领存活且首次降至半血或以下时，当步速度变为 1.5 倍。为新行为验证首次触发、重复命中、同一步致死与越线。

## 制作并接入关卡

先写出本关要求玩家改变的一个决策，例如第二个入口迫使玩家在前后弯道之间分配火力。按[关卡工坊说明](editor.md)制作草稿、试跑和导出。试跑只修改副本，导出文件还要接入正式内容表。

1. **准备底图。** 复用已有地图时从工坊选底图。新底图先完成下文的素材登记，再用已有关卡的副本建立新 JSON，改为新的 `id`、`name` 和 `map`，随关卡一起登记后打开工坊。[工坊可选底图](../../src/editor/draft.ts)来自 `LEVELS` 中的 `map`。
2. **规划路线。** 在 1672 × 941 的世界内按入口到终点填写 `paths`，每条至少两点，相邻点不能重合。多入口尽量汇合到同一终点，栗栗绘制在首条路线末端。逐段对照原画路面，编辑折线不会改变底图。
3. **摆放塔位和蜜晶。** `sites` 至少留一个空位。塔心相距至少 110，离每段道路中线至少 60。带障碍的位置填写 `crystal: {hp, gold}`，只允许这两个字段。保留可从空位开始逐个清障的路径。
4. **编排资源和波次。** 设置 `gold`、`hearts`、`hpScale`、`breakTicks`、`available`，填写 `theme`、`difficulty`、`objective`。每波要有标题和编队，关卡上限 50 波，每波合计最多 500 只。`objective` 用于描述目标，判星仍由 `Battle.finish` 执行。
5. **登记文件。** 将导出结果放到 [data/levels](../../data/levels/)，沿用补零序号与短名称，例如 `01-meadow.json`。在 [content.ts](../../src/core/content.ts) 静态导入并按文件名字典序放进 `LEVELS`。关卡 ID 唯一，标识符以字母或数字开头，后续可含下划线和短横线。更改已发布 ID 或解锁顺序前先核对[存档升级](saves.md)。

下面是首关中的一组编队。它走第一条路，计划在本波偏移 129、158、187、216、245 步生成，实际出场还要考虑种子对部分个体的一步延迟。

```json
{"kind":"fox","count":5,"at":129,"gap":29,"path":0}
```

### 验证新关

1. 运行 `npm run validate`。[配置检查](../../tools/validate.ts)按文件名逐项核对 `LEVELS`，再由[素材检查](../../tools/art.ts)核对图片和裁片。报错中的数组下标从 0 开始，工坊界面从 1 开始。
2. 校验器按可用塔的最大射程检查能否接力清障、每条路能否被覆盖。首波只要求至少一组能被初始金币买得起的空位防线覆盖，射程圆与路段仅相切不算覆盖。多入口要逐条试跑，确认各入口实际守得住。
3. 运行 `npm test -- tests/validation.test.ts tests/path.test.ts tests/editor.test.ts`。补充本关特殊规则的合法与非法样例。工坊单波试跑重置资源和塔位，再从头跑整关检验真实收入和节奏。
4. 为新关建立固定输入策略和开波后不操作的对照。通过玩家界面检查上一关解锁、本关选择、预告、建塔、清障、点灯、胜负、重试、下一关和刷新读档。首关脚本没有走到的新关应独立记录验证结果。

## 平衡分析与回归

先固定随机种子和操作，再改一个影响决策的量。用同一关、同一策略对比改动前后结果。记录首次漏怪、逐波余额、清障时刻、实际伤害和星级。

```sh
npm run balance -- --seed 10086
npm --silent run balance -- --seed 10086 --json
npm test -- tests/strategies.test.ts
```

- [命令行入口](../../tools/balance.ts)中的晴风草甸对照使用 `meadowPlans` 和 `compareLights`。种子取 0 到 4294967295 之间的整数。`--json` 输出规则、编队预算、射程、逐波摘要和命令记录。要比较版本，分别保留对应输入和输出。
- 新关在 [strategies.ts](../../tools/strategies.ts) 定义自己的 `Strategy`，用 `simulate(level, plan, seed)` 跑整局。购买项 `[2, 'pod', 2]` 表示把第 3 个塔位的豆荚升到二级。前一项资金不足或塔位受阻会等待。清障可选 `early` 或 `break`，点灯使用从 1 起算的波号、波内步数偏移与从 0 起算的塔位。无操作对照使用空购买列表。
- `waveBudget` 查看本波生命、收入上限和计划末次出场。`rangeReport` 查看射程圆覆盖的实际路长。覆盖时长、理论秒伤不能代替命中结算。比较点灯时机时锁定阵容和其他指令，检查同一时间段对敌实伤，剔除蜜晶伤害。
- 首关[策略回归](../../tests/strategies.test.ts)要求有不同首笔投资的三星打法、无操作失败，并对照点灯时机。新关至少保存可复现的通关记录和无操作失败对照，再检查玩家是否能从画面读懂改变打法的原因。

以下示例可放在策略测试中作为起点。`level` 指向待测关卡，须先按该关的开放塔种和位置调整购买项。空购买列表只发开波命令。若试验阵容失败，先看第一处漏怪和当波余额，再改布阵。

```ts
const trial = simulate(level, {
  name: '双塔开局',
  purchases: [[2, 'pod'], [3, 'pod'], [2, 'pod', 2]],
  clear: 'early',
}, 10086)
const idle = simulate(level, { name: '仅开波', purchases: [] }, 10086)
expect(idle.phase).toBe('lost')
expect(trial.record[0]?.command).toEqual({ op: 'build', site: 2, kind: 'pod' })
```

最后一条断言只检查首笔投资。确定可通关的完整购买顺序后，补充 `expect(trial.phase).toBe('won')`，并按该关条件校验灯火、星级和操作复跑。

## 主题和素材

选关章节按 `level.theme` 分组，地图按 `level.map` 取图。改章节名只改变分组。要做新场景，还需同步底图、路线、图集和对应界面。

1. 对照 [DESIGN.md](../../DESIGN.md) 核对色彩、层级与操作。[base.css](../../src/ui/base.css) 定义公共颜色及安全区，[battle.css](../../src/ui/battle.css) 管理战场控件，[panels.css](../../src/ui/panels.css) 管理弹窗。Canvas 的射程、角色、特效及微信面板有独立绘制代码，改 CSS 后需分别核对。
2. 把已确认来源和使用范围的 PNG 放入 `art-source/`，在[素材清单](../../art-source/manifest.json)登记唯一 ID、用途、文件名、原始与发布尺寸、透明通道、压缩参数、版本、来源、状态、参考图和生成说明。ID 仅用小写字母、数字和短横线，文件名与 ID 对应。
3. 图集裁片在 [atlas.ts](../../src/rendering/atlas.ts) 按 `[图集名, 左, 上, 宽, 高]` 登记，使用 1254 × 1254 基准坐标。战场、[菜单图标](../../src/ui/icons.ts)和[工坊控件](../../src/editor/controls.ts)共用裁片。新增整张图集时同步各入口的加载清单。
4. 只做核对时运行 `npm run validate`。重新编码前确认 FFmpeg 可用，独立备份本地素材原件、清单和发布图，保留原目录结构。`npm run assets` 会遍历整份清单并覆盖 `public/art/` 中的对应 WebP。失败时还原同一批备份，重新校验。
5. 重建 Web 和受影响的宿主。微信走[独立打包脚本](../../tools/wechat.mjs)，使用 JPEG 地形和 PNG 图集。逐端检查透明边、裁切、落脚点、地图走线、横竖屏命中和载入失败提示。素材检查不能判定使用权或画面可读性。

## 交付前验证

首次执行浏览器回归时，在独立 Python 环境中安装[固定版本依赖](../../tests/browser/requirements.txt)和匹配的 Chromium。

```sh
python -m pip install -r tests/browser/requirements.txt
python -m playwright install chromium
```

| 变更 | 运行与完成信号 |
| --- | --- |
| 通用检查 | `npm run check` 依次做类型检查、代码规范、内容和素材校验、Vitest。失败时先修复首个报错，再执行剩余检查 |
| 战斗、地图或经济 | 另跑 `npm run balance` 和受影响关卡的专项回归，核对上文的逐波差异 |
| 玩家构建与交互 | `npm run build` 后再运行 `npm run test:e2e`。[浏览器脚本](../../tests/browser/play.py)临时托管 `dist/`，用无头 Chromium 的鼠标与模拟触控操作。战斗流程加速帧回调，实时声音和性能另测 |
| 工坊、性能和宿主 | 工坊运行 `npm run build:editor` 后执行[工坊实操](editor.md)。密集波次参考[负载复现](../testing/load.md)。微信、Windows 和移动端按[各自入口](../architecture/overview.md)单独检查 |
| 存档改动 | 按[存档兼容与升级](saves.md)复核旧档、未知版本、并发页面和失败恢复，避免使用真实玩家数据 |

按[验收矩阵](../testing/acceptance.md)登记测试环境、操作与实测范围。准备发布或需要恢复上一版本时，执行[发布与回退手册](../operations/release.md)。

## 修改记录

| 日期 | 版本 | 修改内容 |
| --- | --- | --- |
| 2026/12/29 | v1.0 | 说明本地调试、增设塔与怪物、地图登记、关卡验证、平衡对照、主题素材和交付检查。 |
