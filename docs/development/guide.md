---
scope: "《保卫郭郭》0.10.0 本地候选版的第一章地空与物魔克制、营地与战场调试、新旧局复演、成绩同步、关卡接入、平衡和素材验证"
keywords: ["开发手册", "调试", "营地分页", "旅程", "树屋", "成长", "森林邮局", "信件已读", "森林图鉴", "加载恢复", "风羽试炼", "防御塔", "怪物", "关卡", "章节手册", "平衡", "图集", "加载重试", "战场释放", "堆快照", "存档升级", "续玩", "主线回归", "提前点名", "萤火轻点", "萤火拖放", "点灯练习", "余光", "键盘", "守灯英雄", "普攻", "命中播报", "跨页换人", "星露", "提前迎战", "合波提醒", "v3 断点", "v4 断点", "v5 断点", "来袭预告", "地空", "物抗", "魔抗", "proofVersion", "炫彩休战", "纯塔证明", "三哨守双桥", "草甸重试", "兼容桥"]
module: "开发与内容制作"
triggers: "首次接手、排查营地导航或信件分档、复现图鉴与战场加载问题、检查重开后的战场数量、增加内容或准备候选验证时"
last_updated: "2026-12-30"
---

# 《保卫郭郭》开发手册

> 版本 v1.11 | 状态 0.10.0 本地候选版 | 维护人 Project 10086 制作组 | 最后更新 2026/12/30

以下命令从仓库根运行。复现第一章先确认[关卡来源](../../src/core/content.ts)。0.10.0 新局读取 `LEVELS` 并启用地空与物魔克制，v1 至 v4 续局读取 `CLASSIC_LEVELS`。再确认是否传入守灯人、是否休战。即使关卡 ID 和种子相同，规则或英雄不同也会影响击杀、收入和下一波时刻。平台入口见[架构总览](../architecture/overview.md)，游戏规则见 [GDD](../game-design/GDD.md)，画面和操作见 [DESIGN.md](../../DESIGN.md)。

## 启动与调试

使用 Node.js 24 和 [package.json](../../package.json) 指定的 npm 11.6.0。在新工作目录中按锁文件安装依赖。Windows PowerShell 若禁用脚本入口，可将 `npm` 换成 `npm.cmd`。

```sh
npm ci
npm run dev
```

