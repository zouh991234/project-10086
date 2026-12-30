---
scope: "《芽灯小队》0.7.2 本地调试、场景加载与重开、战场输入、挑战与续玩、关卡接入、平衡验证及主题资源维护"
keywords: ["开发手册", "调试", "防御塔", "怪物", "关卡", "平衡", "图集", "加载重试", "战场释放", "堆快照", "存档升级", "续玩", "主线回归", "萤火轻点", "萤火拖放", "键盘", "英雄", "命中播报", "跨页换人", "星露", "提前迎战", "合波", "v3 断点", "三哨守双桥", "草甸重试", "兼容桥"]
module: "开发与内容制作"
triggers: "首次接手、复现战斗或弱网问题、检查重开后的战场数量、增加内容、调整主题或准备候选验证时"
last_updated: "2026-12-30"
---

# 《芽灯小队》开发手册

> 版本: v1.7 | 状态: 0.7.2 | 维护人: Project 10086 制作组 | 最后更新: 2026/12/30

命令从仓库根运行。先用[晴风草甸](../../data/levels/01-meadow.json)复现一局，再用问题所在关卡对照。涉及多个平台时先看[架构总览](../architecture/overview.md)。游戏规则见 [GDD](../game-design/GDD.md)，画面和操作见 [DESIGN.md](../../DESIGN.md)。

## 启动与调试

使用 Node.js 24 和 [package.json](../../package.json) 指定的 npm 11.6.0。在新工作目录中按锁文件安装依赖。Windows PowerShell 若禁用脚本入口，可将 `npm` 换成 `npm.cmd`。

```sh
npm ci
npm run dev
```

打开终端给出的本地地址。根路径进入营地，`/editor.html` 打开独立工坊。开发结束后在该终端按 Ctrl+C 停止服务。要复查玩家构建，先执行 `npm run build`，再执行 `npm run preview`，确认访问预览地址。

**复现首枚萤火。** 在晴风草甸的木台 (636, 521) 建一级豆荚连射，点 (652, 314) 的蜜晶，开始战斗。破晶后按住萤火拖到豆荚上，先拖回红圈松手，核对仍有 1 枚。再拖到豆荚上松手，核对余量归零、射速翻倍 6 秒。下表塔位从 0 编号。

| 要查的现象 | 建议断点与预期 |
| --- | --- |
| 点战场无效或指错对象 | [main.ts](../../src/main.ts) 的 `pointerup` → [Session.hit](../../src/ui/session.ts) → [pickTarget](../../src/rendering/hit.ts)。画布点按起止距离超过 16 CSS 像素会被忽略。核对画布局部坐标、旋转方向、角色重心和建造状态 |
| 萤火预览与落点不符 | 从 `#wings` 按下，移动超过 8 CSS 像素后查 [SparkDrag.move](../../src/ui/spark-drag.ts) 和 [aimSpark](../../src/rendering/spark-aim.ts)。瞄准时逐个比对 `targets` 与「×2」的 `data-boost-site`，主塔标记应避开指尖上方的萤火。松手时 `Session.releaseSpark` 按最终落点复算，有效目标只提交一次 `light`。空地、风车苔、操作栏、转屏和第二指打断均不扣萤火 |
| 金币、集火或射程异常 | [Battle.command](../../src/core/battle.ts) 查看 `input`、`tick`、返回原因和 `record`。首关 `site: 2` 建 `pod` 后 180 金变 90 金，可点名 `site: 8` 的蜜晶。布阵阶段不射击 |
| 键盘与触摸选择不同 | 玩家端按 L 拿起萤火，方向键按屏幕方位换攻击塔，回车、空格或再按 L 确认，Esc 或 Tab 取消。查 `Session.aimKey` 和 `SparkDrag.navigate`。普通塔位移动查 `Session.navigate`，Q 与准星共用 [nextTarget](../../src/rendering/hit.ts)，C 取消集火 |
| 同一步越线、漏怪或奖励异常 | 在 `Battle.step` 依次比较 `updateStatuses`、[stepHero](../../src/core/hero.ts)、`fire`、`impacts`、`enemySkills`、`moveEnemies` 前后的生命、盾量、剩余路程和 `stats`。用[战斗](../../tests/battle.test.ts)、[技能](../../tests/abilities.test.ts)和[英雄测试](../../tests/hero.test.ts)固定临界步复现 |
| 读档后局面不同 | [Checkpoints.preview 和 load](../../src/storage/checkpoint.ts) 先核对解锁状态和断点原文。营地已复演且原文未变时可复用战斗，追踪仍单独读取。换局确认前查 `isCurrent`，进场加载前后查 `changedSinceLoad` |
| 局面已变，画面或提示未变 | 查 `Session.receive` 收到的事件、`frame` 的刷新条件、[Hud.update](../../src/ui/hud.ts) 的缓存键和 [Board.draw](../../src/rendering/board.ts)。调试时不要额外调用 `drain()`，它会取走待消费事件 |
| 图像空白或声音缺失 | 在网络面板检查包内资源路径和加载结果。核对 [ArtLibrary.loadScene](../../src/platform/images.ts) 的名称、图集裁片和 [Sound.unlock](../../src/audio/sound.ts) 触发手势，分别排查音量、开关和后台暂停 |

