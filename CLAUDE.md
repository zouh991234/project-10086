# 芽灯小队工程规则

## 先定位改动

| 工作 | 入口 |
|---|---|
| 新手流程、敌人、清障、经济与星级 | [游戏设计](docs/game-design/GDD.md)、[平衡模型](docs/balancing/model.md) |
| 场景、排版、动效、触控 | [视觉契约](DESIGN.md)、[素材登记](docs/art/assets.md) |
| 接口、平台、时间和存储 | [架构总览](docs/architecture/overview.md)、[架构决策](docs/adr/0001-web-first.md) |
| 扩展与验证 | [开发手册](docs/development/guide.md)、[验收矩阵](docs/testing/acceptance.md) |
| 版本、已知问题与发布 | [路线图](ROADMAP.md)、[变更记录](CHANGELOG.md)、[发布与回退](docs/operations/release.md) |

## 工程边界

- 以 `package.json` 和 `package-lock.json` 固定工具链。Node.js 24，npm 11，TypeScript 严格模式，Vite 构建。浏览器回归使用 Python 和固定版本 Playwright。
- `src/core` 的战斗状态和指令是共同契约。模拟不得读取 DOM、真实时间、平台音频、网络或宿主存储。所有战斗随机数从本局种子推进，结算先后顺序必须有测试。
- `data` 持有平衡数据与关卡定义。修改既有 ID 先检查存档迁移、回放与素材映射。增加波次须复核首尾顺序、障碍可达性和通关路径。不能仅以更高血量替代新体验。
- `src/rendering` 绘制只读的世界状态。输入必须与渲染共用世界到屏幕的变换。所有分辨率都保持角色正立。宿主负责音频、手势、生命周期、存储和失败提示。
- 素材原件与发布资源分别存储。提供原始依据、授权状态、用途与优化参数。禁止借用竞品地图、角色、音频或界面。`.env*`、平台私钥、签名文件、调试日志、个人存档和私有平台配置不得进入仓库。

## 校验

从仓库根运行 `npm ci`。开发用 `npm run dev`，本地检查用 `npm run check`，构建用 `npm run build`。战斗与地图变动另跑 `npm run balance`。安装 [浏览器测试依赖](tests/browser/requirements.txt) 后通过 `npm run test:e2e` 实测构建。交互与画面调整核对桌面、横屏、竖屏和操作前后截图。

每条测试结论说明环境。无画面模拟、浏览器模拟触控、开发者工具和真机分别记账。公开发行与签名批准由项目所有者完成。检查、失败复现与待办入口见[文档导航](docs/README.md)。

## 文档维护

变更直接修订对应规则与实际状态。活跃内容文档保留范围、关键词、查阅场景、最近修改日期和修改记录。研究与提案不替代已实现的配置，版本变化登记到根目录变更记录。只使用仓库内相对链接，禁止将私有机器环境写入规范。
