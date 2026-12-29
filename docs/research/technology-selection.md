---
scope: "Project 10086 的 Web 首发技术选型、替代成本与跨平台验证边界"
keywords: ["Canvas 2D", "TypeScript", "Vite", "Phaser", "PixiJS", "Cocos Creator", "Godot", "Unity", "微信小游戏"]
module: "技术预研"
triggers: "选择渲染器、评估包体、替换引擎或计划接入新平台时"
last_updated: "2026-12-29"
---

# Project 10086 技术选型

> 版本: v1.0 | 状态: 草稿 | 维护人: 项目技术负责人 | 最后更新: 2026/12/29

**推荐用 TypeScript 写独立的固定步长战斗模拟，以 Canvas 2D 绘制战场，用 Vite 构建 Web 版。** 首关的关键问题是玩家能否在触屏上选对塔位、看清敌人与弹道，并根据下一波改变策略。先把时间用在这些问题上。地图、塔和波次走数据配置，不把战斗规则绑定到场景编辑器。

完整引擎的第一备选是 **Cocos Creator 3.8.8**。若微信真机适配与原生资源生产同时成为主要成本，先用它移植同一关再比较。只有 Web 绘制吞吐不足时，先单独试验 PixiJS WebGL，保留已有战斗、存档与界面。

## 决策依据

以下来源均于 **2026-12-29** 查阅。版本是查阅时可取得的正式发行样本，复现本项目以仓库锁文件为准。发行版、官方能力与本项目运行结果分别记录。下表的授权范围只覆盖所列组件。商店素材、字体、编辑器服务及平台分发协议需另行核查。