打开终端给出的本地地址。根路径进入营地，`/editor.html` 打开独立工坊。开发结束后在该终端按 Ctrl+C 停止服务。用隔离的浏览器上下文和合成存档复现，勿清除玩家数据。下文浏览器脚本先按[交付前验证](#交付前验证)准备 Python 环境和对应构建。

| 调试对象 | 从哪里进入 | 先核对什么 |
| --- | --- | --- |
| 试玩站 | `npm run build:site` 后测试 `dist-site/`，运行 `npm run test:site` | 入口目录只提供 `index-*` 脚本和样式。图鉴并入入口。站点封装独立加入同源账号和离线缓存，普通 Web 仍按需加载图鉴 |
| 普通 Web | `npm run build` 后运行 `npm run preview`，访问预览地址 | 读取 `dist/`。[loadPlayers](../../src/main.ts) 使用本地存储。没有账号通道也能以游客身份保存 |
| 临时试玩页 | `npm run build:guest` 生成 `dist-guest/` | `guest` 模式使用页内 `Map`，刷新即重置。测续玩、换版和跨页写入要用普通 Web |
| 便携离线版 | `npm run build:portable` 后双击 `dist-portable/index.html`。`npm run test:portable` 断网回归 | [独立配置](../../tools/bundled.vite.ts)将图鉴和样式随入口装入，不使用 HTTP 模块或接入账号。[存储适配](../../src/platform/portable.ts)按目录隔离断点、补领与已读状态。请保留整个目录和浏览器配置。移动文件前看[使用限制](../testing/0.9.0.md#离线便携版) |
| 关卡工坊 | 开发地址下的 `/editor.html`，或 `npm run build:editor` 生成的 `dist-editor/editor.html` | [试跑](../../src/editor/trial.ts)在副本上开波，无守灯普攻，不写玩家成绩或断点 |
| 风羽试炼 | `npm run build:lab` 后打开 `dist-lab/index.html` | [独立实验](../../experiments/affinities/main.ts)用草甸路线和六个塔位对照地空与抗性规则。没有主线存档、奖章和续玩入口 |
| 潮汐邮港 | `npm run build:tide` 后打开 `dist-tide/index.html`。`npm run test:tide` 复查三封信 | [独立规则](../game-design/chapters/tide.md)和首章共用战斗逻辑。不保存亲守、星露、星级或成就。首两封的提示按来敌和不出招结果判断，两岸急件须保留两路都能赢的解 |

### 排查营地分页与旅程

先运行 `npm run build`，再用 `npm run test:camp` 依次检查首页、旅程、信箱、小队、图鉴和图鉴恢复。脚本从当前 `dist/` 读取资源。定位单项时按下表打开对应脚本。

| 现象 | 复现与检查 |
| --- | --- |
| 返回后焦点丢失 | 按[营地用例](../../tests/browser/camp_home.py)分别从空档和满星档打开各入口。查 [show、close、clearModal](../../src/main.ts) 和 [营地样式](../../src/ui/camp-home.css)。选关、小队、图鉴和信箱打开时 `#panel[data-page]` 铺满视口，返回后原按钮应重新获得焦点。首页已重绘时按 `data-act` 找新按钮 |
| 主按钮与地图推荐不同 | 从 [titleScreen](../../src/ui/menu.ts) 查 `run`、`nextLevel` 与 [stageInfo](../../src/ui/route.ts)。首页优先续局，歇息时显示 `wave + 1`。无续局时和地图一样，先取首个未通关，再取首个未满星，全满星时「再战首领」回到末关。空档「开始守护」进[晴风草甸](../../data/levels/01-meadow.json)。实际进场还要通过 `unlocked` 的前置星级检查 |
| 地图亮线、转屏或挑战返回异常 | 单跑 `python -B tests/browser/journey_scene.py dist`。按[旅程用例](../../tests/browser/journey_scene.py)逐关核对 `.level.current`，全章两星应从第一关补星。[lightTrail](../../src/ui/journey.ts) 从已通关节点点亮至下一站。在 `bindJourney` 检查前后翻页、鼠标悬停和键盘聚焦，`.inspecting` 指向预览关，`.current` 仍指向推荐关。未解锁节点能预览，不能开局。分别查横竖屏点位和弯道，关闭「关卡挑战」应回到地图原入口 |
| 看英雄时出战人变了 | 按[树屋用例](../../tests/browser/guardhall.py)先点徐教授头像，再点「出战」。前一步只换 [守灯小队](../../src/ui/squad.ts) 的 `.roster[data-hero]`，后一步才写 `camp.hero`。再看魔王郭，滚到手册底部进[成长](../../src/ui/nobles.ts)，检查贵族、月卡、名片框和兑换码。返回应仍在魔王郭的原位置，出战者仍为徐教授。旧局已锁定英雄时另查 `run.hero.id` 和「下局出战」 |

### 核对信件与本机隔离

1. 新档点「公告」进森林邮局。先看[信件表](../../src/camp/bulletins.ts)的本期公告「飞行来袭，怎么换塔」、活动信「星冠降临」、「星灯归林指南」和三封往期信。列表不写已读，打开正文才标记这一封。公告与指南的 ID 随[包版本](../../src/version.ts)变动，往期保留原 ID。活动信进入传记或海报，再返回应保留正文和焦点。
2. 在 [PlayerSlot.readLetter](../../src/player/slot.ts) 分开检查两处存储。「星冠降临」沿用小队的 `noticeRead`，其余信件由 [NoticeBook](../../src/camp/notice-book.ts) 记录在游客的 `project10086.notices` 或账号的 `project10086.player.<id>.notices`。按[存档手册](saves.md#森林邮局的已读记录)核对换号、合并游客和注销。已读标记不传云端。
3. 用[信件回归](../../tests/browser/letters.py)在同源两页分别打开不同的信，核对未读数与已读项同步。写入失败时正文仍可阅读，提示「本次已读状态未保存」。恢复写入后在原正文点「重试保存」。核对提示收起、阅读位置不变，换信后迟到的结果只更新原信状态。临时试玩包另跑 `npm run build:guest` 和 `python -B tests/browser/letters.py --dist dist-guest --guest`，刷新后应恢复未读。

### 排查森林图鉴

**内容和返回。** 按[图鉴用例](../../tests/browser/fieldbook.py)检查玩法、防御塔、小兽、关卡、英雄五类目录。从小兽进入「月冠蛾王」，再到「星灯古树」，应定位第 10 波。换波或在「首击对照」中换关卡、塔级都不增加返回层数。逐级返回时查 [FieldBook](../../src/ui/fieldbook/index.ts) 的 `trail`、滚动位置和按钮焦点。词条与实战数值的区别见[森林图鉴](../game-design/fieldbook.md)。

**首击数值。** 对照[首击计算](../../src/ui/fieldbook/strike.ts)和[克制表](../../data/matchups.json)。切到第 6 关露珠医，棘羽矢应提示仅地，一级电萤枝的 32 点魔法威力经 30% 魔抗折算为 22 点，一级豆荚连射的 16 点物理威力不减。列表只比满血满盾、未标记的一次直击，范围和攻速另看实战。

**按需加载版首开失败。** 单跑 `python -B tests/browser/fieldbook_recovery.py --dist dist`。[恢复用例](../../tests/browser/fieldbook_recovery.py)分别拦截 `assets/fieldbook-*.js` 和 `assets/fieldbook-*.css`。首页不应主动请求这两个文件。第一次中断、第二次返回 503 后，都应能点「重新打开」。放行后核对样式、蛾王第 10 波、入口页只加载一次、经典 v4 和新局 v5 断点原文各自不变。另在等待时返回并打开信箱，迟到的成功和失败都不能覆盖信箱。定位时查 [openGuide](../../src/main.ts) 的等待节点与 [loadBook](../../src/ui/load-book.ts) 的重试条件。此用例禁用 Service Worker，离线安装另查。

### 定位战场输入与结算

**复现首枚萤火。** 在晴风草甸的木台 (636, 521) 建一级豆荚连射，点 (652, 314) 的蜜晶，开始战斗。破晶后按住底栏萤火拖到豆荚上，先拖回红圈松手，核对仍有 1 枚。再拖到豆荚上松手，核对余量归零、射速翻倍 6 秒。坐标为世界坐标，`site` 从 0 编号。

| 要查的现象 | 建议断点与预期 |
| --- | --- |
| 点战场无效或指错对象 | [main.ts](../../src/main.ts) 的 `world` 上 `pointerup` → [Session.hit](../../src/ui/session.ts) → [pickTarget](../../src/rendering/hit.ts)。起止距离超过 16 CSS 像素会忽略。若选中后立即取消，查 `ignorePointerClick` 是否拦住后续合成点击。核对画布局部坐标、旋转方向、角色重心和建造状态 |
| 塔牌有预览却没购买 | 查 `pressCard`、`previewOnly` 和 `Session.previewTower`。鼠标、笔和触屏都要在牌内短点。按住至少 340 毫秒、移动超过 16 CSS 像素、在牌外松手或按下时买不起，都不买塔 |
| 底部头像与萤火互相误触 | 对照 [hud](../../src/ui/hud.ts) 中 `.abilities` 下的 `#hero-skill`、`#wings` 与 `#spark-cancel`。查按下时的 `elementFromPoint` 和指针捕获。左上灯火数字只读，蜜晶牌 `locate` 只定位，保留原集火 |
| 萤火预览与落点不符 | 从 `#wings` 按下，移动超过 8 CSS 像素后查 [SparkDrag.move](../../src/ui/spark-drag.ts) 和 [aimSpark](../../src/rendering/spark-aim.ts)。瞄准时逐个比对 `targets` 与「×2」的 `data-boost-site`，主塔标记应避开指尖上方的萤火。松手时 `Session.releaseSpark` 按最终落点复算，有效目标只提交一次 `light`。空地、风车苔、操作栏、转屏和第二指打断均不扣萤火 |
| 金币、集火或射程异常 | [Battle.command](../../src/core/battle.ts) 查看 `input`、`tick`、返回原因和 `record`。首关 `site: 2` 建 `pod` 后 180 金变 90 金，可点名 `site: 8` 的蜜晶。布阵阶段不射击 |
| 键盘与触摸选择不同 | 玩家端按 L 拿起萤火，方向键按屏幕方位换攻击塔，回车、空格或再按 L 确认，Esc 或 Tab 取消。查 `Session.aimKey` 和 `SparkDrag.navigate`。普通塔位移动查 `Session.navigate`，Q 与准星共用 [nextTarget](../../src/rendering/hit.ts)，C 取消集火 |
| 同一步越线、漏怪或奖励异常 | 在 `Battle.step` 依次比较 `spawnEnemies`、`updateStatuses`、[stepHero、defend](../../src/core/hero.ts)、`fire`、`impacts`、`enemySkills`、`moveEnemies` 前后的生命、盾量、剩余路程和 `stats`。灯火归零先判负。用[战斗](../../tests/battle.test.ts)、[技能](../../tests/abilities.test.ts)和[守灯测试](../../tests/guardian.test.ts)固定临界步复现 |
| 读档后局面不同 | [Checkpoints.preview 和 load](../../src/storage/checkpoint.ts) 先核对解锁状态和断点原文。营地已复演且原文未变时可复用战斗，追踪仍单独读取。换局确认前查 `isCurrent`，进场加载前后查 `changedSinceLoad` |
| 局面已变，画面或提示未变 | 查 `Session.receive` 收到的事件、`frame` 的刷新条件、[Hud.update](../../src/ui/hud.ts) 的缓存键和 [Board.draw](../../src/rendering/board.ts)。调试时不要额外调用 `drain()`，它会取走待消费事件 |
| 图像空白或声音缺失 | 在网络面板检查包内资源路径和加载结果。核对 [ArtLibrary.loadScene](../../src/platform/images.ts) 的名称、图集裁片和 [Sound.unlock](../../src/audio/sound.ts) 触发手势，分别排查音量、开关和后台暂停 |

### 第一章地空与物魔克制

1. **先看阵容。** [克制表](../../data/matchups.json)按塔种分开定义能打谁和伤害类型。豆荚连射、霜铃花、电萤枝、逐光盏能打地空。爆栗炮、棘羽矢、蜜蜡炉仅地。风车苔只加速邻塔。英雄能打地空，伤害类型按英雄 ID 取值。射程足够的仅地塔仍可清蜜晶。
2. **核对同一击。** 先看出膛时的塔种和等级，再看 [Battle.impacts](../../src/core/battle.ts) 的目标、穿透、连锁或溅射名单。棘羽矢穿过飞行小兽时不占用穿透名额。塔直击先计粉笔加成，[strikePower](../../src/core/matchups.ts) 再扣护甲、按相应百分比减伤并四舍五入，基础威力大于零时最低 1 点。护盾先吸收，余量才扣血。蜜蜡炉灼伤跳过护甲，仍查魔抗。用[战斗测试](../../tests/matchup-combat.test.ts)对照换塔后的余弹、同一步分裂、首领半血和守灯人等范围弹先命中。
3. **查预告与定位。** [scouting](../../src/ui/scouting.ts) 读取预设编队，最近两波有多队时按队首入场时间排列，同时出场的并列。预置数不加分裂与召援。检查第 6 关第 3 波的露珠医。缺对空火力时点建议图的「看塔位」，`Session.inspectSite` 应定位空台并预览推荐塔牌。已有合适防线时点「查看塔」，应打开对应塔的管理栏。核对未扣金币、未改点名、未自动开波或合波。进攻时关闭预告会恢复推进，比较指令时分开看 `pause` 和 `resume`。
4. **查飞行反馈。** 对照[飞行动作](../../src/rendering/flight-art.ts)、[攻击表现](../../src/rendering/attack-art.ts)与[声音](../../src/audio/sound.ts)。缺动作图或减少动态时仍能认出飞行小兽。抗性确实降低本次伤害时才记录 `resistedAt` 和 `resistedType`，复演不补播已过的入场提示。

### 提前点名与转火

用 `npm run test:focus` 或单跑 `python -B tests/browser/advance_focus.py --dist dist --sizes 1366x768 375x812`。按[受控帧用例](../../tests/browser/advance_focus.py)另开草甸，仅在 `site: 2` 建一级豆荚，直接开波，留着蜜晶。

1. 第 22 步点第一只紫绒球。查 `Session.focusEnemy` → `Battle.apply` 的 `focus` 分支。`focus` 应指向 `id: 1`，`preselected` 变为真。再点同一只取消，用准星或 Q 重新选中。[nextTarget](../../src/rendering/hit.ts) 轮选全场活敌，先排露珠医，再按剩余路程和编号排序。
2. 第 72 步查 [Hud.update](../../src/ui/hud.ts) 的 `#target-card[data-aim="waiting"]`，卡片显示「已锁定 · 等入射程」。第 73 步应变为 `active` 和「集火中」，仍有 65 点生命。按 Q 改选射程外的第二只，第 80 步切回，第一只应剩 49 点。卡片由 [coveredByTower](../../src/core/combat.ts) 判断，普攻、风车苔和在途弹都不算塔的覆盖。
3. 塔不开火时查 `selectTarget`。每座塔自行判地空和射程，够不到点名目标时照常选敌，旧弹不改目标。小兽退出射程后仍保留点名，离场才自动解除。点卡片或按 C 可取消。射程外蜜晶会被拒绝，卖掉最后一座能打到它的塔会解除清障。边界用例见[提前点名测试](../../tests/advance-focus.test.ts)。
4. 在[蓝伞夜径与星灯古树](../../tests/browser/arsenal.py)检查飞行目标。`coveredByTower` 只判当前位置，[targetReadout](../../src/ui/target-readout.ts) 另用 [roadAhead](../../src/ui/route-coverage.ts) 检查到终点的剩余折线。后面还会入圈就继续等待。若 `data-aim="uncovered"`，分清「没有对空塔」「对空塔够不到这路」「已飞出防区」。推荐空台看一级塔能覆盖的剩余路长，塔位编号比 `site` 大 1。选塔后对照「此塔不对空」「升级后能拦」或减伤后的单发数值，不能把单发预览当成实扣生命。

### 萤火示范、练习与实战

首关提示查 [nextLesson](../../src/ui/lesson.ts) 和 [FieldGuide](../../src/ui/field-guide.ts)。尚未学会点灯、未追踪奖章且进攻中有小兽或集火目标时，首次拖动超过 8 CSS 像素或键盘瞄准按当前倍速的四分之一推进，最多 8 秒前台时间。松手、取消、暂停或转屏即结束慢放。自动拖动示范最晚到首次破晶的下一波，续玩时核对 `stats.firstClearWave`。第八波的龟群建议另查 [meadowAdvice](../../src/ui/waves.ts) 和[首关平衡模型](../balancing/model.md)。

**复现轻点示范。** 用[双桥续局样例](../../tests/browser/spark_tap.py)从第 2702 步的 v1 断点接手。第 5 波休息时轻点应提示先留着。第 6 波有小兽后再轻点，查 `#lesson[data-tap]`。手势只演示一轮，减少动态效果时显示静态指引。点塔应打开管理栏并移动示范终点，仍有 4 枚萤火。分别检查拿起后取消、转屏、暂停和等满 2.2 秒，示范都应消失。追踪「三哨守双桥」后轻点只提示全程不点灯。取消追踪，再实际拖到 `site: 4` 松手，断点才应在第 3000 步新增一条 `light`。

**检查暂停练习。** 未追踪奖章时从暂停页点「萤火怎么用」。草甸布阵期的同一入口是「新手指引」。[mountPractice](../../src/ui/spark-school.ts) 把三座示例塔交给 `lightTargets`，中间应亮三座，两端各亮两座。用[练习回归](../../tests/browser/spark_practice.py)核对鼠标、触屏及左右键加回车。练习期间实战步号、目标、萤火和断点原文应保持不变。关闭返回暂停页，「回战场跟练」才继续战斗。

**核对实战分光。** 在 [lightTargets](../../src/core/abilities.ts) 查选中塔及 410 范围内最近的两座攻击塔，等距取较小的 `site`。每座被直接点亮且加速时间延长的逐光盏，向全场最远、未亮且尚未入选的攻击塔传一次余光。按塔级延长 60、90、120 步，接收者不再转传。金色「×2」对应直连，粉色对应有 `from` 的余光。若全组都无法延长，`Battle.apply` 拒绝点灯。建塔前另查 [previewLinks](../../src/rendering/link-preview.ts)，对照[双盏五塔样例](../../tests/link-preview.test.ts)的 `direct`、`relayFrom` 与实际 `relay` 事件。

### 英雄普攻与主动出招

[Session](../../src/ui/session.ts) 新开局使用 `new Battle(level, 10086, 'current', leader)`。单测若只传 `level, seed`，就不会创建 `hero.guard`。查[英雄逻辑](../../src/core/hero.ts)时先看这个对象，再选对应样例。

| 要复现的现象 | 操作与断点 |
| --- | --- |
| 靠近终点仍未开火 | 布阵点底部头像看守灯圈。进攻中查 `defend` 的 `resting`、`guard.last.tick` 和 `GUARD_ATTACKS`。`heroTarget` 优先打终点半径 200 内的点名活敌。未点名的双生菇另查 `canCoverBuds`，塔接不住两只幼菇时普攻跳过。若补刀会让在途群攻落空，查 `waitForSplash`。剩余路程不超过 24 时，只有范围弹本步能击杀且能波及另一只同样临近终点的活敌才等。用[石窟与环池两例](../../tests/guardian-timing.test.ts)复核 |
| 第三波没提示试招 | 按[四人样例](../../tests/browser/skill_hint.py)在草甸 `site: 2` 建二级豆荚，点 `site: 8` 蜜晶后开战，不用萤火。第 640 步看点灯示范，第 1200 步查 [offerSkill](../../src/ui/hud.ts) 和 `#hero-skill[data-invite]`。本波有活敌、未出招且未追踪时可提示。选塔、集火、拖灯和其他教学优先 |
| 出招与扣血不同步 | 点底部头像或按 J。未选塔位、未预选且未瞄准时，也能点终点英雄。先查 [hitsHero](../../src/rendering/actors.ts) 是否被小兽或塔位优先命中。`castHero` 当步锁定全场目标并开始 720 步冷却，`stepHero` 下一步才结算。对照 `hero.last.impact` 与 `Session.showImpact`，分开看实扣生命和护盾。点名蜜晶时英雄另选小兽 |
| 魔王郭伤害或枪数不符 | 守灯局 M14 普攻间隔 15 步，基础威力 8，主动 AWM 单发基础 160。按[技能回归](../../tests/browser/hero_skills.py)的 `king_battle` 路线，两次狙击实扣分别为 86、160，第 13 步都不追加。无 `guard` 的旧局才交替主动使用 M14 群袭与 AWM 首击、追击。用 `king_no_chase` 检查首击拦下 33 血目标后不再追击 |

没看到 `hero` 指令时，先查 `Session.useSkill` 对休战、阶段、活敌和冷却的判断，再看模拟返回值。普攻不消耗萤火或大招，也不逐枪写 `record`。核对普攻统计用 `hero.guard.shots` 和 `hero.guard.damage`，后者含扣盾。画面与数值不一致时对照 [guardMotion](../../src/rendering/guard.ts)、[英雄瞄准](../../src/rendering/hero-aim.ts)和[英雄特效](../../src/rendering/hero-effects.ts)。

### 排查等图与重开

先区分[等待位置和时限](../architecture/overview.md#web-图像加载)。`npm run test:loading` 在普通 Web 构建上依次运行三组检查。营地和首塔还支持 `--engine`。装好相应浏览器后可运行 `python -B tests/browser/camp_load.py --engine firefox` 和 `python -B tests/browser/first_art.py --engine webkit`，互换引擎再跑一次。

1. [营地](../../tests/browser/camp_load.py)挂起背景图，分别等原图到达和点「重试加载」。核对转屏后新方向能独立进入，慢请求不自动重发，原地重试不刷新页面。旧图和第一次重试同时挂起时，先旋到可用方向，再旋回，应保留当前原画，收到目标图再切换。另让背景图返回 503，别页读公告后本页仍应保留「重新加载」。
2. [战场](../../tests/browser/first_art.py)挂起 `ranks.webp`。新布阵可建一级塔，取消或超时后按钮应解除忙碌，迟到不补执行。恢复已有二级塔的续局时，点「重试加载」应只补取该图，补齐前战场保持隐藏，补齐后金币、塔级与断点原文不变。
3. [重开](../../tests/browser/retained_art.py)默认挂起升级图，交替等待开波和升级，暂停后重开 6 次。Chromium 回收垃圾后，初始及第 1、3、6 次重开时 `Session`、`Battle` 应各有 1 个。回营时先保持图片挂起，再放行，两次都应各有 0 个。这组样例没有可续玩的战斗。若初始计数不符，先查[堆快照识别属性](../../tests/browser/heap_metrics.py)，不能把识别失败算成已释放。

需要增加重开次数时单跑 `python -B tests/browser/retained_art.py --dist dist --cycles 12`。观察正常加载下的长期变化可用 `npm run test:perf -- --restarts 59 --heap-summary`。首轮基线也计一次，共重开 60 次。[性能脚本](../../tests/browser/performance.py)按对象类型汇总数量和对象自身字节数，不能用总堆大小代替旧战场计数。

### 排查提前迎战与续玩

1. **入口没亮。** 在 [Battle.step](../../src/core/battle.ts) 查 `allowsRush`。本局破过蜜晶、已清光、还有下一波且本波未与前波合并时，等本波出齐，记下 `rushAt = tick + 30`。到期仍有小兽才可合波。若 `canRush` 为真，再查 [Session.offerRush](../../src/ui/session.ts)，追踪任一奖章都会隐藏入口。
2. **没收到提醒。** 清晶后、合波时机到来前点波次牌或按 V。查 `Session.canSetReminder`，教学中不能新设提醒。点「能合波时提醒我」后，从 [rush-alert](../../src/main.ts) 跟到 `Session.frame`。只在本波、页面有焦点且没有按住按钮、点地图或拖灯等操作时，逐步检查机会并暂停预告。用[遗迹第 8 波](../../tests/browser/rush_reminder.py)检查 2× 一帧跨过窗口，第 6 波检查机会未出现。提醒可取消，换波、追踪、重开或重载后不保留。
3. **预告和记录不符。** 核对 [waveActions](../../src/ui/waves.ts)。提醒只打开预告。确认「提前迎战」才由 `Session.rush` 在同一步依次记 `resume`、`rush`。若松手时已进入歇息，确认开波走 `launch`，包括「趁亮开波」。对照[临界步测试](../../tests/rush.test.ts)，合波保留余兵、目标、弹道、加速和英雄冷却，不额外发钱，不能再叠第三波。

**定位断点差异。** 从 `Session.send`、`saveRun` 跟到 [Checkpoints.save](../../src/storage/checkpoint.ts)。只写进攻和歇息中的战斗，包括两阶段的暂停。新局进入布阵还不会替换上一局。按以下顺序检查第一次成功写入的 `run`。

| 战斗状态 | 应写入的版本 | 复演时检查 |
| --- | --- | --- |
| 正式关 `level.affinities === true` | v5，`guardian` 为英雄 ID 或 `null` | Web 新局开波就写 v5。无守灯也要显式写 `null`，休战、合波、预选都不改变规则 |
| 经典局有 `hero.guard` | v4，`guardian` 是 `guo`、`xu`、`wei` 或 `king` | 按原守灯人复演。休战、未出手、放大招或合波都保持 v4 |
| 经典局无 `hero.guard`，但 `preselected` 为真 | v4，`guardian: null` | 旧局曾在所有攻击塔射程外点名活敌，即使已取消也保留标记。复演仍无普攻，不能含 `guard` |
| 经典局既无守灯也无预选 | 有 `lastRush` 写 v3，否则有 `hero.casts` 写 v2，其余写 v1 | 仅看预告或普通开波不升级。旧格式混入射程外预选会拒读 |

在 `restore`、`replay` 处固定关卡 ID、配置、版本、守灯人、种子和步号。每步先按原顺序提交该步成功命令，再 `step()`。保存步当步的命令也要执行，暂停档原步继续。比较最早分歧处的 `record` 与局面，另记被拒操作及原因。读取失败先核对[版本和兼容包](saves.md#合波断点与旧版回退)，保留原文。

**定位换人差异。** [play](../../src/main.ts) 优先取复演出的 `hero.id`。首次普攻或成功放大招才锁定本局英雄，此后换人只影响下局。尚未参战时由当前小队接手，守灯局同步更新 `guard.leader`。用[守灯续局样例](../../tests/browser/guard_resume.py)空塔开草甸，魔王郭带队并预选第一只紫绒球。第 400 至 402 步生命从 65 降至 57，保存后应只有 `launch`、`focus`、`pause`。改选唐王郭，旧局仍由魔王郭继续。

### 排查挑战与快速重试

- **三哨守双桥。** 草甸已有三星、麦丘本局三星且未追踪、双桥还没通关时，[麦丘战报](../../src/ui/menu.ts)提供「三哨守双桥」月辉挑战。打开详情再返回，金色「下一关」仍进普通关。主动挑战后，在 3 号位长按爆栗炮塔牌，核对可打 2 颗蜜晶，松手不买塔。开战后不卖塔、不点灯。追踪仍有效时，[purchaseRule](../../src/achievements/index.ts) 拦住第四座塔，仍可升级和出招。无伤却只得两星时，对照[移炮后的覆盖范围](../../tests/bridge-watch.test.ts)查漏清的蜜晶。
- **炫彩休战。** 查 `Session.trackMedal` → `syncGuard`。守灯局切入或退出炫彩时，暂停中也能记 `guard` 改变 `resting`，不推进步号。续玩时以 `run` 复演出的休战状态为准，`watch` 丢失也不能让英雄误开火。普通追踪仍可普攻和出招。若追踪后立即显示失去资格，在 [medalStatus](../../src/achievements/index.ts) 看 `lastRush`、`hero.casts` 和 `hero.guard.shots`。任一已发生都无法补回本局炫彩，星级和普通奖章照常判定。
- **一萤守草甸。** 追踪时第 9 或 10 波首次漏怪，用 [meadowRetryWave](../../src/achievements/index.ts) 核对[其余限制](../game-design/achievements.md#一萤守草甸如何重打最后两波)。选「重打第 9 波」时，[beforeWave](../../src/core/opening.ts) 按原局规则复演到第 8 波结束的休息起点，停在同一步的手动开波之前。[重试入口](../../src/main.ts)复核资格，守灯局必要时补休战，保存 1× 断点并核对归属。写入失败可原地重试。「沿用开局」则由 `openingOf` 按当前小队新开守灯局，按当前关卡重做首次开波前的建造、升级和出售。有旧塔已离开本关或任何一笔操作失败时，整套开局不可沿用。

## 增加防御塔

先定义这座塔要解决哪类敌群。沿用已有单体、范围、减速规则时，先填写配置，再接入图像和界面。新攻击机制需要补充模拟和测试。

1. 在[类型定义](../../src/core/types.ts)的 `TOWER_IDS` 增加唯一 ID，并在 [towers.json](../../data/towers.json) 增加对应对象。`TowerKind` 和[校验器](../../src/core/validate.ts)共用这份 ID 列表。[内容表](../../src/core/content.ts)静态导入整个 JSON。 在[克制表](../../data/matchups.json)同步登记 `damage` 和 `targets`。攻击塔用 `physical` 或 `magic`，目标取 `both` 或 `ground`。风车苔固定为 `support` 与 `none`。
2. 填写 `name`、`role`、正数 `speed` 和三级 `ranks`。攻击塔的 `speed` 是每秒飞行的设计像素数。每级费用 `cost` 和冷却步数 `interval` 为正整数，`range` 为正，`radius` 非负，`slow` 大于等于 0 且小于 1。攻击塔 `damage` 为正整数，风车苔为 0 且 `boost` 大于 0、不超过 1。
3. 扩展技能时核对 `Rank` 和校验器的 `abilities`。当前 `pierce`、`chain` 计入首个目标，`burn` 是每秒灼伤，`relay` 是余光步数，均为对应塔种的必填正整数。在 [combat.ts](../../src/core/combat.ts) 处理选敌与弹道，在 [abilities.ts](../../src/core/abilities.ts) 处理点灯名单与风车加速，在 [battle.ts](../../src/core/battle.ts) 处理命中、状态与结算。
4. 在目标关的 `available` 中按建造栏和数字键顺序填 1 至 3 个不同 ID，至少保留一种攻击塔。现有十关均使用三槽。按 [towerArt](../../src/rendering/atlas.ts) 的约定登记三级裁片，例如 `pod`、`pod2`、`pod3`，检查 [battleArt](../../src/platform/images.ts) 返回的图集能覆盖全部等级。
5. 同步[弹道和命中特效](../../src/rendering/effects.ts)、[声音事件](../../src/audio/sound.ts)、[升级指标](../../src/ui/hud.ts)和[图鉴反制建议](../../src/ui/fieldbook/counters.ts)。用[首击对照](../../src/ui/fieldbook/hits.ts)核对三档直击的目标层、扣甲、抗性减伤、削盾与扣血。检查工坊预览与窄屏建造栏。补测射程边界、目标提前消失、售出最后一座可清障塔、余弹、重复奖励、点灯与暂停。范围弹还要核对 `waitForSplash`，改变爆炸半径也可能改变英雄补刀的时机。

例如一级豆荚连射 `damage=16`、`interval=12`。连续有目标时理论单体秒伤为 `16 × 30 ÷ 12 = 40`。升级再付 80 金后总投入 170 金，布阵期售出退 170 金，开波后售出退 `floor(170 × 0.75) = 127` 金。

## 增加怪物

怪物 ID 同时用于编队、预告、图鉴和战场图集。基础属性在内容表里定义，特殊行为在模拟里实现。

1. 扩展 `ENEMY_IDS` 和 [enemies.json](../../data/enemies.json)。提供名称 `name`、特征说明 `trait`、基础生命 `hp`、每秒路程 `speed`、击杀金币 `gold`、越线损失 `leak` 和绘制尺寸 `size`。生命和损失取正整数，金币取非负整数，速度和尺寸取正数。铆钉螺、露珠医、玻璃螯分别需要正整数 `armor`、`heal`、`shield`，特殊字段登记在校验器的 `traits`。 在[克制表](../../data/matchups.json)登记 `layer` 为 `ground` 或 `air`，`physical`、`magic` 均为 0 至 90 的整数百分比，可选 `hp` 只替换启用克制时的基础生命。
2. 在目标关的 `waves[].groups[]` 编入新敌人。[enemyHealth](../../src/core/matchups.ts) 先选基础生命，再算 `max(1, round(基础生命 × hpScale))`。岩甲龟新局取 248，经典局仍取 310。图鉴跨关首击对照按新局基础生命，[关卡波次页](../../src/ui/fieldbook/battlefield.ts)按本关倍率计算。分裂或召援产生的绒芽菇由 [encounters](../../src/ui/fieldbook/stages.ts) 标出可能出现的波次，预告不预加其数量。
3. 在图集登记静态图和四帧动作，例如 `fox`、`fox0` 至 `fox3`。[drawEnemy](../../src/rendering/actors.ts) 按路程选帧并查找实际图集。检查编队、分裂和召援所需的图集都已加载，给[工坊柱图](../../src/editor/editor.css)添加与 ID 对应的颜色，核对预告和图鉴。
4. `trait` 只提供说明。新增精英或首领要联查 [isBoss](../../src/core/types.ts)、`Battle.spawn`、`hit`、`moveEnemies`、英雄控制效果、点名、配乐和[失败建议](../../src/ui/menu.ts)。途中精英暮冠兽半血后速度变为 1.5 倍。第十关月冠蛾王是唯一章末首领，半血召来四只绒芽菇，另有[章末战斗牌](../../src/ui/finale.ts)。两者均须受伤后存活才转阶段。验证首次触发、重复命中、同一步致死与越线。

## 制作并接入关卡

先写出本关要求玩家改变的一个决策，例如第二个入口迫使玩家在前后弯道之间分配火力。按[关卡工坊说明](editor.md)制作草稿、试跑和导出。试跑只修改副本，导出文件还要接入正式内容表。

1. **准备底图。** 复用已有地图时从工坊选底图。新底图先完成下文的素材登记，再用已有关卡的副本建立新 JSON，改为新的 `id`、`name` 和 `map`，随关卡一起登记后打开工坊。[工坊可选底图](../../src/editor/draft.ts)来自 `LEVELS` 中的 `map`。
2. **规划路线。** 在 1672 × 941 的世界内按入口到终点填写 `paths`，每条至少两点，相邻点不能重合。所有路线的终点必须与首条路线的守护目标重合。逐段对照原画路面，编辑折线不会改变底图。用[月莲环池](../../data/levels/08-marsh.json)检查同入口四分支，用[星灯古树](../../data/levels/10-sanctum.json)检查三入口的[横竖屏预告](../../src/ui/waves.ts)。
3. **摆放塔位和蜜晶。** `sites` 至少留一个空位。塔心相距至少 110，离每段道路中线至少 60。带障碍的位置填写 `crystal: {hp, gold}`，只允许这两个字段。保留可从空位开始逐个清障的路径。
4. **编排资源和波次。** 第一章正式关设 `affinities: true`。再设置 `gold`、`hearts`、`hpScale`、`breakTicks`、`available`，填写 `theme`、`difficulty`、`objective`。倍率为正，乘以最高基础生命并取整后不能超过安全整数范围。每波要有标题和编队，关卡上限 50 波，每波计划出场合计最多 500 只。每组 `path` 为从 0 起的路线序号，`at` 是非负起始偏移，数量 `count` 和间隔 `gap` 是正整数。时间以步计。`objective` 描述目标，判星由 `Battle.finish` 执行。
5. **登记文件。** 将导出结果放到 [data/levels](../../data/levels/)，沿用补零序号与短名称，例如 `01-meadow.json`。在 [content.ts](../../src/core/content.ts) 静态导入并按文件名字典序放进 `LEVELS`。关卡 ID 唯一，标识符以字母或数字开头，后续可含下划线和短横线。更改已发布 ID 或解锁顺序前先核对[存档升级](saves.md)。 `chapterIndex` 按登记对象识别关卡。经典关卡与新关保持相同 ID 和顺序，不能把同名工坊草稿当作可续玩的正式关。
6. **登记章节节点。** [chapters.json](../../data/chapters.json) 中第一章《星灯归林》的 ID 为 `starwood`。按解锁顺序排列 `stages`，每个 `id` 对应一个关卡。保留原十关 ID 与顺序，让旧星级、成就和挑战记录能找到原关。节点 `rank` 分为普通 `normal`、精英 `elite` 和章末 `boss`。第 5 关为精英节点，第 10 关为唯一章末节点。第 1、9 关也有暮冠兽登场，仍用普通节点。
7. **核对战报。** `after` 是本关通关后的剧情句。[nextButton](../../src/ui/menu.ts) 用相邻关卡的 `available` 集合差计算换入与换出，先预告下一关首次出现的塔。图鉴的出战关次也读取 `available`，无须另填。双桥邀请时优先说明下一关换塔，其他普通节点没有新塔时先找编队中的新敌人。都没有时显示 `teaser`（如「迎战暮冠兽」），未填则用关名。用 `npm run test:campaign` 核对前一关的战报，麦丘另查双桥邀请的两个入口。

下面是首关中的一组编队。它走第一条路，排程偏移依次为 129、158、187、216、245。对照 `Battle.launch` 和 `spawnEnemies` 时，注意排程零点是开波后的下一步，首只出现在 `launchedAt + 130`。种子还会让部分后续个体晚一步。

```json
{"kind":"fox","count":5,"at":129,"gap":29,"path":0}
```

### 验证新关

1. 运行 `npm run validate`。[配置检查](../../tools/validate.ts)先查 `validateMatchups` 的塔、小兽和英雄登记，再查正式关开关、经典关卡数量与顺序，按文件名逐项核对 `LEVELS`，再由[素材检查](../../tools/art.ts)核对图片和裁片。报错中的数组下标从 0 开始，工坊界面从 1 开始。
2. 校验器排除风车苔，按可用攻击塔的最大射程检查能否接力清障、每条路能否被覆盖。首波只要求至少一组能被初始金币买得起的空位防线覆盖，含买得起的升级。射程圆与路段仅相切不算覆盖。启用克制后，凡有飞行编队的路线，还须存在至少一座可达塔位，能用本关对空塔的某一级覆盖来路。这个检查不保证飞行波到来时买得起该塔或已经清出塔位。多入口要逐条试跑，确认各入口实际守得住。
3. 运行 `npm test -- tests/validation.test.ts tests/path.test.ts tests/editor.test.ts tests/chapter.test.ts`。补充本关特殊规则的合法与非法样例。工坊单波试跑重置资源和塔位，再从头跑整关检验真实收入和节奏。
4. 在[主线策略表](../../tools/campaign-plans.ts)按关卡 ID 登记主方案、备选方案和空场对照。执行下文的主线回归。通过玩家界面检查上一关解锁、本关选择、预告、建塔、清障、点灯、续玩、胜负、重试、下一关与章末纪念画。

### 更新章节手册和实测数据

当前只实装[第一章《星灯归林》](../game-design/chapters/README.md)。横竖屏点位都要严格落在 0 与 100 之间。[validateChapters](../../src/core/validate.ts) 按所有章节展开后的顺序核对 `LEVELS`。精英节点要安排暮冠兽，每章仅末关标 `boss`，并要求末波恰好一只越线足以扣光灯火的月冠蛾王。拟采用其他首领时要连同这条校验、战报和奖章条件一起设计。[后三章](../game-design/chapters/worlds.md)仍为讨论稿。

```sh
npm test -- tests/chapter.test.ts tests/chapter-review.test.ts
npm run chapters
npm run balance:chapters
```

- **核对离线手册。** [readBook](../../tools/chapter-review/book.ts) 读 `chapters[0]`、主线编队、关卡缩略图及四份评审题。[生成器](../../tools/chapter-review/build.ts)写入 `outputs/chapters/index.html`。改关卡后检查 `highlights` 的关卡 ID、选中波次与说明，改题后检查连续编号和 `proposals[].picks`。应有 10 关、87 波、40 组共 1000 问。选题在刷新前导出 Markdown。题数只代表可选问题。
- **核对模拟。** [chapter-study.ts](../../tools/chapter-study.ts) 用种子 10086 和唐王郭守灯，不放主动技。到 `test-results/chapter-study/study.json` 查 `total`、`stages`。首章共 18 条路线、15 个入口，环池四路共用一个起点。`planned` 仅算预置编队，`buds` 另计战斗分裂和召援。手册从编队取新敌，模拟的 `first` 则记录实际出场。
- **定位章末差异。** 先比对 `finale.start` 的前九波局面，再接上 `trials[].record`。唐王郭主案有八座满级塔，末波分别测不点灯、第 8 秒单灯、第 14 秒单灯和主案双灯。两组单灯都点 3 号炮，分别对应末波偏移 240、420 步。沿 `mothEvents` 查召援步和坐标，在同一 `shotWindow`（末波第 421 至 540 步）分开比较 `shots` 开火数与 `mothHits` 命中蛾王数。四座受光塔合计应分别命中 6 次和 33 次，爆栗炮本身只能打地面。判读见[十关实测](../game-design/chapters/field-report.md)。

两条生成命令各自覆盖同名输出。需要前后对照时先另存旧结果。改章时还要检查 [stageSelect](../../src/ui/journey.ts) 取推荐关所在章节的逻辑、`landmarks` 的敌人和塔种、横竖屏的 `bends` 段数和坐标、[图鉴战术提示](../../src/ui/fieldbook/stages.ts)、[第一章固定星数范围](../../src/achievements/index.ts)、[单章测试](../../tests/chapter.test.ts)和[存档扩章检查](saves.md#增加新版本或调整关卡)。

## 平衡分析与回归

先固定随机种子和操作，再改一个影响决策的量。用同一关、同一策略对比改动前后结果。记录首次漏怪、逐波余额、清障时刻、实际伤害和星级。

```sh
npm run balance -- --seed 10086
npm --silent run balance -- --seed 10086 --json
npm run balance:lesson
npm run campaign
npm test -- tests/strategies.test.ts tests/campaign.test.ts
node --import tsx tools/campaign-study.ts --level sanctum
npm run balance:pressure
npm run balance:rush
npm run balance:heroes
npm run balance:guardians
npm run balance:guardians:extended
```

- [命令行入口](../../tools/balance.ts)中的晴风草甸对照使用 `meadowPlans` 和 `compareLights`。种子取 0 到 4294967295 之间的整数。`--json` 输出规则、编队预算、射程、逐波摘要和命令记录。要比较版本，分别保留对应输入和输出。
- [首灯对照](../../tools/lesson-balance.ts)把首波点灯、保留和跳过清障写入 `test-results/lesson-balance.json`。主线策略沿用 [strategies.ts](../../tools/strategies.ts) 定义的 `Strategy`，`simulate(level, plan, seed)` 跑纯塔局。购买项 `[2, 'pod', 2]` 表示把第 3 个塔位的豆荚升到二级。前一项资金不足或塔位受阻会等待。清障可选 `early` 或 `break`，点灯使用从 1 起算的波号、波内步数偏移与从 0 起算的塔位。空场对照只开波。
- `waveBudget` 查看本波生命、收入上限和计划末次出场。`rangeReport` 查看射程圆覆盖的实际路长。覆盖时长、理论秒伤不能代替命中结算。比较点灯时机时锁定阵容和其他指令，检查同一时间段对敌实伤，剔除蜜晶伤害。
- [首关策略回归](../../tests/strategies.test.ts)比较不同首笔投资与点灯时机。[主线工具](../../tools/campaign.ts)要求首方案三星、末方案失败，生成 `test-results/campaign.json`。[主线测试](../../tests/campaign.test.ts)另验逐步复演、全清、点灯次数、备选方案可赢且操作不同、空场失败。增减塔种或敌种时也要复核其中的数量与出场断言。
- [多种子对照](../balancing/campaign.md)比较两套打法、清障时段、点灯和单一攻击塔种。去掉 `--level sanctum` 可看全部主线，追加 `--json` 可核对每局的指令和逐波统计。上述命令直接调用战斗模拟，浏览器与设备操作单独验证。
- 调整第 1、2、7、8 关的购买顺序、清晶或合波时，先用 [pressure.ts](../../tools/pressure.ts) 在清光蜜晶后逐笔停买，查同一路线四个种子都能通关的最早购买笔数。再核对 [rush-study.ts](../../tools/rush-study.ts) 中写定的低投入笔数 `low`，对照等完波间、全清后跳过波间、能合就合。月莲环池 5→6 另看指定合波，省时只比较双方都赢的局。固定路线和输出字段见[四关对照](../balancing/rush.md)。
- [英雄策略](../../tools/hero-balance.ts)写入 `test-results/hero-balance.json`，供技能浏览器回归读取。[守灯对照](../../tools/guardian-study.ts)在 `test-results/balancing/` 下分别写入 `guardian-study.json` 和 `guardian-extended.json`。主样本用 `runs` 比较纯塔、仅普攻、普攻加技能，`timing` 查草甸施放步，`prism` 查休战正反例。扩展样本只看第 8、10 关。按同关、同策略、同种子配对，核对首次漏怪和剩余灯火，不能把[固定策略结果](../balancing/guardians.md)当作玩家胜率。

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

**改展示名时保留技术标识。** 网页标题和预载查 [index.html](../../index.html)，营地替代文字查 [titleScreen](../../src/ui/menu.ts)。现用「保卫郭郭」字标沿用 `title`，由 [title.png](../../art-source/title.png) 的 1983 × 793 透明原件缩至 [title.webp](../../public/art/title.webp) 的 1240 × 496。首页[展示横幅](../showcase/guoguo.webp)只供文档使用。原有素材来源、历史验证记录、`project-10086` 包名、`project10086.*` 存储键、`app.project10086.sprout` 宿主标识及 [window.yadengAccount](../../src/player/client.ts) 接口均保留。

[章节地图](../../src/ui/journey.ts)横屏用 `map` 指定的 `journey`（1672 × 941），宽高比不超过 10∶11 时用 `portrait` 指定的 `journey-tall`（941 × 1672）。每个节点的 `wide` 和 `tall` 分别给出相对各自插画左上角的横、纵百分比。切换方向时更换插画和点位，不旋转章节地图。改图后分别复核节点对位、点选、解锁与星级。

进入战斗后按 `level.map` 取单关底图，沿用战场投影。第一章第 1–5 关的 `level.theme` 为「晨光森林」，第 6–10 关为「月露菌林」。该字段供工坊按地貌分组，夜间主题还控制木台、蜜晶、入口萤火虫、图集加载和[夜间配乐](../art/audio.md)。改名时联查玩家端、工坊和声音。

1. 对照 [DESIGN.md](../../DESIGN.md) 核对色彩、层级与操作。[base.css](../../src/ui/base.css) 定义公共颜色及安全区，[battle.css](../../src/ui/battle.css) 管理战场控件，[panels.css](../../src/ui/panels.css) 管理弹窗。Canvas 的射程、角色、特效及微信面板有独立绘制代码，改 CSS 后需分别核对。
2. 把已确认来源和使用范围的 PNG 放入 `art-source/`，在[素材清单](../../art-source/manifest.json)登记唯一 ID、用途、文件名、原始与发布尺寸、透明通道、压缩参数、版本、来源、状态、参考图和生成说明。ID 仅用小写字母、数字和短横线，文件名与 ID 对应。
3. 图集裁片在 [atlas.ts](../../src/rendering/atlas.ts) 按 `[图集名, 左, 上, 宽, 高]` 登记，使用 1254 × 1254 基准坐标。战场、[菜单图标](../../src/ui/icons.ts)和[工坊控件](../../src/editor/controls.ts)共用裁片。Web 战场按关取图，[工坊](../../src/editor/main.ts)载入全部登记底图和裁片引用的图集。
4. 校验现有文件用 `npm run validate`。需要重编码时先确认 FFmpeg 支持 `libwebp`，独立备份原件、清单与发布图并保留目录结构。`npm run assets` 让 [art.ts](../../tools/art.ts) 遍历整份清单，覆盖对应 WebP 和缩略图。当前有 35 项原图，`public/art/thumbs/` 下另有十张 320 × 180 地图和 `guardians`、`medals`、`king`、`king-awm`、`medal-lamp` 五张透明小图。最后一张从 `frames.medalLamp` 裁出。失败时按同一批备份恢复，重跑校验。
5. 重建 Web 和受影响的宿主。[微信入口](../../src/platform/wechat/game.ts)直接导入首关 JSON，使用无守灯普攻的 `new Battle(level)`。[独立打包脚本](../../tools/wechat.mjs)从原图生成 JPEG 地形及 `actors`、`ranks`、`stride`、`tokens` 四张 PNG。首关换塔、敌人或素材时联查打包清单、加载和按钮。逐端检查透明边、裁切、落脚点、地图走线、横竖屏命中和载入失败提示。使用权与素材状态见[素材登记](../art/assets.md)。

排查缺图时，在 [play](../../src/main.ts) 查看 [battleLayers](../../src/platform/images.ts) 返回值。新布阵先等 `opening`，升级或开战还要等 `ranks`。续局与沿用开局先等 `required`。战场可见后才逐张补 `motion`，动作未到先画站姿。新增姿态时核对 `battleArt` 中按塔种、编队和召援补图的分支。

| 图集 | 主要裁片 |
| --- | --- |
| `actors`、`ranks`、`tokens` | 首关三塔各级、首关小兽静态图、木台与蜜晶、栗栗静态表情、资源和菜单图标 |
| `branches`、`relays` | 棘羽矢、电萤枝、蜜蜡炉，以及风车苔、逐光盏、夜间木台与蜜晶、护盾闪光 |
| `visitors` | 其余八种小兽静态图和入口萤火虫 |
| `stride`、`springs`、`wings` | 每张四种小兽，每种四帧。绒芽菇用 `springs`，月冠蛾王用 `wings`，召援时两张都要加载 |
| `lili` | 栗栗待机、警觉、受伤和欢呼各四帧。普通 Web 战场不预读这张图 |
| `thumbs/guardians`、`guardians-cast`、`guardians-hurt` | 英雄头像与站姿、攻击、受伤。魔王郭另取 `thumbs/king` 和 `thumbs/king-awm`。前者用于旧局群袭跳射，后者用于架镜。普攻姿态查 [drawGuardPose](../../src/rendering/guard.ts) |
| `thumbs/medal-lamp`、`thumbs/medals`、`medals` | 营地单枚萤灯，名片、地图挑战与战报小图，收藏室高清奖章。核对 [badge](../../src/collection/gallery.ts) 的 `thumbnail` 参数和[分层加载用例](../../tests/browser/medal_loading.py) |

## 账号、成绩与收藏

[PlayerSlot](../../src/player/slot.ts) 隔离游客和各账号。先按[档案键表](saves.md#先确认正在使用哪份档案)确认当前玩家。账号同步最高星、奖章与佩戴状态，合并游客成绩要主动确认。局中续玩、追踪、声音、教学、[信件已读](#核对信件与本机隔离)及[小队权益](../game-design/first-festival.md)只留在本机。联调使用隔离的合成账号和临时库，见[账号服务构建](account-server.md)与[隐私请求处理](privacy.md)。

| 现象 | 从哪里查 |
| --- | --- |
| 达成目标却未得章 | 先在 [evaluateAchievements](../../src/achievements/index.ts) 对照本局终态、逐关最高星和[成就条件](../game-design/achievements.md)，再查 [Album.award](../../src/player/album.ts)。旧星级只能补推旅程。对照[收藏室](../game-design/gallery.md)区分本局达标、首次获得和已佩戴 |
| 本机炫彩未同步 | 先看[服务回包](../architecture/accounts.md#炫彩证明与普通成绩分开处理)的 `proofVersion`。仅数值 `5` 能接收新证明。未声明时先同步普通成绩与经典证明，新证明留在本机。若服务支持该证明，再查 [towerRecord](../../src/player/proof.ts) 是否排除了普攻、出招、合波，是否延后预选到塔能命中目标时，以及纯塔局是否同一步、同星获胜。更改模拟后分别核对经典与新局[复算](../../tools/verify-medal.ts)和[合并](../../tools/validate-save.ts)。`npm run build:accounts` 只生成本地服务产物 |
| 星露未到或下一局没写断点 | [Victory.save](../../src/player/victory.ts) 按获胜时刻和本局英雄排队写小队奖励。分开查 `Victory.win` 与 `slot.pendingWin`。两者都已处理完才能清本局断点。上一局星级或奖章待写时，下一局会延后存档，补存后看 `Session.saveDeferredRun`。小队奖励还在排队时，先看 `pendingRewards.*` 是否为上一胜局留下独立记录。它写失败时本页暂不替换断点，见[新局切号回归](../../tests/browser/reward_next_run.py)。用[补存回归](../../tests/browser/payout_recovery.py)核对重试不重复发奖 |

## 交付前验证

按 [package.json](../../package.json) 选择命令。首次执行浏览器回归时，在独立 Python 环境中安装[固定版本依赖](../../tests/browser/requirements.txt)和匹配的 Chromium。通用检查、普通 Web 构建与浏览器回归分开记录。

```sh
python -m pip install -r tests/browser/requirements.txt
python -m playwright install chromium
npm run check
npm run build
npm run test:e2e
```

确认普通 Web 脚本读取本次生成的 `dist/`。`test:campaign`、`test:first` 和 `test:placement` 都先运行 `campaign`，依次执行以免同时覆盖 `test-results/campaign.json`。含多步的命令在首个失败处停止，后续步骤单列未测。按变更选择专项，验收边界见[验收矩阵](../testing/acceptance.md)。

**把构建与测试脚本版本一起记录。** 以下两条是新旧行为的分界。

- [cloud_payout.py](../../tests/browser/cloud_payout.py) 的 `snapshot` 在新局检查守灯人。麦丘样例应在第 120 步保存 2×、v5、`guardian: "guo"`。
- [resting_field.py](../../tests/browser/resting_field.py) 的 `gesture` 区分长按和购买。长按豆荚塔牌应保留 180 金，再短点购买才剩 90 金。`--baseline` 只用于 0.7.2 对照。

| 变更 | 运行与完成信号 |
| --- | --- |
| 通用检查 | `npm run check` 依次做类型检查、代码规范、内容和素材校验、Vitest。失败时先修复首个报错，再执行剩余检查 |
| 营地分页 | `npm run test:camp` 依次核对[首页和旅程](#排查营地分页与旅程)、森林邮局、守灯小队与成长、[图鉴和恢复](#排查森林图鉴)。`npm test -- tests/chapter.test.ts tests/bulletins.test.ts tests/notice-book.test.ts tests/player.test.ts tests/fieldbook.test.ts` 核对推荐关次、信件 ID、跨页和分档、图鉴编队与首击 |
| 战斗、地图或经济 | 另跑 `npm run balance` 和受影响关卡的[平衡对照](#平衡分析与回归)。`npm run test:journey` 查[章节地图和挑战入口](../../tests/browser/journey.py)，`npm run test:finale` 查[蛾王召援、续玩、漏王落败和沿用开局](../../tests/browser/finale.py) |
| 逐光盏余光 | `npm run balance:relay` 用[末波对照](../../tools/relay-study.ts)区分开火、实扣与胜负。`npm run test:relay` 已含上述命令，再用[星灯古树三种落点](../../tests/browser/relay.py)检查第 6734 步（末波第 15 秒）的拖动、直连与余光。对照办法见[逐光盏实战](../game-design/chapters/relay.md) |
| 克制、来路与点名 | `npm test -- tests/matchup-combat.test.ts tests/scouting.test.ts tests/flight-art.test.ts tests/air-audio.test.ts` 查结算、预告、飞行动作和声音。再运行 `python -B tests/browser/arsenal.py --dist dist`，检查新局塔章、有对空塔却未覆盖下路的情况、升级预览与经典 v4 旧阵。按[预告定位](#第一章地空与物魔克制)核对建议图跳转 |
| 图鉴点灯对照 | `npm test -- tests/fieldbook.test.ts tests/fieldbook-relay.test.ts` 查图鉴样例。古树纯塔局只换 8 号三级塔，用第 8 秒与第 14 秒比较豆荚和逐光盏。蜂蜜回廊另跑 `npm run test:hive`，比较合波后第 10 秒和第 20 秒点亮 5 号炮 |
| 首关与主线 | `npm run test:e2e` 检查[首关](../../tests/browser/play.py)，`npm run test:quality` 检查[预览、集火与存储故障](../../tests/browser/quality.py)。`npm run test:campaign` 重新生成策略，先跑[十关连续通关和纪念画](../../tests/browser/campaign.py)，再用合成麦丘末步断点检查[双桥普通入口与挑战获章](../../tests/browser/bridge_route.py)。两段分开记录 |
| 提前点名 | `npm test -- tests/advance-focus.test.ts tests/aim.test.ts` 查目标切换、在途弹、预选复演与证明。`npm run test:focus` 查画布点怪、准星、Q/C、目标卡状态与暂停恢复 |
| 提前迎战 | `npm run test:rush` 依次查[转屏与滚动](../../tests/browser/forecast_scroll.py)、[预告与确认](../../tests/browser/rush.py)、[本波提醒](../../tests/browser/rush_reminder.py)和[守灯局合波后的 v5 刷新续玩](../../tests/browser/rush_resume.py)。`npm test -- tests/rush.test.ts tests/checkpoint.test.ts` 核对第 29、30 步边界、版本误标与原档保护 |
| 首关教学与萤火 | `npm run test:lesson`、`npm run test:first` 查教学和慢放。`npm run test:spark` 依次检查[拖放、双倍标记和键盘](../../tests/browser/spark_drag.py)、轻点示范、暂停练习及回场点灯。`npm run test:dock` 查切塔、开波和取消区。`npm test -- tests/lesson.test.ts tests/spark-aim.test.ts tests/link-preview.test.ts tests/swarm-advice.test.ts` 查指引、落点、分光和龟群建议 |
| 加载与操作 | 按[等图与重开](#排查等图与重开)复核 `npm run test:loading`。另用 `npm test -- tests/images.test.ts` 查共享请求、撤销和错误传递。`npm run test:keys` 查连按和弹窗焦点。`npm run test:picker`、`npm run test:placement` 查十关选塔菜单、长按预览和升级按钮 |
| 英雄战斗 | `npm test -- tests/guardian.test.ts tests/hero.test.ts tests/guard-effects.test.ts tests/hero-aim.test.ts` 查普攻、主动技能和姿态。`npm run test:heroes` 先复算英雄策略，再查技能实扣、星露、奖章补存和[四人试招提示](../../tests/browser/skill_hint.py)，含双桥出招后仍可追踪 |
| 小队与活动 | `python -B tests/browser/hero_choice.py --dist dist` 查选人、战技和换框。`npm run test:festival` 查首礼与换框，`npm run test:story` 查传记，`npm run test:nobility` 查成长与双页领取。`npm run test:continuity` 调用[首礼换人和冷却用例](../../tests/browser/leader_resume.py)，再查[跨页换人、换局、公告已读和星露延迟到账](../../tests/browser/continuity.py) |
| 成就与账号 | `npm run test:medals` 从奖章策略开始，复核收藏室、图集加载、追踪、战报跳转、挑战重试、[重打第 9 波](../../tests/browser/meadow_retry.py)和[写入冲突](../../tests/browser/meadow_edges.py)。`npm test -- tests/prism-tracking.test.ts tests/verify-medal.test.ts tests/cloud-save.test.ts` 查购买保护与证明。`npm run test:accounts`、`npm run test:camp-accounts` 分别复核本机账号流程和[小队分档](../../tests/browser/camp_accounts.py)。外部部署和原生账号入口另测 |
| 跨浏览器 | 用 `python -m playwright install webkit firefox` 安装引擎后运行 `npm run test:compat`。分开检查过期营地首次点按只刷新入口、旧布阵开波不覆盖别页进度。两种引擎的触屏用例用轻触点按、鼠标拖萤火。Chromium 模拟触摸拖放另跑 `python -B tests/browser/compatibility.py --engine chromium` |
| 工坊 | `npm run test:editor` 先构建 `dist-editor/` 再跑[工坊回归](../../tests/browser/editor.py)。自定义试跑应有两个直连、一个余光标记，取消不扣萤火，有效松手后标记清空、萤火减 1 |
| [风羽试炼](../game-design/affinities.md) | `npm test -- tests/affinities.test.ts` 查地空选敌、双抗和换塔对照。`npm run test:lab` 已含 `npm run build:lab`，先做实验类型检查并生成 `dist-lab/`，再由[独立回归](../../experiments/affinities/play.py)查桌面、触控、尺寸、补救和实时推进。实验成绩与主线分开记录 |
| 声音与性能 | `npm run test:audio` 检查[声音](../art/audio.md)波形和通道释放，另做设备试听。`npm run test:resting` 查低动态布阵和塔牌手势。`npm run test:perf` 查首关冷启动、帧间隔与重开，密集波次见[负载复现](../testing/load.md) |
| 独立宿主 | `npm run test:wechat` 用 FFmpeg 构建首关实验包并运行宿主替身测试。`npm run test:windows` 需要已构建的 Windows 客户端，会打开真实窗口并切换全屏。[微信](../platforms/wechat.md)、[Windows](../platforms/windows.md)和[移动端](../platforms/mobile.md)分别按实际宿主检查 |
| 存档改动 | `npm test -- tests/storage.test.ts tests/checkpoint.test.ts tests/guardian.test.ts tests/advance-focus.test.ts` 核对格式、休战、未知版本和跨页冲突。`npm run test:shortcuts` 查恢复写入后的归属，`npm run test:guard-resume` 查普攻锁人、技能当步存档、2× 续玩和暂停改追。战斗规则、配置或命令语义变化时按[存档手册](saves.md)复核旧记录，无法兼容需提升续玩版本并保留原档 |

### 切换版本时选对构建

**v5 只能由支持新规则的构建接续。** 0.9.0 用于产生经典 v4 和检查拒读 v5 后保留原档。0.7.3 `19bafd8` 能接续同规则 v4，空档仍开无普攻旧局。更早的 0.7.3 `cda231c` 与 0.8.0 `edde93c` 选敌时机不同，不能作为经典 v4 的回退包。

下例中 `dist` 为候选版。其余目录为另行准备的普通 Web 构建，均应直接包含 `index.html`。先按[兼容表](saves.md#合波断点与旧版回退)核对每份包的提交，再替换为实际目录。`dist-v5-bridge` 指另行准备、空档开 v5 且能续玩两代的独立回退包。以下四条命令都在隔离同源环境切包并禁用 Service Worker。

```sh
npm run test:guard-resume -- --dist dist --classic dist-0.9.0 --old dist-0.7.2 --bridge dist-19bafd8
python -B tests/browser/affinity_resume.py --old dist-0.9.0 --dist dist --bridge dist-v5-bridge
python -B tests/browser/guard_timing.py --dist dist --bridge dist-19bafd8
python -B tests/browser/rush_resume.py --dist dist --old dist-0.6.2 --bridge dist-0.6.3
```

- **守灯与预选。** [guard_resume.py](../../tests/browser/guard_resume.py) 默认核对本包 v5 的普攻锁人、休战与重载。`--old` 用 0.7.2 `0f6553e` 生成 v1、v2，核对旧局提前点名转 v4 后 `guardian: null`。`--classic` 用 0.9.0 生成守灯 v4，`--bridge` 用 `19bafd8` 验证同规则 v4 回退。旧包拒读 v5 时须保留原文。
- **跨版续玩。** [affinity_resume.py](../../tests/browser/affinity_resume.py) 从空白游客分别开经典局和新局。第 4909 步点名同一只岩甲龟，经典局应为 106/310，新局应为 86/248。再查跨包续玩、获章与待验证证明。此处 `--bridge` 要能恢复 v5，不能复用上条命令的历史兼容包。
- **守灯时机。** [guard_timing.py](../../tests/browser/guard_timing.py) 用[合成断点](../../tools/guard-checkpoint.ts)检查晶芽石窟和月莲环池。按「当前包 → 同规则回退包 → 当前包」核对石窟第 5787、5806、5897 步，环池第 6446、6459、6472 步。两局最终都应余 1 灯、二星。可另加 `--old-v4 dist-cda231c`，只检查早期包拒读并保留环池第 6446 步原文。
- **合波。** [rush_resume.py](../../tests/browser/rush_resume.py) 不带旧包时从守灯新局开始，合波前后都查 v5。上例从 `5894a99` 的旧局开始，检查技能写 v2、合波写 v3、旧包保留原文、兼容桥 `382fc66` 能推进并续写、切回候选版恢复双波号。不要把 `0.7.3` 传给这条脚本充当 v3 兼容桥。
- **旧版章末。** 用 `npm test -- tests/checkpoint.test.ts` 检查 v1 在蛾王越线后的末波恢复。备好 0.4.0 普通 Web 包后运行 `python -B tests/browser/finale_migration.py dist-0.4.0 dist`。[迁移脚本](../../tests/browser/finale_migration.py)与单测共用[原版古树指令](../../tests/classic-records.ts) `classicFinale`，无需先跑 `campaign`。在旧包逐笔操作到第 6560 步漏王存档，检查换版、断网续玩、回退和重新升级。
- **离线缓存。** `npm run test:offline` 从当前 Web 构建[生成两份临时包](../../tests/browser/offline.py)，检查损坏更新、断网重开和回退。测实际版本间流量时按[离线手册](../platforms/offline.md)准备两份带 `sw.js` 的站点包，运行 `python -B tests/browser/update_traffic.py site-old site-new`，两个目录名同样按实际替换。

复查旧版证据时，[0.7.2](../testing/0.7.2.md) 的运行提交为 `0f6553e`，换关与图鉴检查见 `1b29adb`。[0.7.1](../testing/0.7.1.md) 的交付构建 `a52743f` 含工坊修复 `fc3435f`。旧包截图和通过记录只对应各自版本。

比较续玩耗时或末波换塔延迟前，先运行 `npm run campaign`。用 `python -B tests/browser/spark_load.py --runs 3` 检查蓝伞夜径末波拖动萤火时的换塔延迟，用 `python -B tests/browser/resume_latency.py dist-0.7.2 dist --runs 5` 对比[两版续玩等待时间](../testing/acceptance.md#性能取样)。无画面模拟、受控帧操作、浏览器实际帧时间与真机体验分开记录。准备发布或需要恢复上一版本时，执行[发布与回退手册](../operations/release.md)。

## 修改记录

| 日期 | 版本 | 修改内容 |
| --- | --- | --- |
| 2026/12/30 | v1.11 | 对齐 0.10.0 第一章克制、来路预告、图鉴与实战对照、信件原位重试、v5 续玩和服务复算。 |
| 2026/12/30 | v1.10 | 补充站点双文件构建、独立便携目录和离线回归命令。 |
| 2026/12/30 | v1.9 | 对齐 0.9.0 本地候选版，补充营地、旅程、树屋成长、信件分档、图鉴加载恢复、独立实验和余光验证，更新守灯时机与 v4 同规则回退。 |
| 2026/12/30 | v1.8 | 对齐《保卫郭郭》0.8.0 候选版，补充守灯与旧局、提前点名、点灯练习、合波提醒、奖章证明、章节工具、素材和分版回归入口。 |
| 2026/12/30 | v1.7 | 配置关卡阵容后，同时复核换入、换出、新敌预告与图鉴。 |
| 2026/12/30 | v1.6 | 对齐 0.7.1 加载重试和重开计数，补充轻点示范、工坊双倍标记、命中播报与跨页换人回归。 |
| 2026/12/30 | v1.5 | 对齐 0.7.0 提前迎战、v3 断点、双桥邀请、草甸重试和英雄试招，补充四关压力对照、专项命令及换版范围。 |
| 2026/12/30 | v1.4 | 对齐 0.6.2 萤火拖放、键盘瞄准、首关提示、英雄与小队回归入口。 |
| 2026/12/30 | v1.3 | 说明关卡结算短句与新塔预告的显示顺序。 |
| 2026/12/29 | v1.2 | 说明第一章横竖屏地图点位、地貌和节点等级，补充账号、隐私、收藏与成绩复算入口。 |
| 2026/12/29 | v1.1 | 对齐主线内容登记、战斗技能、章节图集与配乐、续玩排查及分端回归命令。 |
| 2026/12/29 | v1.0 | 说明本地调试、增设塔与怪物、地图登记、关卡验证、平衡对照、主题素材和交付检查。 |