首关提示查 [nextLesson](../../src/ui/lesson.ts) 和 [FieldGuide](../../src/ui/field-guide.ts)。尚未学会点灯、未追踪奖章且进攻中有小兽或集火目标时，首次拖动或键盘瞄准按当前倍速的四分之一推进，最多 8 秒前台时间。松手或取消即结束慢放。自动拖动示范最晚到首次破晶的下一波，续玩时核对 `stats.firstClearWave`。第八波的龟群建议另查 [meadowAdvice](../../src/ui/waves.ts) 和[首关平衡模型](../balancing/model.md)。

**复现轻点示范。** 用[双桥续局样例](../../tests/browser/spark_tap.py)从第 5 波休息开始。轻点萤火应提示先留着。第 6 波有小兽后再轻点，查 `#lesson[data-tap]`。手势只演示一轮，减少动态效果时显示静态指引。点塔应打开管理栏并移动示范终点，仍有 4 枚萤火。分别检查拿起后取消、转屏、暂停和等满 2.2 秒，示范都应消失。追踪「三哨守双桥」后轻点只提示全程不点灯。取消追踪，再实际拖到 `site: 4` 松手，断点才应新增一条 `light`。

**复现英雄试招。** 在首关 3 号位（`site: 2`）建豆荚并升至二级，点名 9 号位蜜晶后开战。留着萤火到第 3 波，有小兽在场、本局未出招且未追踪时，查 [offerSkill](../../src/ui/hud.ts) 和头像的 `data-invite`。选塔、集火、拖萤火或其他教学出现时，手套应让位。点头像后冷却显示 24 秒，仍有 1 枚萤火。追踪普通挑战时不提示试招，技能仍可用。追踪炫彩时 [Session.useSkill](../../src/ui/session.ts) 拦截出招。

**核对命中。** 按[技能回归](../../tests/browser/hero_skills.py)的魔王郭路线，M14 实际命中 4 只，合计 112 伤害。AWM 对暮冠兽出招后第 1 步显示首击 40，第 13 步追击才显示合计 100。若目标已被拦下，不能补报追击。对照 `hero.last.impact` 和 `Session.showImpact`，护盾消耗与生命损失分开核算。数值只适用于对应样例。

复现时保留关卡 ID、规则版本、配置、种子、步号和同一步的操作顺序。参考[策略测试中的 replay](../../tests/strategies.test.ts)，每步先按原顺序提交该步全部命令，再 `step()`。比较最早出现差异的操作、逐波统计与终局。界面拒绝的操作不会写入 `record`，要另记原始操作和失败提示。

### 排查等图与重开

