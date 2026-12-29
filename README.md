# 芽灯小队

飞鼠栗栗在护送一盏会让种子发芽的星灯。沿路搭起森林小炮，找准空档敲开蜜晶，为最需要火力的弯道点灯。

这是 Project 10086 的独立私有研发仓库。名称为工作名。代码与原创资源保留权利，公开分发前须完成名称和素材审查。

![第一章《星灯归林》从晴风草甸一路走到古树](docs/screenshots/stages.webp)

**0.5.3 试玩版开放完整第一章《星灯归林》。** 10 关沿一条山路推进，共 87 波、30 颗星。第五关在丹枫瀑布迎战精英暮冠兽，入夜后继续穿过菌林。第十关必须拦住月冠蛾王。蛾王降到半血会召来四只小菇，一旦抵达古树就会熄灭整盏灯。

八种防御塔各有三级。十二种小兽会加速、举盾、分裂或给同伴治疗。完成全部波次、星灯无伤、清光蜜晶各得一星。收藏室有 [28 项成就](docs/game-design/achievements.md)，其中六枚炫彩需要特殊打法。佩戴奖章只改变名片。

**想换个打法再来一关？** 选关时打开「关卡挑战」，或在收藏室选一枚精通、挑战或炫彩奖章。20 枚单局奖章可以主动追踪。暂停页显示实际关名，可随时切换目标，通关仍按本局完整操作判定。

## 开始试玩

使用 Node.js 24.9 或更新的 24.x 版本及 npm 11。在仓库根运行下列命令，按终端显示的本机地址进入。Windows 如限制 PowerShell 的 npm 脚本可用 `npm.cmd`。

```sh
npm ci
npm run dev
```

选择「开始守护」，点发光的木台，建一座豆荚连射。选中豆荚，点「升级」升到二级，再点「开始战斗」。攒钱把豆荚升满，再在前方的回弯处建爆栗炮，迎接第九波龟群。

点资源栏里的蜜晶数字能找到还没清掉的位置。点地图上的蜜晶让附近的塔转火，再点一次取消。打碎蜜晶后点「萤火」，选一座塔预览金线，再点「点灯」让它和相邻的攻击塔加速六秒。先选空木台，再长按塔卡看射程或协同，松手不买，短点建造，点波次牌看预告，点精英或首领牌集火。切换页面会暂停。进攻中暂停可「保存回营」，点「重新挑战」会清除本局续玩记录。换关时，新局成功保存后才替换旧局。开波前留有塔的败局，可以在结算页选「沿用开局」重新布阵。结算时点关名上方的地图回看路线，或直接前往下一关。

**游客可以玩完第一章。** 普通网页构建只使用本机存档。接入服务的网页版和 Windows 试玩包可点左上角名片自愿注册，跨设备同步星级、奖章和佩戴状态。游客档需主动合并。局中续玩、正在追踪的目标、音量和教学状态只在原设备上保存。退出登录保留本机档，注销会删除账号和关联云端记录。通过「游戏账号」查看隐私说明、提交或撤回隐私请求。当前没有口令找回功能。

本机联调可在 Web 构建后执行 `npm run build:accounts` 和 `npm run accounts:local`，打开终端输出的回环地址。临时库在进程退出后清空。部署、存档边界与更新方法见[账号服务](docs/development/account-server.md)、[存档说明](docs/development/saves.md)和[离线试玩](docs/platforms/offline.md)。

[营地](docs/screenshots/camp.webp) · [竖屏选关](docs/screenshots/stages-tall.webp) · [首关](docs/screenshots/meadow.webp) · [手机竖屏](docs/screenshots/portrait.webp) · [蛾王召援](docs/screenshots/sanctum.webp) · [三星结算](docs/screenshots/victory.webp) · [局中追踪](docs/screenshots/tracking.webp) · [炫彩收藏](docs/screenshots/medals.webp) · [纪念画](docs/screenshots/keepsake.webp)

## 构建与验证

```sh
npm run check
npm run balance
npm run build
npm run preview
```

`dist` 是静态 Web 包，使用 HTTP 提供整个目录。`npm run build:editor` 另生成 `dist-editor/editor.html`。设计、修改与导出见[工坊说明](docs/development/editor.md)。Python 3.13 与 Playwright 用于自动化，在隔离环境执行以下命令。测试自行管理本机服务器，运行前先构建。

```sh
python -m pip install -r tests/browser/requirements.txt
python -m playwright install chromium
npm run test:e2e
npm run test:first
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

WebKit 与 Firefox 另装对应的 Playwright 浏览器，再执行 `npm run test:compat`。微信小游戏实验包用 `npm run test:wechat` 核对宿主替身，Windows 真实窗口按[桌面手册](docs/platforms/windows.md)验收。已验证范围、性能和限制见[0.5.3 验收记录](docs/testing/0.5.3.md)。

## 工程导航

- [路线图与已知问题](ROADMAP.md) · [变更记录](CHANGELOG.md) · [文档导航](docs/README.md) · [协作入口](AGENTS.md)
- [游戏设计](docs/game-design/GDD.md) · [十关数值复现](docs/balancing/campaign.md) · [素材清单](docs/art/assets.md) · [开发手册](docs/development/guide.md)
- [独立模拟试玩](docs/testing/first-contact.md) · [首关画风试验](docs/research/visual-trial.md) · [首局与压力测试](docs/testing/load.md)
- [研究依据](docs/research/references.md) · [架构总览](docs/architecture/overview.md) · [架构决策](docs/adr/0001-web-first.md) · [测试](docs/testing/acceptance.md)
- [微信小游戏](docs/platforms/wechat.md) · [Android / iOS](docs/platforms/mobile.md) · [Windows x64](docs/platforms/windows.md) · [交付和回退](docs/operations/release.md)
