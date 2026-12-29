# 芽灯小队

飞鼠栗栗在护送一盏会让种子发芽的星灯。沿路搭起森林小炮，找准空档敲开蜜晶，为最需要火力的弯道点灯。

这是 Project 10086 的独立私有研发仓库。名称为工作名。代码与原创资源保留权利，公开分发前须完成名称和素材审查。

![营地与守灯英雄](docs/screenshots/camp-61.webp)

**0.6.1「星冠降临」包含完整第一章《星灯归林》。** 10 关沿一条山路推进，共 87 波、30 颗星。第五关在丹枫瀑布迎战精英暮冠兽，入夜后继续穿过菌林。第十关必须拦住月冠蛾王。蛾王降到半血会召来四只小菇，一旦抵达古树就会熄灭整盏灯。

八种防御塔各有三级。十二种小兽会加速、举盾、分裂或给同伴治疗。完成全部波次、星灯无伤、清光蜜晶各得一星。收藏室有 [28 项成就](docs/game-design/achievements.md)，其中六枚炫彩需要特殊打法。佩戴奖章只改变名片。

**想换个打法再来一关？** 选关时打开「关卡挑战」，或在收藏室选一枚精通、挑战或炫彩奖章。20 枚单局奖章可以主动追踪。暂停页显示实际关名，可随时切换目标，通关仍按本局完整操作判定。当红色条幅显示已失去资格时，点[「重试」](docs/screenshots/retry-61.webp)可以沿用开局、重新布阵或继续本局。已获奖章仍能再战。

## 带谁一起守灯

在营地打开「英雄」，唐王郭能把小兽弹回去，徐教授让围攻更有效，摸鱼伟能拖慢一群快敌。三人开局任选。点头像或按 `J` 出招。没有选中其他目标时也能直接点终点的英雄。普通三星可以用技能，六枚炫彩只认纯塔通关。

![魔王郭活动页与两种招式](docs/screenshots/coronation-61.webp)

[星冠降临](docs/game-design/first-festival.md)的金色英雄魔王郭有两式。第一招 M14 金蛋群袭，第二招 AWM 锁定一只追击。招式交替，间隔 24 秒。营地公告和英雄馆都能翻阅三页[传记《纸冠上的星》](docs/screenshots/paper-crown.webp)，未招募也能看。