先区分[等待位置和时限](../architecture/overview.md#web-图像加载)。`npm run test:loading` 在普通 Web 构建上依次运行三组检查。营地和首塔还支持 `--engine`。装好相应浏览器后可运行 `python -B tests/browser/camp_load.py --engine firefox` 和 `python -B tests/browser/first_art.py --engine webkit`，互换引擎再跑一次。

1. [营地](../../tests/browser/camp_load.py)挂起背景图，分别等原图到达和点「重试加载」。核对转屏后新方向能独立进入，慢请求不自动重发，原地重试不刷新页面。旧图和第一次重试同时挂起时，先旋到可用方向，再旋回，应保留当前原画，收到目标图再切换。另让背景图返回 503，别页读公告后本页仍应保留「重新加载」。
2. [战场](../../tests/browser/first_art.py)挂起 `ranks.webp`。新布阵可建一级塔，取消或超时后按钮应解除忙碌，迟到不补执行。恢复已有二级塔的续局时，点「重试加载」应只补取该图，补齐前战场保持隐藏，补齐后金币、塔级与断点原文不变。
3. [重开](../../tests/browser/retained_art.py)默认挂起升级图，交替等待开波和升级，暂停后重开 6 次。Chromium 回收垃圾后，初始及第 1、3、6 次重开时 `Session`、`Battle` 应各有 1 个。回营时先保持图片挂起，再放行，两次都应各有 0 个。这组样例没有可续玩的战斗。若初始计数不符，先查[堆快照识别属性](../../tests/browser/heap_metrics.py)，不能把识别失败算成已释放。

需要增加重开次数时单跑 `python -B tests/browser/retained_art.py --dist dist --cycles 12`。观察正常加载下的长期变化可用 `npm run test:perf -- --restarts 59 --heap-summary`。首轮基线也计一次，共重开 60 次。[性能脚本](../../tests/browser/performance.py)按对象类型汇总数量和对象自身字节数，不能用总堆大小代替旧战场计数。

### 排查提前迎战与续玩

1. **入口没亮。** 在 [Battle.step](../../src/core/battle.ts) 查本局是否破过蜜晶、是否已清光、本波是否出齐。条件齐备后再过 30 步，仍有小兽且还有下一波，才可合波。两波同守期间不能接第三波。若 `canRush` 为真，再查 [Session.offerRush](../../src/ui/session.ts)，追踪任一奖章都会隐藏入口。
2. **预告和记录不符。** 点波次牌或按 V，核对 [waveActions](../../src/ui/waves.ts)。预告冻结战斗，确认「提前迎战」才在同一步按顺序记 `resume`、`rush`。若松手时本波已结束，另行确认按普通 `launch` 开波。对照[临界步测试](../../tests/rush.test.ts)，合波保留余兵和弹道，不额外发钱，仍可摘星但失去本局炫彩资格。
3. **版本不符。** 在 [Checkpoints.save](../../src/storage/checkpoint.ts) 先看 `lastRush` 再看 `hero.casts`。未出招未合波写 v1，仅出招写 v2，合波后本局始终写 v3。普通开波不升级断点。遇到旧版保留原档的提示，按[断点兼容表](saves.md#合波断点与旧版回退)核对构建提交。

### 排查挑战与快速重试

- **三哨守双桥。** 草甸已有三星、麦丘本局三星且未追踪、双桥还没通关时，[麦丘战报](../../src/ui/menu.ts)提供「三塔守桥」。打开详情再返回，金色「下一关」仍进普通关。主动挑战后，在 3 号位长按爆栗炮塔牌，核对可打 2 颗蜜晶，松手不买塔。开战后不卖塔、不点灯。追踪仍有效时，[purchaseRule](../../src/achievements/index.ts) 拦住第四座塔，仍可升级和出招。无伤却只得两星时，对照[移炮后的覆盖范围](../../tests/bridge-watch.test.ts)查漏清的蜜晶。
- **一萤守草甸。** 追踪时第 9 或 10 波首次漏怪，先用 [meadowRetryWave](../../src/achievements/index.ts) 核对[其余限制](../game-design/achievements.md#一萤守草甸如何重打最后两波)。选「重打第 9 波」时，[beforeWave](../../src/core/opening.ts) 复演到第 8 波结束的休息起点。[重试入口](../../src/main.ts)先保存 1× 断点并核对归属，写入失败可在原弹窗重试。未提供末两波重打时，若有「沿用开局」，`openingOf` 只还原首次开波前的布阵。

## 增加防御塔

先定义这座塔要解决哪类敌群。沿用已有单体、范围、减速规则时，先填写配置，再接入图像和界面。新攻击机制需要补充模拟和测试。

1. 在[类型定义](../../src/core/types.ts)的 `TOWER_IDS` 增加唯一 ID，并在 [towers.json](../../data/towers.json) 增加对应对象。`TowerKind` 和[校验器](../../src/core/validate.ts)共用这份 ID 列表。[内容表](../../src/core/content.ts)静态导入整个 JSON。
2. 填写 `name`、`role`、正数 `speed` 和三级 `ranks`。攻击塔的 `speed` 是每秒飞行的设计像素数。每级费用 `cost` 和冷却步数 `interval` 为正整数，`range` 为正，`radius` 非负，`slow` 大于等于 0 且小于 1。攻击塔 `damage` 为正整数，风车苔为 0 且 `boost` 大于 0、不超过 1。
3. 扩展技能时核对 `Rank` 和校验器的 `abilities`。当前 `pierce`、`chain` 计入首个目标，`burn` 是每秒灼伤，`relay` 是余光步数，均为对应塔种的必填正整数。在 [combat.ts](../../src/core/combat.ts) 处理选敌与弹道，在 [abilities.ts](../../src/core/abilities.ts) 处理点灯名单与风车加速，在 [battle.ts](../../src/core/battle.ts) 处理命中、状态与结算。
4. 在目标关的 `available` 中按建造栏和数字键顺序填 1 至 3 个不同 ID，至少保留一种攻击塔。现有十关均使用三槽。按 [towerArt](../../src/rendering/atlas.ts) 的约定登记三级裁片，例如 `pod`、`pod2`、`pod3`，检查 [battleArt](../../src/platform/images.ts) 返回的图集能覆盖全部等级。
5. 同步[弹道和命中特效](../../src/rendering/effects.ts)、[声音事件](../../src/audio/sound.ts)、[升级指标](../../src/ui/hud.ts)和[图鉴](../../src/ui/menu.ts)。检查工坊预览与窄屏建造栏。补测射程边界、目标提前消失、售出最后一座可清障塔、余弹、重复奖励、点灯与暂停。

例如一级豆荚连射 `damage=16`、`interval=12`。连续有目标时理论单体秒伤为 `16 × 30 ÷ 12 = 40`。升级再付 80 金后总投入 170 金，布阵期售出退 170 金，开波后售出退 `floor(170 × 0.75) = 127` 金。

## 增加怪物

怪物 ID 同时用于编队、预告、图鉴和战场图集。基础属性在内容表里定义，特殊行为在模拟里实现。

1. 扩展 `ENEMY_IDS` 和 [enemies.json](../../data/enemies.json)。提供名称 `name`、特征说明 `trait`、基础生命 `hp`、每秒路程 `speed`、击杀金币 `gold`、越线损失 `leak` 和绘制尺寸 `size`。生命和损失取正整数，金币取非负整数，速度和尺寸取正数。铆钉螺、露珠医、玻璃螯分别需要正整数 `armor`、`heal`、`shield`，特殊字段登记在校验器的 `traits`。
2. 在目标关的 `waves[].groups[]` 编入新敌人。出生生命为 `max(1, round(hp × hpScale))`。例如飞耳狐基础生命 54，倍率 1.25 时取 68。图鉴仍显示基础生命 54。仅由战斗生成的绒芽菇没有主线编队，预告也不预加其数量。
3. 在图集登记静态图和四帧动作，例如 `fox`、`fox0` 至 `fox3`。[drawEnemy](../../src/rendering/actors.ts) 按路程选帧并查找实际图集。检查编队、分裂和召援所需的图集都已加载，给[工坊柱图](../../src/editor/editor.css)添加与 ID 对应的颜色，核对预告和图鉴。
4. `trait` 只提供说明。新增精英或首领要联查 `Battle.spawn`、`hit`、`moveEnemies`、点名、配乐和[失败建议](../../src/ui/menu.ts)。途中精英暮冠兽半血后速度变为 1.5 倍。第十关月冠蛾王是唯一章末首领，半血召来四只绒芽菇，另有[章末战斗牌](../../src/ui/finale.ts)。两者均须受伤后存活才转阶段。验证首次触发、重复命中、同一步致死与越线。

## 制作并接入关卡

先写出本关要求玩家改变的一个决策，例如第二个入口迫使玩家在前后弯道之间分配火力。按[关卡工坊说明](editor.md)制作草稿、试跑和导出。试跑只修改副本，导出文件还要接入正式内容表。

1. **准备底图。** 复用已有地图时从工坊选底图。新底图先完成下文的素材登记，再用已有关卡的副本建立新 JSON，改为新的 `id`、`name` 和 `map`，随关卡一起登记后打开工坊。[工坊可选底图](../../src/editor/draft.ts)来自 `LEVELS` 中的 `map`。
2. **规划路线。** 在 1672 × 941 的世界内按入口到终点填写 `paths`，每条至少两点，相邻点不能重合。所有路线的终点必须与首条路线的守护目标重合。逐段对照原画路面，编辑折线不会改变底图。用[月莲环池](../../data/levels/08-marsh.json)检查同入口四分支，用[星灯古树](../../data/levels/10-sanctum.json)检查三入口的[横竖屏预告](../../src/ui/waves.ts)。
3. **摆放塔位和蜜晶。** `sites` 至少留一个空位。塔心相距至少 110，离每段道路中线至少 60。带障碍的位置填写 `crystal: {hp, gold}`，只允许这两个字段。保留可从空位开始逐个清障的路径。
4. **编排资源和波次。** 设置 `gold`、`hearts`、`hpScale`、`breakTicks`、`available`，填写 `theme`、`difficulty`、`objective`。倍率为正，乘以最高基础生命并取整后不能超过安全整数范围。每波要有标题和编队，关卡上限 50 波，每波计划出场合计最多 500 只。每组 `path` 为从 0 起的路线序号，`at` 是非负起始偏移，数量 `count` 和间隔 `gap` 是正整数。时间以步计。`objective` 描述目标，判星由 `Battle.finish` 执行。
5. **登记文件。** 将导出结果放到 [data/levels](../../data/levels/)，沿用补零序号与短名称，例如 `01-meadow.json`。在 [content.ts](../../src/core/content.ts) 静态导入并按文件名字典序放进 `LEVELS`。关卡 ID 唯一，标识符以字母或数字开头，后续可含下划线和短横线。更改已发布 ID 或解锁顺序前先核对[存档升级](saves.md)。
6. **登记章节节点。** [chapters.json](../../data/chapters.json) 中第一章《星灯归林》的 ID 为 `starwood`。按解锁顺序排列 `stages`，每个 `id` 对应一个关卡。保留原十关 ID 与顺序，让旧星级、成就和挑战记录能找到原关。节点 `rank` 分为普通 `normal`、精英 `elite` 和章末 `boss`。第 5 关为精英节点，第 10 关为唯一章末节点。第 1、9 关也有暮冠兽登场，仍用普通节点。
7. **核对战报。** `after` 是本关通关后的剧情句。[nextButton](../../src/ui/menu.ts) 用相邻关卡的 `available` 集合差计算换入与换出，先预告下一关首次出现的塔。图鉴的出战关次也读取 `available`，无须另填。双桥邀请时优先说明下一关换塔，其他普通节点没有新塔时先找编队中的新敌人。都没有时显示 `teaser`（如「迎战暮冠兽」），未填则用关名。用 `npm run test:campaign` 核对前一关的战报，麦丘另查双桥邀请的两个入口。

下面是首关中的一组编队。它走第一条路，计划在本波偏移 129、158、187、216、245 步生成，实际出场还要考虑种子对部分个体的一步延迟。

```json
{"kind":"fox","count":5,"at":129,"gap":29,"path":0}
```

### 验证新关

1. 运行 `npm run validate`。[配置检查](../../tools/validate.ts)按文件名逐项核对 `LEVELS`，再由[素材检查](../../tools/art.ts)核对图片和裁片。报错中的数组下标从 0 开始，工坊界面从 1 开始。
2. 校验器排除风车苔，按可用攻击塔的最大射程检查能否接力清障、每条路能否被覆盖。首波只要求至少一组能被初始金币买得起的空位防线覆盖，含买得起的升级。射程圆与路段仅相切不算覆盖。多入口要逐条试跑，确认各入口实际守得住。
3. 运行 `npm test -- tests/validation.test.ts tests/path.test.ts tests/editor.test.ts`。补充本关特殊规则的合法与非法样例。工坊单波试跑重置资源和塔位，再从头跑整关检验真实收入和节奏。
4. 在[主线策略表](../../tools/campaign-plans.ts)按关卡 ID 登记主方案、备选方案和空场对照。执行下文的主线回归。通过玩家界面检查上一关解锁、本关选择、预告、建塔、清障、点灯、续玩、胜负、重试、下一关与章末纪念画。

## 平衡分析与回归

先固定随机种子和操作，再改一个影响决策的量。用同一关、同一策略对比改动前后结果。记录首次漏怪、逐波余额、清障时刻、实际伤害和星级。

```sh
npm run balance -- --seed 10086
npm --silent run balance -- --seed 10086 --json
npm run campaign
npm test -- tests/strategies.test.ts tests/campaign.test.ts
node --import tsx tools/campaign-study.ts --level sanctum
npm run balance:pressure
npm run balance:rush
```

- [命令行入口](../../tools/balance.ts)中的晴风草甸对照使用 `meadowPlans` 和 `compareLights`。种子取 0 到 4294967295 之间的整数。`--json` 输出规则、编队预算、射程、逐波摘要和命令记录。要比较版本，分别保留对应输入和输出。
- 主线策略沿用 [strategies.ts](../../tools/strategies.ts) 定义的 `Strategy`，用 `simulate(level, plan, seed)` 跑整局。购买项 `[2, 'pod', 2]` 表示把第 3 个塔位的豆荚升到二级。前一项资金不足或塔位受阻会等待。清障可选 `early` 或 `break`，点灯使用从 1 起算的波号、波内步数偏移与从 0 起算的塔位。无操作对照使用空购买列表。
- `waveBudget` 查看本波生命、收入上限和计划末次出场。`rangeReport` 查看射程圆覆盖的实际路长。覆盖时长、理论秒伤不能代替命中结算。比较点灯时机时锁定阵容和其他指令，检查同一时间段对敌实伤，剔除蜜晶伤害。
- [首关策略回归](../../tests/strategies.test.ts)比较不同首笔投资与点灯时机。[主线工具](../../tools/campaign.ts)要求首方案三星、末方案失败，生成 `test-results/campaign.json`。[主线测试](../../tests/campaign.test.ts)另验逐步复演、全清、点灯次数、备选方案可赢且操作不同、空场失败。增减塔种或敌种时也要复核其中的数量与出场断言。
- [多种子对照](../balancing/campaign.md)比较两套打法、清障时段、点灯和单一攻击塔种。去掉 `--level sanctum` 可看全部主线，追加 `--json` 可核对每局的指令和逐波统计。上述命令直接调用战斗模拟，浏览器与设备操作单独验证。
- 调整第 1、2、7、8 关的购买顺序、清晶或合波时，先用 [pressure.ts](../../tools/pressure.ts) 在清光蜜晶后逐笔停买，查同一路线四个种子都能通关的最早购买笔数。再核对 [rush-study.ts](../../tools/rush-study.ts) 中写定的低投入笔数 `low`，对照等完波间、全清后跳过波间、能合就合。月莲环池 5→6 另看指定合波，省时只比较双方都赢的局。固定路线和输出字段见[四关对照](../balancing/rush.md)。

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

[章节地图](../../src/ui/journey.ts)横屏用 `map` 指定的 `journey`（1672 × 941），宽高比不超过 10∶11 时用 `portrait` 指定的 `journey-tall`（941 × 1672）。每个节点的 `wide` 和 `tall` 分别给出相对各自插画左上角的横、纵百分比。切换方向时更换插画和点位，不旋转章节地图。改图后分别复核节点对位、点选、解锁与星级。

进入战斗后按 `level.map` 取单关底图，沿用战场投影。第一章第 1–5 关的 `level.theme` 为「晨光森林」，第 6–10 关为「月露菌林」。该字段供工坊按地貌分组，夜间主题还控制木台、蜜晶、入口萤火虫、图集加载和[夜间配乐](../art/audio.md)。改名时联查玩家端、工坊和声音。

1. 对照 [DESIGN.md](../../DESIGN.md) 核对色彩、层级与操作。[base.css](../../src/ui/base.css) 定义公共颜色及安全区，[battle.css](../../src/ui/battle.css) 管理战场控件，[panels.css](../../src/ui/panels.css) 管理弹窗。Canvas 的射程、角色、特效及微信面板有独立绘制代码，改 CSS 后需分别核对。
2. 把已确认来源和使用范围的 PNG 放入 `art-source/`，在[素材清单](../../art-source/manifest.json)登记唯一 ID、用途、文件名、原始与发布尺寸、透明通道、压缩参数、版本、来源、状态、参考图和生成说明。ID 仅用小写字母、数字和短横线，文件名与 ID 对应。
3. 图集裁片在 [atlas.ts](../../src/rendering/atlas.ts) 按 `[图集名, 左, 上, 宽, 高]` 登记，使用 1254 × 1254 基准坐标。战场、[菜单图标](../../src/ui/icons.ts)和[工坊控件](../../src/editor/controls.ts)共用裁片。Web 战场按关取图，[工坊](../../src/editor/main.ts)载入全部登记底图和裁片引用的图集。
4. 核对时运行 `npm run validate`。重新编码前确认 FFmpeg 可用，独立备份素材原件、清单和发布图，保留目录结构。`npm run assets` 遍历整份清单，覆盖 `public/art/` 中的对应 WebP 和 `public/art/thumbs/` 中的 320 × 180 关卡缩略图。失败时还原同一批备份，重新校验。
5. 重建 Web 和受影响的宿主。[微信入口](../../src/platform/wechat/game.ts)直接导入首关 JSON，[独立打包脚本](../../tools/wechat.mjs)使用 JPEG 地形和四张 PNG 图集。首关换塔、敌人或素材时联查打包清单、加载和按钮。逐端检查透明边、裁切、落脚点、地图走线、横竖屏命中和载入失败提示。使用权与素材状态见[素材登记](../art/assets.md)。

排查缺图时，先按角色和姿态找裁片所属图集，再核对本关实际加载的清单。

| 图集 | 主要裁片 |
| --- | --- |
| `actors`、`ranks`、`tokens` | 首关三塔各级、首关小兽静态图、木台与蜜晶、栗栗静态表情、资源和菜单图标 |
| `branches`、`relays` | 棘羽矢、电萤枝、蜜蜡炉，以及风车苔、逐光盏、夜间木台与蜜晶、护盾闪光 |
| `visitors` | 其余八种小兽静态图和入口萤火虫 |
| `stride`、`springs`、`wings` | 每张四种小兽，每种四帧。绒芽菇用 `springs`，月冠蛾王用 `wings`，召援时两张都要加载 |
| `lili` | 栗栗待机、警觉、受伤和欢呼各四帧 |
| `thumbs/guardians`、`guardians-cast`、`guardians-hurt` | 四位英雄的头像与站姿、出招、受伤。魔王郭另用 `thumbs/king` 和 `thumbs/king-awm`。按 [battleLayers](../../src/platform/images.ts) 分开核对开局必需图与后续动作图 |
| `medals` | 收藏室、名片和结算使用的专用奖章，映射见[收藏室视图](../../src/collection/gallery.ts) |

## 账号、成绩与收藏

- 本机成绩和续玩查[存档说明](saves.md)。[玩家档案](../../src/player/slot.ts)将游客与各账号分开。账号同步最高星、奖章和佩戴的奖章。局中续玩、声音设置及[英雄、首礼、星露与名片框](../game-design/first-festival.md)只留在本机。登录后需主动确认才合并游客成绩。
- 成就条件见[第一章成就](../game-design/achievements.md)，界面见[收藏室](../game-design/gallery.md)。战斗规则或成就调整后，同步检查[成绩合并](../../tools/validate-save.ts)和[炫彩复算](../../tools/verify-medal.ts)，重新构建带校验器的账号服务。炫彩只接受纯塔证明，含 `hero` 或 `rush` 的本机续局不能作为云端证明。
- 普通离线构建可用游客游玩。联调前阅读[账号与存档服务](../architecture/accounts.md)、[账号服务构建](account-server.md)和[隐私请求处理](privacy.md)，使用隔离的合成账号和临时库。

## 交付前验证

0.7.2 的普通 Web、[npm 命令](../../package.json)、[工坊试跑](../../src/editor/trial.ts)和[工坊回归](../../tests/browser/editor.py)均取自 `0f6553e`。复跑新增的战报命中与图鉴数字分组检查，请包含测试提交 `1b29adb`。若要复现 0.7.1，使用同时含弱网和工坊修复的 `a52743f`。首次执行浏览器回归时，在独立 Python 环境中安装[固定版本依赖](../../tests/browser/requirements.txt)和匹配的 Chromium。

```sh
python -m pip install -r tests/browser/requirements.txt
python -m playwright install chromium
```

先执行通用检查。普通 Web 回归前运行 `npm run build`，确认脚本读取本次生成的 `dist/`。按变更选择专项，具体通过条件见[验收矩阵](../testing/acceptance.md)。

| 变更 | 运行与完成信号 |
| --- | --- |
| 通用检查 | `npm run check` 依次做类型检查、代码规范、内容和素材校验、Vitest。失败时先修复首个报错，再执行剩余检查 |
| 战斗、地图或经济 | 另跑 `npm run balance` 和受影响关卡的专项回归。首关看点灯时机，主线看两种开局与空场对照 |
| 首关与主线 | `npm run test:e2e` 检查[首关](../../tests/browser/play.py)，`npm run test:quality` 检查[预览、集火与存储故障](../../tests/browser/quality.py)。`npm run test:campaign` 重新生成策略，先跑[十关连续通关](../../tests/browser/campaign.py)，再用合成麦丘末步断点检查[双桥普通入口与挑战获章](../../tests/browser/bridge_route.py)。两段分开记录 |
| 提前迎战 | `npm run test:rush` 依次查[预告、确认和错过合波时机](../../tests/browser/rush.py)及[新版刷新续玩](../../tests/browser/rush_resume.py)。结合 `npm test -- tests/rush.test.ts tests/checkpoint.test.ts` 核对第 29、30 步边界、版本误标与原档保护。跨版本另测 |
| 首关教学与萤火 | `npm run test:lesson`、`npm run test:first` 查教学和慢放。`npm run test:spark` 先查[拖放、双倍标记和键盘](../../tests/browser/spark_drag.py)，再查轻点示范与撤销。用 `npm test -- tests/lesson.test.ts tests/prism-tracking.test.ts` 查挑战限次和保留提示。`npm run test:dock` 查切塔、开波和取消区。改落点或龟群提示时另查[瞄准测试](../../tests/spark-aim.test.ts)和[战术提示测试](../../tests/swarm-advice.test.ts) |
| 加载与操作 | 按[等图与重开](#排查等图与重开)复核 `npm run test:loading`。另用 `npm test -- tests/images.test.ts` 查共享请求、撤销和错误传递。`npm run test:keys` 查连按和弹窗焦点。`npm run test:picker`、`npm run test:placement` 查十关选塔菜单、长按预览和升级按钮 |
| 英雄与小队 | `npm run test:heroes` 先复算英雄策略，再查技能实扣、星露补存和[四人试招提示](../../tests/browser/skill_hint.py)。双桥另用唐王郭出招，确认追踪仍有效。`npm run test:festival` 查首礼与换框，`npm run test:continuity` 查[首礼换人与旧局冷却](../../tests/browser/leader_resume.py)及[跨页换人、换局、公告已读和星露延迟到账](../../tests/browser/continuity.py) |
| 成就与账号 | `npm run test:medals` 复核收藏室、追踪、[重打第 9 波](../../tests/browser/meadow_retry.py)及[写入冲突和开波误触](../../tests/browser/meadow_edges.py)。改限额时另查[购买保护](../../tests/prism-tracking.test.ts)。`npm run test:accounts` 复核本机账号服务与浏览器流程。外部部署和原生账号入口另测 |
| 跨浏览器 | 用 `python -m playwright install webkit firefox` 安装引擎后运行 `npm run test:compat`。分开检查过期营地首次点按只刷新入口、旧布阵开波不覆盖别页进度。两种引擎的触屏用例用轻触点按、鼠标拖萤火。Chromium 模拟触摸拖放另跑 `python -B tests/browser/compatibility.py --engine chromium` |
| 工坊 | `npm run test:editor` 先构建再验证[工坊](editor.md)。`fc3435f` 的 Chromium 受控帧回归已通过 1366 × 768 鼠标和 390 × 844、844 × 390、320 × 640、568 × 320、667 × 375 模拟触控。自定义试跑中 3 个「×2」都在地图内，其中 1 个为余光。取消不扣萤火，有效松手后标记清空、萤火减 1 |
| 声音与性能 | `npm run test:audio` 检查[声音](../art/audio.md)波形和通道释放，另做设备试听。`npm run test:perf` 检查首关冷启动、帧间隔与重开，密集波次另见[负载复现](../testing/load.md) |
| 独立宿主 | `npm run test:wechat` 构建首关实验包并运行宿主替身测试。[微信](../platforms/wechat.md)、[Windows](../platforms/windows.md)和[移动端](../platforms/mobile.md)分别按实际宿主检查 |
| 存档改动 | 按[存档兼容与升级](saves.md)使用合成档复核旧档、未知版本、跨标签冲突和续玩。`npm run test:shortcuts` 检查写入失败和恢复后断点的归属。战斗规则、配置或命令语义变动时先判断旧记录能否复原，无法兼容需提升续玩版本并保留原档 |

### 切换版本时选对构建

- **合波断点。** 按[验收矩阵 A57](../testing/acceptance.md#提前迎战与断点兼容)准备三个独立的普通 Web 目录，给 `rush_resume.py` 同时传入 `--dist`、`--old` 和 `--bridge`。确认旧版保留 v3 原文、兼容桥 `382fc66` 能推进并续写、切回新版能恢复双波号。脚本禁用 Service Worker。
- **旧版章末。** 先 `npm run campaign`，再运行 `python -B tests/browser/finale_migration.py <0.4.0普通网页目录> dist`。[迁移脚本](../../tests/browser/finale_migration.py)预置前九关星级，使用旧版常驻选塔栏实操第十关，检查漏王后换版、断网续玩、回退和重新升级。
- **离线缓存。** `npm run test:offline` 从当前 Web 构建[生成两份临时包](../../tests/browser/offline.py)，检查损坏更新、断网重开和回退。测真实换版流量时按[离线手册](../platforms/offline.md)给 [update_traffic.py](../../tests/browser/update_traffic.py) 传入前后两份带 `sw.js` 的站点包。

比较续玩耗时或末波换塔延迟前，先运行 `npm run campaign`。用 [spark_load.py](../../tests/browser/spark_load.py) 检查蓝伞夜径末波拖动萤火时的换塔延迟，或按[续玩取样办法](../testing/acceptance.md#性能取样)对比两版进入战场的等待时间。无画面模拟、受控帧操作、浏览器实际帧时间与真机体验分开记录。准备发布或需要恢复上一版本时，执行[发布与回退手册](../operations/release.md)。

## 修改记录

| 日期 | 版本 | 修改内容 |
| --- | --- | --- |
| 2026/12/30 | v1.7 | 配置关卡阵容后，同时复核换入、换出、新敌预告与图鉴。 |
| 2026/12/30 | v1.6 | 对齐 0.7.1 加载重试和重开计数，补充轻点示范、工坊双倍标记、命中播报与跨页换人回归。 |
| 2026/12/30 | v1.5 | 对齐 0.7.0 提前迎战、v3 断点、双桥邀请、草甸重试和英雄试招，补充四关压力对照、专项命令及换版范围。 |
| 2026/12/30 | v1.4 | 对齐 0.6.2 萤火拖放、键盘瞄准、首关提示、英雄与小队回归入口。 |
| 2026/12/30 | v1.3 | 说明关卡结算短句与新塔预告的显示顺序。 |
| 2026/12/29 | v1.2 | 说明第一章横竖屏地图点位、地貌和节点等级，补充账号、隐私、收藏与成绩复算入口。 |
| 2026/12/29 | v1.1 | 对齐主线内容登记、战斗技能、章节图集与配乐、续玩排查及分端回归命令。 |
| 2026/12/29 | v1.0 | 说明本地调试、增设塔与怪物、地图登记、关卡验证、平衡对照、主题素材和交付检查。 |