| 候选 | 直接观察与出处 | 商用及维护约束 |
|---|---|---|
| 原生 Canvas 2D | [HTML Living Standard](https://html.spec.whatwg.org/multipage/canvas.html) 规定绘图上下文和图像裁切、缩放的调用形式。它随宿主提供，没有单独 npm 版本。[MDN](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas) 建议预绘重复内容、减少逐帧缩放 | 仅调用宿主 API 无额外引擎分发包。项目需自行维护绘制顺序、碰撞选取和资源生命周期，兼容性按浏览器或小游戏基础库验证 |
| [TypeScript 7.1.2](https://github.com/microsoft/TypeScript/releases/tag/v7.1.2) | [编译选项指南](https://www.typescriptlang.org/docs/handbook/modules/guides/choosing-compiler-options.html) 将打包器项目与原生运行时分开。可让编译器只检查类型 | [Apache-2.0](https://github.com/microsoft/TypeScript/blob/v7.1.2/LICENSE.txt)。如再分发工具自身需按许可保留声明并核对修改标识。运行时读入的存档和外部配置仍要校验 |
| [Vite 8.4.6](https://github.com/vitejs/vite/releases/tag/v8.4.6) | [入门说明](https://vite.dev/guide/) 给出 Node 版本要求和静态构建方式。[功能说明](https://vite.dev/guide/features) 明确 TypeScript 转译不检查类型 | [MIT](https://github.com/vitejs/vite/blob/v8.4.6/LICENSE)。构建工具不作为游戏引擎加载。升级时查看 Node 和默认浏览器目标变化 |
| [Phaser 4.3.0](https://phaser.io/download/release/v4.3.0) | [官方概览](https://phaser.io/oss/docs/phaser/getting-started/what-is-phaser) 支持 WebGL 与 Canvas，提供长期维护的 Web 游戏框架。[4.3 发布说明](https://github.com/phaserjs/phaser/releases/tag/v4.3.0) 列出破坏性变更 | [MIT](https://raw.githubusercontent.com/phaserjs/phaser/v4.3.0/LICENSE.md)。分发引擎时保留版权与许可。升级需回归纹理、输入和场景生命周期 |
| [PixiJS 8.24.0](https://github.com/pixijs/pixijs/releases/tag/v8.24.0) | [8.x 渲染器说明](https://pixijs.com/8.x/guides/components/renderers) 将 WebGL 列为生产推荐，WebGPU 和 Canvas 后端标为实验性 | [MIT](https://github.com/pixijs/pixijs/blob/v8.24.0/LICENSE)。保留版权与许可。不能把三个后端视作等价，升级时锁定并测试选用的后端 |
| [Cocos Creator 3.8.8](https://www.cocos.com/creator-download) | [引擎发行页](https://github.com/cocos/cocos-engine/releases/tag/3.8.8) 和 [3.8 手册](https://docs.cocos.com/creator/3.8/manual/zh/) 有对应版本。提供编辑器、动画、构建及小游戏工具链 | [cocos-engine 为 MIT](https://raw.githubusercontent.com/cocos/cocos-engine/3.8.8/LICENSE.md)。[编辑器及服务用户协议](https://download.cocos.com/CocosUdc/agreement/Cocos_User_Service_Agreement_cn_20220901.html) 另行适用。开源引擎许可不能外推到商店内容 |
| [Godot 4.8 stable](https://godotengine.org/download/archive/) | 正式版与 4.9 开发构建分列。[4.8 Web 导出](https://docs.godotengine.org/en/4.8/tutorials/export/exporting_for_web.html) 要求 WebAssembly 和 WebGL 2，使用 Compatibility 渲染方式，Godot 4 的 C# 项目尚不能用该路径导出 Web | [MIT 及随附组件](https://godotengine.org/license/)。再分发需保留相应声明。编辑器与导出模板需配套升级 |
| [Unity 6.7 LTS](https://unity.com/blog/unity-6.7-lts-is-now-available) | 选取 [6000.7.1f1](https://unity.com/releases/editor/whats-new/6000.7.1f1)。[桌面浏览器条件](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/browsercompatibility) 包括 64 位、WebGL 2 与 WebAssembly | 闭源分级授权。[编辑器条款 §1.1](https://unity.com/legal/editor-terms-of-service/software) 按最近十二个月 Total Finances 等条件计算资格，Personal 门槛为 20 万美元，超额须升级。还需核对主体、地区、代客开发和构建服务条款 |

版本复核可同时查询 npm 公共注册表的 `latest` 标记及上述固定标签。本次 `typescript`、`vite`、`phaser`、`pixi.js` 两端一致。Vite 8.4.6 的 Node 范围为 `^20.19.0 || >=22.12.0`，核查环境的 Node 24.9.0 满足要求。该范围只约束构建机。

## Web 开发与高负载比较

第一列后的效率与风险是针对本项目的判断。没有在六套引擎上跑同一关，不能由功能清单排列 FPS。相同敌人数量下，大面积半透明层、贴图上传和重复文本绘制也会明显改变结果。

| 方案 | Web 首版与 2D 绘制 | 怪物、弹道密集时 | 动画、粒子与素材 |
|---|---|---|---|
| Canvas 2D | 直接把地图和实体坐标画到一张画布，接入快。点选、层级和裁切要自己维护 | 缓存静态底图，图集裁片绘制动态对象。限制高分屏像素总量与透明粒子数。大量独立绘制、全屏混合和反复缩放是风险 | 时间驱动序列帧，单独绘制瞄准与命中特效。素材清单、尺寸和加载失败处理由项目负责 |
| Phaser | [场景及加载器](https://phaser.io/oss/docs/phaser/concepts/loader) 减少从零接线工作，适合 Web 场景和交互很多的项目 | 可以走 WebGL 批量绘制。仍要控制场景对象数与纹理切换。玩法时间与引擎计时若混用，会增加复现难度 | 内置图集、音频、动画和[粒子发射器](https://phaser.io/oss/docs/phaser/concepts/gameobjects/particles)，能快速制作多样特效 |
| PixiJS | 场景树适合大量精灵。输入规则、战斗、关卡和音频仍需自建 | [渲染建议](https://pixijs.com/8.x/guides/concepts/performance-tips) 说明同类精灵可合批，交错图形和混合模式会打断批次 | [Assets](https://pixijs.com/8.x/guides/components/assets) 负责加载与缓存。[ParticleContainer](https://pixijs.com/8.x/guides/components/scene-objects/particle-container) 用更少特性换取吞吐，普通精灵的事件和滤镜不能直接套用 |
| Cocos Creator | [Web 构建](https://docs.cocos.com/creator/3.8/manual/zh/editor/publish/publish-web.html) 和场景可视化有利于策划协作。首关需建立编辑器工程、资源导入及构建约定 | [2D 合批](https://docs.cocos.com/creator/3.8/manual/zh/ui-system/components/engine/ui-batch.html) 受材质、渲染状态与节点顺序影响。地图装饰和特效应分层 | 可视化[动画系统](https://docs.cocos.com/creator/3.8/manual/zh/animation/)、粒子、图集和资源包适合多主题协作，需维护导入元数据 |
| Godot | 节点搭场景方便。Web 需导出模板和加载 Wasm，移动端应测试冷启动、音频及内存 | 重复对象可考虑批量绘制。脚本节点数量和移动端填充率需实测 | 支持[精灵动画](https://docs.godotengine.org/en/4.8/tutorials/2d/2d_sprite_animation.html)、[CPU/GPU 粒子](https://docs.godotengine.org/en/4.8/tutorials/2d/particle_systems_2d.html)及资源导入 |
| Unity | 2D 工具齐全，初期要安装编辑器、构建模块并维护导出流程。首版迭代路径较长 | 可用 [Profiler](https://docs.unity.com/en-us/engine/6000.7/manual/analysis/profiler) 区分脚本、绘制和内存耗时。大量独立组件更新仍有成本 | 有[图集](https://docs.unity.com/en-us/engine/6000.7/manual/unity2d/sprite/atlas/create-sprite-atlas)、[2D 动画包](https://docs.unity.com/en-us/engine/6000.7/manual/packages-list/packages-all/pack-safe/com-unity-2d-animation)和[粒子系统](https://docs.unity.com/en-us/engine/6000.7/manual/visual-effects/particle-systems) |

### 包体样本

对两个公开的独立发行脚本做同条件测量。获取指定 URL 的未压缩响应体，按字节计数，再在内存中通过 .NET 11.0.1 的 `GZipStream`、`CompressionLevel.Optimal` 压缩一次。没有运行脚本，不需要把它们加入游戏依赖。

| 测量对象 | 已最小化的 JS 字节 | 再 gzip 后的字节 |
|---|---:|---:|
| [Phaser 4.3.0 完整版](https://cdn.jsdelivr.net/npm/phaser@4.3.0/dist/phaser.min.js) | 1,561,258 | 414,898 |
| [PixiJS 8.24.0 完整版](https://cdn.jsdelivr.net/npm/pixi.js@8.24.0/dist/pixi.min.js) | 919,821 | 260,896 |

原生画布没有独立引擎下载项，自研代码和资产仍计入首包。上表不含玩法、图片、音频和字体，按需导入的实际构建也可能更小。Cocos 需要计入启用的引擎模块、项目脚本与资源。Godot 和 Unity Web 还需计入 Wasm 和数据包。这三种没有同内容样本，暂不标数值。移动端与 Windows 另计运行时或系统组件安装成本。

## 复用、迁移与团队维护

[微信引擎适配概述](https://developers.weixin.qq.com/minigame/dev/guide/game-engine/engine-overview.html)明确了小游戏与浏览器的差异。下表的“复用”以已存在的纯 TS 规则和 JSON 为起点，表示可以保留哪些模块。没有完成移植之前，不给出猜测百分比。

| 路线 | 微信小游戏证据与缺口 | Android、iOS、Windows | 复用、测试与 AI 协作成本 |
|---|---|---|---|
| Canvas 2D | [创建画布](https://developers.weixin.qq.com/minigame/dev/api/render/canvas/wx.createCanvas.html)与[取得 2D 上下文](https://developers.weixin.qq.com/minigame/dev/api/render/canvas/Canvas.getContext.html)有平台 API。需换入口、图像、触摸、音频、存档、生命周期及 DOM 界面 | 三端均需容器或另写宿主。分别评估移动端 WebView、桌面 WebView | 规则、数据、绘制中通用的 2D 操作可保留。纯函数测试与浏览器截图可独立复验，文本差异易评审。自绘部分缺可视化编辑器 |
| Phaser | [站内微信示例](https://phaser.io/news/2018/01/running-phaser-on-wechat)针对 2018 年的 Phaser CE，无法证明 4.3 支持。须核查加载器、输入、Canvas 与音频 | Web 工程仍需移动和桌面宿主 | TS 规则可保留，场景、事件和资源缓存与引擎耦合。示例多，需防止生成旧版 API。场景测试要启动宿主 |
| PixiJS | [自定义适配器](https://pixijs.com/8.x/guides/components/environment)有扩展点，完整接口、资源请求与事件仍需逐项验证 | 同样需要宿主 | 保留模拟、指令与数据。迁移集中在精灵、图集与拾取。类型和文本利于静态检查，GPU 表现仍需截图与真机 |
| Cocos Creator | [腾讯适配说明](https://developers.weixin.qq.com/minigame/dev/guide/game-engine/cocos-laya-egret.html)与[官方构建流程](https://docs.cocos.com/creator/3.8/manual/zh/editor/publish/publish-wechatgame.html)相互印证。[Asset Bundle](https://docs.cocos.com/creator/3.8/manual/zh/editor/publish/subpackage.html)可转为小游戏分包 | [原生构建说明](https://docs.cocos.com/creator/3.8/manual/zh/editor/publish/native-options.html)覆盖三端，iOS 和 Windows 有对应构建主机要求 | 无宿主依赖的 TS 模块经编译兼容检查可复用，需重建场景、输入和资源引用。脚本可自动检查，编辑器序列化资产需预览复核 |
| Godot | [社区导出插件示例](https://anrans.github.io/godot_for_minigame/guide/)限定模板与引擎版本。所查版本表不能证明 4.8 可直接使用 | [4.8 导出手册](https://docs.godotengine.org/en/4.8/tutorials/export/index.html)覆盖三端 | 原始素材和数据可迁，规则转写或桥接成本高。文本场景便于审阅，仍需导出测试和跨语言结果校对 |
| Unity | 微信有[转换流程](https://developers.weixin.qq.com/minigame/dev/guide/game-engine/unity-webgl-transform/Design/Guide.html)，但[兼容性评估](https://developers.weixin.qq.com/minigame/dev/guide/game-engine/unity-webgl-transform/Design/Evaluation.html)列出 Unity 2018–2022 和团结引擎，不能据此承诺 6.7 | [Unity 6.7 系统要求](https://docs.unity.com/en-us/engine/6000.7/manual/get-started/install-and-upgrade/getting-started-installing-unity/system-requirements)覆盖三端及工具要求 | 需维护 C# 规则或桥接，场景及资源导入要重建。脚本测试和性能工具完备，生成的场景引用须用编辑器验证，CI 需核对授权 |

### 为什么选原生画布

1. 首关地图固定，塔位、目标、命中顺序和减速持续时间都由模拟决定。通用物理、复杂相机和场景树目前没有决定性收益。
2. 以同一套战斗输入喂给无画面的测试和可操作的浏览器，能直接判断差异来自规则、输入还是绘制。引擎更新不能改变结算时序。
3. 微信[适配说明](https://developers.weixin.qq.com/minigame/dev/guide/runtime/adapter.html)指出浏览器兼容层并不完整。约束绘制层只依赖小范围 API，可把真机风险集中到图像、混合、文本和交互上。Web 的按钮或弹窗若用 DOM 实现，小游戏就需要另外绘制。
4. 成本是独立维护图层、动画、资产检查和输入命中。若内容团队后来主要靠可视化编辑器协作，Cocos 的导出和资源工具能减少这部分工作。若仅需更高批量渲染能力，换绘制层的代价更低。

## 进入下一平台前的可执行验证

下表是选型的证伪条件，实际支持状态和验证记录由平台及测试文档维护。

| 不确定性 | 最小实验 | 失败后的动作 |
|---|---|---|
| 规则依赖宿主或帧率 | 以相同种子和按逻辑步记录的操作，在无 DOM 环境、不同刷新节奏及倍速下跑同一关。比较胜负、终点生命、余额、实体结算和最后一步 | 排查真实时钟、随机序列、对象迭代与暂停积时，先修复模拟再比较渲染器 |
| 绘制成为瓶颈 | 固定画面尺度、像素比、同一波输入与设备，分别记录正常战斗和高密度场景的帧间隔分位数、模拟耗时、绘制耗时及峰值内存。60 FPS 对应约 16.67 ms 帧间隔 | 若主要耗时在绘制，先缓存底图、削减透明层、限制粒子。目标设备上仍持续超预算，再拿同场景对照 PixiJS WebGL |
| 小游戏无法复用 | 独立构建无 DOM 入口。先调用 `wx.createCanvas()` 取得主画布，再创建缓存。加载一张有透明边缘的真实图集，裁片绘制，触摸建塔，退后台、恢复并读回进度。开发工具、Android 和 iOS 分开记录 | 仅本地模拟通过时保持实验状态。核对触控坐标、纹理、音频焦点和生命周期。若平台适配成本长期高于维护一套引擎场景，再试 Cocos 同关 |
| 包体拖慢第一次操作 | 区分构建目录大小、压缩传输量及解码后大小。原始 RGBA 缓冲粗估为宽 × 高 × 4 字节。记录冷启动至首个可响应塔位，单列之后加载的主题包 | 拆首关资源、去除重复解码、延迟加载其他主题，保留加载失败提示和重试入口 |

## 修改记录

| 日期 | 版本 | 修改内容 |
|---|---|---|
| 2026/12/29 | v1.0 | 记录 Web 首发路线、发行版依据、引擎脚本体积、跨平台风险与改选条件。 |