「首充 6 元」是活动档位，确认页实付 ¥0.00，免费领取。没有支付、扣款或自动续费。名片或贵族页输入公开游戏码 `YADENG-V10` 可在本机直升 V10，仍需另领魔王郭。双倍速始终免费。装扮、首胜、每位英雄的首次守关和月卡见[小队成长](docs/game-design/first-festival.md#小队成长与装扮)。

## 开始试玩

使用 Node.js 24.9 或更新的 24.x 版本及 npm 11。在仓库根运行下列命令，按终端显示的本机地址进入。Windows 如限制 PowerShell 的 npm 脚本可用 `npm.cmd`。

```sh
npm ci
npm run dev
```

![跟着手套在弯道上建第一座塔](docs/screenshots/first-watch-61.webp)

点「开始守护」，跟着手套点木台上的加号。选「豆荚连射」，再点刚建好的塔，升级后开始战斗。金币不够的塔保留原价并置灰。长按塔章看射程或协同，松手不买。首局指引可跳过，换一种摆法也能继续。

点资源栏里的蜜晶数字能找到还没清掉的位置。点地图上的蜜晶让附近的塔转火，再点一次取消。打碎蜜晶后点[「萤火」](docs/screenshots/first-light-61.webp)，第一次选塔有短暂慢放。选一座攻击塔看金线，按「点灯」才消耗一枚。选中的塔和最多两座邻塔获得六秒双倍射速。空场时可以留到小兽入场再点。加速还没结束就进入波间，可按[「趁亮开波」](docs/screenshots/early-wave-61.webp)立即迎战，等待时加速也会倒计时。

点波次牌看预告，点精英或首领牌集火。首关[第八波](docs/screenshots/surge-61.webp)就能看到下一波的混编规模。切换页面会暂停。进攻中暂停可「保存回营」，点「重新挑战」会清除本局续玩记录。换关时，新局成功保存后才替换旧局。开波前留有塔的败局，可以在结算页选「沿用开局」重新布阵。结算时点关名上方的地图回看路线，或直接前往下一关。

**游客可以玩完第一章。** 普通网页构建只使用本机存档。接入服务的网页版和 Windows 试玩包可点左上角名片自愿注册，跨设备同步星级、奖章和佩戴状态。游客档需主动合并。英雄、贵族、星露、名片框、局中续玩、追踪、音量和教学状态只在原设备的对应小队上保存。退出登录保留本机档，注销会删除账号和关联云端记录。通过「游戏账号」查看隐私说明、提交或撤回隐私请求。当前没有口令找回功能。

本机联调可在 Web 构建后执行 `npm run build:accounts` 和 `npm run accounts:local`，打开终端输出的回环地址。临时库在进程退出后清空。部署、存档边界与更新方法见[账号服务](docs/development/account-server.md)、[存档说明](docs/development/saves.md)和[离线试玩](docs/platforms/offline.md)。

[第一章路线](docs/screenshots/stages.webp) · [历史画面 · 竖屏选关](docs/screenshots/stages-tall.webp) · [首关](docs/screenshots/meadow.webp) · [手机竖屏](docs/screenshots/portrait.webp) · [蛾王召援](docs/screenshots/sanctum.webp) · [三星结算](docs/screenshots/victory.webp) · [局中追踪](docs/screenshots/tracking.webp) · [炫彩收藏](docs/screenshots/medals.webp) · [纪念画](docs/screenshots/keepsake.webp)

## 构建与验证

```sh
npm run check
npm run balance
npm run balance:lesson
npm run balance:heroes
npm run build
npm run preview
```

`dist` 是静态 Web 包，使用 HTTP 提供整个目录。`npm run build:editor` 另生成 `dist-editor/editor.html`。设计、修改与导出见[工坊说明](docs/development/editor.md)。Python 3.13 与 Playwright 用于自动化，在隔离环境执行以下命令。测试自行管理本机服务器，运行前先构建。

```sh
python -m pip install -r tests/browser/requirements.txt
python -m playwright install chromium
npm run test:e2e
npm run test:first
npm run test:picker
npm run test:lesson
npm run test:festival
npm run test:story
npm run test:heroes
npm run test:nobility
npm run test:camp-accounts
npm run test:placement
npm run test:quality
npm run test:shortcuts
npm run test:journey
npm run test:campaign
npm run test:finale
npm run test:medals
npm run test:accounts
npm run test:editor
npm run test:audio
npm run test:offline
npm run test:perf
```

WebKit 与 Firefox 另装对应的 Playwright 浏览器，再执行 `npm run test:compat`。微信小游戏实验包用 `npm run test:wechat` 核对宿主替身，Windows 真实窗口按[桌面手册](docs/platforms/windows.md)验收。已验证范围、性能和限制见[0.6.1 验收记录](docs/testing/0.6.1.md)。[实机录制单](docs/releases/demo.md)列出三段演示的镜头、复录命令和预置进度范围。

## 工程导航

- [路线图与已知问题](ROADMAP.md) · [变更记录](CHANGELOG.md) · [文档导航](docs/README.md) · [协作入口](AGENTS.md)
- [游戏设计](docs/game-design/GDD.md) · [十关数值复现](docs/balancing/campaign.md) · [素材清单](docs/art/assets.md) · [开发手册](docs/development/guide.md)
- [独立模拟试玩](docs/testing/first-contact.md) · [首关画风试验](docs/research/visual-trial.md) · [首局与压力测试](docs/testing/load.md)
- [研究依据](docs/research/references.md) · [架构总览](docs/architecture/overview.md) · [架构决策](docs/adr/0001-web-first.md) · [测试](docs/testing/acceptance.md)
- [微信小游戏](docs/platforms/wechat.md) · [Android / iOS](docs/platforms/mobile.md) · [Windows x64](docs/platforms/windows.md) · [交付和回退](docs/operations/release.md)
