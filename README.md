<h1 align="center">
  <img src="docs/showcase/guoguo.webp" width="100%" alt="保卫郭郭 · 第一章 星灯归林。飞鼠栗栗抱着星灯，坐在林间营地的树桩上。">
</h1>

<p align="center">
  <strong>单机塔防</strong> · 10 关 · 87 波 · 8 种塔
</p>

<p align="center">
  <a href="#本地试玩"><strong>本地试玩</strong></a>　<a href="#第一场守护">玩法</a>　<a href="#守灯英雄">英雄</a>　<a href="#炫彩挑战">挑战</a>　<a href="#开发导航">开发</a>
</p>

<p align="center">
  <picture>
    <source media="(min-width: 720px) and (prefers-reduced-motion: no-preference)" srcset="docs/showcase/woods-action.webp">
    <source media="(min-width: 600px)" srcset="docs/showcase/woods.webp">
    <img src="docs/showcase/falls.webp" width="100%" alt="丹枫瀑布的弯道上，三座塔同时点亮，拦住涌入林间的兽群。宽屏右侧是蓝伞夜径的最后一波。">
  </picture>
  <br>
  <sub><a href="docs/showcase/woods-action.webp">实战动图</a>　·　<a href="docs/showcase/nocturne.webp">蓝伞夜径</a>　·　<a href="docs/releases/demo.md">0.6.1 历史实录</a></sub>
</p>

小兽把星灯当成了熟果，咬一口，灯就暗一点。跟着飞鼠栗栗走过[晨光森林和月露菌林](docs/screenshots/stages.webp)，在弯道架起炮塔，把能让种子发芽的星灯送回古树。

<p align="center">
  <a href="docs/screenshots/camp-90.webp"><img src="docs/screenshots/camp-90.webp" width="49%" alt="森林营地，左下角的选关、小队、图鉴与成就各有独立入口"></a>
  <a href="docs/screenshots/hive-90.webp"><img src="docs/screenshots/hive-90.webp" width="49%" alt="蜂蜜回廊第七、八波合攻。拖动一枚萤火，同时点亮两座爆栗炮"></a>
  <br>
  <sub>0.9.0 浏览器截图　·　<a href="docs/testing/0.9.0.md">验收与未验证平台</a>　·　<a href="docs/screenshots/hive-book-90.webp">试选点灯时机</a></sub>
</p>

## 本地试玩

使用 **Node.js 24.x**（24.9 起）和 **npm 11**，在仓库根目录运行下面两条命令。PowerShell 若拦截脚本，改用 `npm.cmd`。

```sh
npm ci
npm run dev
```

打开终端显示的本机地址，点 **开始守护**。有旧局时，按钮会显示关名和接下来的波次。游客就能玩完十关，随时开两倍速。普通网页把进度保存在当前浏览器，清除站点数据会丢失本机存档。

