# 芽灯小队

飞鼠栗栗在护送一盏会让种子发芽的星灯。沿路搭起森林小炮，找准空档敲开蜜晶，为最需要火力的弯道点灯。

这是 Project 10086 的独立私有研发仓库。名称为工作名。代码与原创资源保留权利，公开分发前须完成名称和素材审查。

![星灯古树末波，月冠蛾王与三路来敌](docs/screenshots/sanctum.webp)

0.4.0 试玩版有晨光森林和月露菌林两个章节，10 张地图，87 波进攻。8 种塔各有三级，12 种小兽包括两位首领。每关依次争取过关、无伤、清光蜜晶三颗星。

## 开始试玩

使用 Node.js 24、npm 11。在仓库根运行下列命令，按终端显示的本机地址进入。Windows 如限制 PowerShell 的 npm 脚本可用 `npm.cmd`。

```sh
npm ci
npm run dev
```

选择「开始守护」，点发光的木台，建一座豆荚连射。再点它升到二级，就可以开波了。攒钱把豆荚升满，再在前方的回弯处建爆栗炮，迎接第九波龟群。

点蜜晶让附近的塔转火，再点一次取消。打碎蜜晶后点萤火，挑一组塔让它们加速六秒。长按塔卡看射程，点波次牌看预告，点首领头像旁的准星集火。切换页面会暂停。暂停后可以保存回营，未过关也可以沿用开局重新布阵。进度只保存在本机。离线安装和替换版本见[离线试玩](docs/platforms/offline.md)。

[营地](docs/screenshots/camp.webp) · [选关](docs/screenshots/stages.webp) · [首关](docs/screenshots/meadow.webp) · [手机竖屏](docs/screenshots/portrait.webp) · [三星结算](docs/screenshots/victory.webp) · [纪念画](docs/screenshots/keepsake.webp)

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
npm run test:quality
python tests/browser/shortcuts.py
npm run test:campaign
npm run test:editor
npm run test:audio
python tests/browser/offline.py
npm run test:perf
```

## 工程导航

- [路线图与已知问题](ROADMAP.md) · [变更记录](CHANGELOG.md) · [文档导航](docs/README.md) · [协作入口](AGENTS.md)
- [游戏设计](docs/game-design/GDD.md) · [十关数值复现](docs/balancing/campaign.md) · [素材清单](docs/art/assets.md) · [开发手册](docs/development/guide.md)
- [研究依据](docs/research/references.md) · [架构总览](docs/architecture/overview.md) · [架构决策](docs/adr/0001-web-first.md) · [测试](docs/testing/acceptance.md)
- [微信小游戏](docs/platforms/wechat.md) · [Android / iOS](docs/platforms/mobile.md) · [Windows x64](docs/platforms/windows.md) · [交付和回退](docs/operations/release.md)