**不启动服务也能玩。** 安装依赖后运行 `npm run build:portable`，把 `dist-portable/` 整个目录放到固定位置，双击 `index.html`。如果已拿到便携 ZIP，解压后直接打开。十关、图鉴、英雄和本地成就均可离线使用。请用同一浏览器和同一解压目录继续。换目录会新开一份游戏，进度不会跟随 ZIP。详见[存档说明](docs/testing/0.9.0.md#离线便携版)。

## 第一场守护

1. **180 金怎么花？** 点弯道旁木台的加号。两座「豆荚连射」正好花完，分守两段路。也可以花 90 金建一座，再花 80 金升到二级。第一波出发前卖塔全额退还。
2. **什么时候清障？** 点能打到的蜜晶，再按「开始战斗」。如果小兽快冲过弯道，再点一次蜜晶可以取消集火。打碎蜜晶后，收下金币和一枚萤火，原地还能建塔。
3. **一枚萤火给谁？** 选弯道中间的攻击塔，让它和最多两座邻塔获得 **6 秒双倍射速**。第九波有 14 只岩甲龟，等它们走进交叉火力再用。

**怎么点灯？** 按住底部的萤火键，拖到塔上。金圈显示谁能获得加速，松手点亮，拖回红圈取消。想先试一次可以从暂停菜单练习，不消耗本局萤火。[旧版点灯截图](docs/screenshots/first-light-61.webp)记录的是 0.6.1 的操作。

守住全部波次就能前往下一关，星灯无伤、蜜晶全清各加一星，全章共 **30 星**。第十关的[月冠蛾王](docs/game-design/finale.md)半血时会召来四只小菇，记得留一枚萤火。

第四关可以在开打前猜一次。点 **图鉴 → 关卡 → 蜂蜜回廊 → 一枚萤火**，选第 10 秒或第 20 秒。两座炮的位置完全一样，哪次能在六秒内多打八发？[实战对照](docs/game-design/chapters/hive.md)保留了这局的布阵和每次下令的时机。

<details>
<summary><strong>操作速查</strong> · 选塔、点名、快捷键与续玩</summary>

- 鼠标悬停预览射程和协同。触屏长按塔章预览，松手不购买。金币不足的塔会置灰。首次开波后，卖塔返还总投入的 75%，向下取整。
- 点一座已建的塔就能比较升级前后的单发威力、攻击间隔和特长。点波次牌看预告。点在场小兽、精英或首领牌可提前点名。金色标记表示等待，塔会继续打别的敌人，进入射程后自动集火。点资源栏的蜜晶数字可以找出还没清掉的蜜晶。
- 键盘按 `L` 拿起萤火，方向键选塔，`Enter` 释放，`Esc` 取消。加速期间遇到波间休息，点「趁亮开波」可立即迎敌，等待也会消耗加速时间。
- 切到后台自动暂停。进攻中暂停后可「保存回营」。选「重新挑战」会放弃本局进度。若开波前已有塔，败局可选「沿用开局」。
- 支持[离线试玩](docs/platforms/offline.md)的版本可在营地设置中检查更新。

</details>

## 守灯英雄

<picture>
  <source media="(max-width: 539px)" srcset="docs/showcase/guardians-compact.webp">
  <img src="docs/showcase/guardians.webp" width="100%" alt="唐王郭、徐教授、摸鱼伟和金色英雄魔王郭">
</picture>

从营地点 **小队**，在树屋里挑选三位初始英雄中的一位。新局里他们会自动攻击靠近星灯的小兽。点底部英雄头像或按 `J` 放大招，冷却 24 秒。[追踪炫彩挑战](docs/game-design/achievements.md)时英雄休战。

- **唐王郭**把冲到终点前的小兽弹回去。
- **徐教授**用粉笔标记目标，让炮塔集火打出额外伤害。
- **摸鱼伟**一次拖慢最多四只小兽，给爆栗炮争取时间。

[**魔王郭**](docs/screenshots/coronation-61.webp)是首期活动「星冠降临」的金色英雄。新局里 M14 每半秒自动平射，AWM 单发 160 点，能全场优先狙击点名目标。旧存档接着玩时保留原有的双式出招顺序。未招募也能翻开三页传记[《纸冠上的星》](docs/screenshots/paper-crown.webp)。

<details>
<summary><strong>免费首礼、兑换码与存档范围</strong></summary>

点营地的 **免费英雄**，在海报上选 **免费招募**，核对金额 ¥0.00 后点 **确认入队**。「首充 6 元」是活动档位，确认页写明**无需付款**。首礼、礼包和月卡均免费，没有真实支付或自动续费。在名片或小队的成长页输入 `YADENG-V10` 可让当前小队升至 V10，魔王郭仍需单独领取。更多玩法见[小队成长与装扮](docs/game-design/first-festival.md#小队成长与装扮)。

接入账号服务的 Web 与 Windows 版本可从名片自愿注册。跨设备同步各关最高星、奖章和佩戴状态。游客成绩需主动合并。英雄、贵族、星露、名片框、信件已读、待发星露、对局断点、追踪、声音与教学记录保留在原设备对应的小队。

退出登录保留本机档。注销会删除账号及关联云端记录。在「游戏账号」可查看隐私说明、提交或撤回请求。目前没有找回口令的功能。详见[存档兼容](docs/development/saves.md)与[隐私请求](docs/development/privacy.md)。

</details>

## 炫彩挑战

**如果第一关只能点一次灯，你会留给第九波的龟群，还是最后的暮冠兽？**

想拿到「一萤守草甸」，建塔和升级合计最多花 **720 金**，全局恰好点灯一次。六枚炫彩都要求三星通关、开波后不卖塔、全程不用英雄技能。普通三星可以出招。

28 枚奖章中有 20 枚可在局内追踪。从「成就」或「关卡挑战」选目标，暂停时也能换，判定仍从开局算起。失去资格后可以继续玩，或点[「重试」](docs/screenshots/retry-61.webp)沿用开局。已获奖章能再战，佩戴只改变名片。

[奖章条件](docs/game-design/achievements.md) · [收藏室](docs/screenshots/medals.webp) · [十关打法](docs/balancing/campaign.md)

## 开发导航

战斗用纯 TypeScript 按每秒 30 步推进，Canvas 2D 负责绘制。关卡、塔和敌人从 [JSON 配置](data/) 读取。详见[架构总览](docs/architecture/overview.md)。

- **内容**　[游戏设计](docs/game-design/GDD.md) · [森林图鉴](docs/game-design/fieldbook.md) · [章节手册](docs/game-design/chapters/README.md) · [回廊点灯对照](docs/game-design/chapters/hive.md) · [开发手册](docs/development/guide.md) · [关卡工坊](docs/development/editor.md)
- **视听**　[视觉规范](DESIGN.md) · [美术清单](docs/art/assets.md) · [音效](docs/art/audio.md)
- **验证**　[验收矩阵](docs/testing/acceptance.md) · [性能](docs/testing/load.md) · [独立试玩](docs/testing/first-contact.md)
- **移植**　[Windows](docs/platforms/windows.md) · [移动端](docs/platforms/mobile.md) · [微信小游戏](docs/platforms/wechat.md)

<details>
<summary><strong>构建、预览与账号联调</strong></summary>

```sh
npm run check
npm run balance
npm run build
npm run preview
```

`dist/` 是静态 Web 包，须用 HTTP 提供整个目录。图鉴的 JavaScript 和 CSS 会在首次打开图鉴时按需加载。当前试玩站另用 `npm run test:site` 生成 `dist-site/`，将图鉴与入口一起加载。`npm run build:editor` 单独生成 `dist-editor/editor.html`。如需账号联调，完成 Web 构建后另开终端执行下列命令，打开它输出的回环地址。临时库随进程退出清空，详见[账号服务](docs/development/account-server.md)。

```sh
npm run build:accounts
npm run accounts:local
```

</details>

<details>
<summary><strong>浏览器回归与专项检查</strong></summary>

先运行 `npm run build`。在 Python 3.13 隔离环境中依次执行 `python -m pip install -r tests/browser/requirements.txt` 和 `python -m playwright install chromium`。测试自行管理本机服务。

```sh
npm run test:e2e
npm run test:campaign
```

两份玩法试验都可以在构建后直接打开，单独试玩，不读写第一章存档。

| 想比较什么 | 构建命令 | 本机入口与实测 |
| --- | --- | --- |
| 地空与双抗如何影响三塔开局 | `npm run build:lab` | `dist-lab/index.html` · [风羽试炼](docs/game-design/affinities.md) |
| 让队伍过一座桥，还是让领队抄近路 | `npm run build:tide` | `dist-tide/index.html` · [潮汐邮港三封急件](docs/game-design/chapters/tide.md) |

两项各自有一套回归，执行 `npm run test:lab` 或 `npm run test:tide`。

专项脚本均用 `npm run <脚本名>` 运行，完整清单见 [package.json](package.json)。

| 范围 | 脚本名 |
| --- | --- |
| 首局、建塔和教学 | `test:site`、`test:first`、`test:picker`、`test:placement`、`test:lesson`、`test:shortcuts` |
| 关卡、结局和成就 | `test:camp`、`test:journey`、`test:hive`、`test:finale`、`test:medals`、`test:editor` |
| 英雄、活动与账号 | `test:heroes`、`test:festival`、`test:story`、`test:nobility`、`test:camp-accounts`、`test:accounts` |
| 画质、声音、性能与离线 | `test:quality`、`test:audio`、`test:perf`、`test:offline`、`test:portable` |
| 数值与跨端 | `balance:lesson`、`balance:guardians`、`balance:chapters`、`test:wechat`、`test:compat` |

`test:compat` 还需安装 Playwright 的 Firefox 和 WebKit。`test:wechat` 只覆盖宿主模拟，手机与微信真机进展见[路线图](ROADMAP.md)。各版实测记录收在[文档导航](docs/README.md)。

</details>

[文档](docs/README.md) · [更新](CHANGELOG.md) · [协作](CONTRIBUTING.md) · [发布](docs/operations/release.md) · [AI 入口](AGENTS.md)

<sub>Project 10086 · 《保卫郭郭》。私有研发仓库，代码和原创素材保留权利，公开分发前须完成名称与素材审查。</sub>

<!-- 首页展示素材仅用于项目文档，不随游戏打包。guoguo 由内置 image_gen 参照本项目旧版 starwood 横幅及 0.8.0 新字标重绘，guardians 两种版式复用同名精灵图集。营地和回廊为 0.9.0 普通网页的 Chromium 截图。丹枫瀑布与蓝伞夜径取自 0.6.1《星灯归林》实录的 17.8 至 21.9 秒及 25 秒处。原画来源与使用范围见 art-source/manifest.json。 -->
