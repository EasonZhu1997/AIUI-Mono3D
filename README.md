<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/mono3d-dark.svg">
  <img src="assets/brand/mono3d.svg" alt="Mono3D" width="224">
</picture>

# AIUI Mono3D · 单绿 3D 引擎

**简体中文** · [English](README.en.md) · [日本語](README.ja.md) · [Français](README.fr.md)

**v0.21.0**　·　MIT　·　480 × 352　·　JavaScript / Canvas / MoonBit / WebAssembly　·　[AI Skill](#ai-skill)　·　[角色模型](examples/characters/)

解压[源码包](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-source.zip)后，打开根目录的 `index.html`。只想看演示，可从 [GitHub Release](DOWNLOADS.md) 下载[演示包](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-showcase.zip)，打开首页 `index.html` 或直接打开 `web/Misa-Gym.html`。npm 上的 `aiui-mono3d@0.14.0` 单独发布，提供 Misa Live Mesh 命令行工具。

## [Misa 运动馆](index.html)

选择太极拳、拳击、慢跑或跳绳，随时换装、转动视角或暂停。网页可模拟头动，眼镜工程可选姿态传感器。

本地源码提供[动态限速演示](index.html#mono3d-performance)。打开它时，运动馆会按同步绘制和回调耗时逐档限速，保留动作原速、姿态采样规则和分辨率。普通入口沿用原节拍。`npm run test:performance` 验证限速与恢复，`npm run bench:performance` 用虚拟时钟重放负载。设备功耗和光学呈现尚未测量。

应用可向 `createPlayback` 传 `performance:true`。Eye 的画质档可用 `adaptiveCache:true` 减少低命中写入，`createResourceBudget` 汇总私有资源并按预算释放。见[接入和回退](docs/PERFORMANCE.md)。

开发首页保留同目录脚本和源码映射。分发时用 `npm run preview:gym -- ../Misa-Gym.html` 生成独立网页。[分段时间线](tools/rg-trace/TIMELINE.md)可查看逐秒开销。`npm run check:release` 检查构建和接口，性能趋势另作报告。

[交互场景](docs/INTERACTION.md)统一处理 3DoF 朝向、按键和停留。可用动作标记切换片段，在离线示例中保存和重新载入场景 JSON。普通运动馆保留固定视角和手动控制。

Gym 和 Dynamic 默认启用共用输入。重建时传入 `MONO3D_STAGE_INPUT=0` 可恢复旧按键映射。 仅在需要宿主传入已识别的点头等离散事件时，设置 `MONO3D_STAGE_INPUT=1` 生成 Ink 手势回调。

用 [网格舞台](examples/stage-mesh/README.md) 将多个角色交给 Wasm 合批绘制，或预热单个角色变体。[深度与光照示例](examples/shading-lab/README.md)让网格、线段和圆管共用深度面。2× 采样缓存需显式开启。原舞台和默认光照保持不变。

**[离线运动馆](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-Gym.html)** · [下载 32 个 AIX](DOWNLOADS.md) · [SHA256SUMS](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/SHA256SUMS)

从源码根目录按[接入指南](docs/INTEGRATION.md)运行三个离线模板和画布检查。英日技能指南、画质档位与独立调试面板也随这份源码提供。

按经过时间播放动作，分别记录画面提交与实际换姿。运动馆默认离线运行，支持按需读取并校验动作分片。经典演示菜单新增同帧对照与相交检查。 R2 仍是对照，B 为实验配置。实机帧率与头动效果待验证。

[API · AIUI · Web](examples/characters/misa-gym/README.md) · [调度](examples/characters/misa-eye-v3/PLAYBACK.md) · [分片](examples/assets/README.md) · [检测](tools/inspect/README.md) · [MIT](LICENSE) · [Assets](examples/characters/misa-taichi/ASSETS.md)

```sh
npm run preview:gym -- ../Misa-Gym.html
npm run demo:gym -- ../Misa-Gym-zh zh
```

## Misa 松风 · 二十四式太极拳

**[下载离线单页](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-TaiChi.html)** · [完整演示包](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-showcase.zip) · [16 秒实录 · v0.15.2](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.2/Misa-TaiChi.mp4) · [四语下载与 32 个 AIX](DOWNLOADS.md)

下载后用浏览器直接打开 `Misa-TaiChi.html`，无需联网。

完整太极 Ink 应用中，主动暂停后若宿主关闭页面，下次打开同一版本、语言和动作包时可恢复一次暂停时间，视角回到正面。主动返回会清除进度。此功能需要应用私有存储。

[本地入口](index.html) · [源码模板](examples/characters/misa-taichi/README.md) · [动画 GLB](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.2/Misa-TaiChi.glb) · [品牌图标](assets/brand/)

在运动馆右上角的经典演示中选择松风二十四式。 Misa 会从起势开始，5 分 15 秒后收势并自然回环。拖动旋转，点招式名跳转，空格暂停，左右键逐帧查看。右上角可切换四种语言，也能进入 Misa 360 和 eye-v3。

[![Misa 松风 · 二十四式太极拳](examples/characters/misa-taichi/preview-zh.png)](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-TaiChi.html)

```sh
npm run preview:taichi -- ../Misa-TaiChi.html zh
npm run demo:taichi -- ../Misa-TaiChi-zh zh
```

代码沿用 MIT。角色、动作与品牌的使用范围见 [ASSETS.md](examples/characters/misa-taichi/ASSETS.md)

松风的设备表现尚未实测，以下其他示例的历史数据不能用于推算本例。

给单色眼镜做三维场景时，哪些细节值得算到每个像素？这个仓库提供两种绘制方式，方便你在同一段动作上比较速度、遮挡和轮廓。

观马演示已修复马尾拉丝。两款 Misa 均保留原模型、八个动作和默认画质。试用 [渲染选项与回退](examples/characters/RENDERING.md)，可选择相同画面复用、双缓冲或 eye-v3 的 R2 原画缓存。B 遮挡实验默认关闭。本版只在本机与模拟器验证，文中的历次眼镜数据各有独立测试条件。

## [Misa 360 · 1,000 面全视角模型](examples/characters/misa-360/README.md)

[Misa 360 · HTML](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-360.html) · [eye-v3 · HTML](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-eye-v3.html) · [AIX · v0.21.0](DOWNLOADS.md)

下载 [历史版 v0.15.1](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/v0.15.1)即可离线旋转查看角色。GLB 和眼镜示例共用 27 个关节、8 组循环动作。下列命令从源码根目录运行。

```sh
npm run preview:misa-360 -- ../Misa-360.html
npm run demo:misa-360 -- ../misa-360-zh zh
```

[![Misa 360](examples/characters/misa-360/Misa.png)](examples/characters/misa-360/README.md)

[Misa eye-v3](examples/characters/misa-eye-v3/README.md) · 可选补充，869 顶点、右食指戒圈、双腕无表

## 用 npm 安装，运行 Misa 热身

在你的项目目录中使用 Node.js 22 或 24。运行以下命令安装 [aiui-mono3d](https://www.npmjs.com/package/aiui-mono3d)，并在新目录里生成中文 AIUI 工程。

```sh
npm install aiui-mono3d@0.14.0
npx aiui-mono3d ./misa-live zh
```

用 AIX CLI 检查、打包，随后在模拟器中预览 90 秒热身。

```sh
aix check ./misa-live
aix pack ./misa-live -o ./misa-live.aix
aix preview ./misa-live.aix
```

npm `0.14.0` 支持 `zh`、`en`、`ja`。省略语言参数会在目标目录下分别生成这三个工程。要生成法语版，请在本仓库根目录运行 `npm run demo:live-mesh -- ../misa-fr fr`。每次使用尚不存在的输出目录。

## Misa Live Mesh · 逐帧实时三维

运行 `npm run demo:live-mesh -- ../misa-live` 生成四语眼镜工程。Misa 用 1,765 个三角形演示肩部绕环、轻转躯干和扶稳提踵，每帧重新计算光照和遮挡。一副静置的 RG 在完整应用的 90 秒热身中平均呈现 **48.73 FPS**，最低单秒 44 帧。

[接入与复测](examples/characters/misa-live/README.md) · [RG 真机报告](reports/rg-live-mesh.md) · [JSON](reports/rg-live-mesh.json)

## Misa 3DoF · 空间动态缓存

运行 `npm run demo:spatial -- ../misa-spatial` 生成四语眼镜工程。跟练动作在眼镜上渲染一次后循环复用，转头时按当前姿态重新投影。轻点暂停时仍可转头观察。[接入与限制](examples/dynamic/SPATIAL.md)

[RG 真机对比与测试方案](reports/rg-comparison.md) · [逐秒数据](reports/rg-comparison.json) · [纯实时 3D 开关对照](reports/rg-realtime.md) · [展示接口](lib/showcase.js)

跟练保留最新视角，局部快照不可用时同步关闭姿势预加载。用 `npm run demo:trajectory -- ../misa-replay` 生成独立转头轨迹测试包。用 `npm run demo:showcase -- ../mono-showcase` 对比直接提交和全屏双缓冲。四环从 19.92 提到 53.86 FPS，马匹从 4.03 到 4.21 FPS。不同场景请分别测量。

## Misa Live · 端上动态缓存 / On-device frame cache / 端末内フレームキャッシュ / Cache sur les lunettes

**[简体中文](reports/dynamic.md) · [English](reports/dynamic.en.md) · [日本語](reports/dynamic.ja.md) · [Français](reports/dynamic.fr.md)**　｜　[GitHub Release](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/dynamic-preview-1)

| [离线演示 · Offline demo · オフライン体験 · Démo hors ligne](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live.html) | RG · AIX | [引擎接口 · API](lib/dynamic.js) |
| --- | --- | --- |
| 8 个动作 · 8 motions · 8 動作 · 8 mouvements | [简体中文](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live-zh.aix) · [English](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live-en.aix) · [日本語](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live-ja.aix) · [Français (sources)](reports/dynamic.fr.md#intégrer-son-propre-moteur) | [createDynamicPlayer](lib/dynamic.js) · [PoseCache](lib/pose-cache.js) |

同一位 Misa，8 个动作。眼镜端从模型和关节数据绘制，逐步缓存当前动作。中文 AIX 约 **0.64 MB**。在一台 RG 上，小步快跑缓存后连续 60 秒平均呈现 **59.48 FPS**。适合固定视角的循环动作，切换动作后重新计算。[测试条件和限制](reports/dynamic.md)

上方历史下载提供简中、英文和日文版。运行 `npm run demo:dynamic -- ../misa-cache` 生成离线预览和四种语言的 AIUI 工程，法语版位于 `../misa-cache/fr`。在浏览器中可以查看缓存进度，或释放缓存后观察实时绘制。原有场景仍默认 40 FPS。

## Misa · 动作切换试用 / Motion preview / 動作切替プレビュー / Aperçu des mouvements

**[简体中文](reports/motion.md) · [English](reports/motion.en.md) · [日本語](reports/motion.ja.md) · [Français](reports/motion.fr.md)**　｜　[下载试用包 / Downloads / ダウンロード / Téléchargements](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/motion-preview-1)

![Misa · 4,062 triangles · Wave, jog and step jacks](examples/characters/misa-4062/Misa.png)

[Misa.glb](examples/characters/misa-4062/Misa.glb) 包含 4,062 个三角面、26 个关节节点和 8 个动作，按 [MIT](LICENSE) 发布。下载 [离线演示](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/motion-preview-1/Mono3D-Misa.html)，双击打开，切换「自适应」与「固定 60」比较预热和升帧。历史下载页提供简中、英文和日文版。法语版请从下方源码命令生成，工程位于 `../misa-preview/fr`。

开发者可用 `npm run demo:motion -- ../misa-preview` 从源码生成试用包工程。原有场景的 40 FPS 默认设置保持不变。

**欢迎来提第一个 PR！** [给录屏实验室加一个「复制本轮数据」按钮（#1）](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/1)，用浏览器就能完成。想先试试引擎？也欢迎[贴一组性能数据](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/new?template=performance.md)，告诉我们哪种画法在你的设备上更流畅。

## 画风推荐

想让单绿眼镜上的运动角色接近 60 FPS，可以先试**圆角四肢、明暗分层、头部特征鲜明**的轻量骨架。下图来自同一副 RG 的普通录屏，数字为录屏期间眼镜上实际呈现的平均帧率。

| 眼镜教练 · Misa | 圆耳吉祥物 · 小猴子 | 太空伙伴 | 极简表情 · 天翼 |
| :---: | :---: | :---: | :---: |
| [![Misa 抬膝示范](reports/rg-styles/misa.png)](reports/rg-styles/misa.png) | [![小猴子侧身摆臂](reports/rg-styles/monkey.png)](reports/rg-styles/monkey.png) | [![太空伙伴的面罩和天线](reports/rg-styles/space.png)](reports/rg-styles/space.png) | [![天翼的偏分发型和短线表情](reports/rg-styles/tianyi.png)](reports/rg-styles/tianyi.png) |
| 动作示范 · **59.53 FPS** | 趣味跟练 · **59.53 FPS** | 科幻引导 · **59.70 FPS** | 剧情互动 · **59.30 FPS** |

**[看四款画风的画法、适用场景和真机数据](reports/rg-style-guide.md)**。单人短测每段统计 10 或 15 秒，最低一秒出现过 56 帧。完整网格、体素、多人和 AR 混录需另测。

## AI Skill

[本分支技能指南](skills/aiui-mono3d/SKILL.md)介绍四种角色画风。下方 [Skills CLI](https://skills.sh/docs/cli) 命令从仓库安装，未锁定版本。

```sh
npx skills add EasonZhu1997/AIUI-Mono3D --skill aiui-mono3d
```

要安装发布版，可请 Codex 用 `$skill-installer` 安装 [v0.21.0 技能目录](https://github.com/EasonZhu1997/AIUI-Mono3D/tree/v0.21.0/skills/aiui-mono3d)。该版含四语指南及 `create.mjs`、`fr.mjs` 和 `check-page.mjs`。

**安装后试一句**

> 使用 $aiui-mono3d，给我一个能切换四款角色的离线预览，默认显示小猴子。先别改现有工程。

选好后可以接着说「把小猴子放到我的 AIUI 页面里，复用现有绘制循环，保留原来的 HUD」。

**直接跑示例**　下载仓库后，在根目录用 Node.js 22 或 24 运行下面的命令。无需安装 npm 依赖。请使用一个尚不存在的输出目录。

```sh
node skills/aiui-mono3d/scripts/create.mjs ./mono3d-demo --style monkey
```

- 打开 `mono3d-demo/preview.html`，离线切换画风、暂停看动作、调整视角、复制代码。
- 用 AIX CLI 预览 `mono3d-demo/app`，轻点或按 Enter 换角色。
- 复用 `mono3d-demo/mono3d-runner.js` 和 `LICENSE`，调用 `createRunner(ctx, 'monkey')`，每帧传入经过的秒数。可选 `misa`、`monkey`、`space`、`tianyi`。

四款共用原地跑动作。Skill 生成的眼镜示例和浏览器预览默认目标为 **40 FPS**。在仓库根目录运行 `node skills/aiui-mono3d/scripts/create.mjs demo --fps 60` 可改为 60 FPS（目录须不存在，支持 1–240 的整数）。生成后也可分别修改 `app/pages/index/index.ink` 和 `preview.html` 的 `TARGET_FPS`。单独使用 `mono3d-runner.js` 时由宿主控制帧率。上面的帧率来自原始测试页，请在自己的完整场景中重新测量。

## 角色模型

[Misa V4 与黄色小猴子 Honey V3](examples/characters/) 提供原色和单绿 GLB、建模源码与离线交互预览。解压仓库后打开对应目录的 `index.html`。GLB 可单独下载，已内嵌动作和贴图。

| 角色 | 原色 | 单绿 | 动作 |
| --- | --- | --- | --- |
| Misa · 3,660 面 | [Misa Retro](examples/characters/misa-v4/Misa_Retro.glb) | [Misa Green](examples/characters/misa-v4/Misa_Green.glb) | 慢跑、快走、打招呼 |
| 小猴子 · 500 面 | [黄色 Honey](examples/characters/monkey-v3/Honey.glb) | [Mint](examples/characters/monkey-v3/Mint.glb) | 抬膝踏步 |

上方接近 60 FPS 的数据仅适用于轻量骨架。完整的 Misa 单绿网格在 RG 独立测试页上平均呈现 6.85 FPS，普通录屏时为 6.78 FPS。小猴子网格版待测。[查看测试条件与模型预览](examples/characters/)

## RG 场景预算 · 480 × 352

**交付建议：动态实体场景先按每帧合计 1,500 个三角形以内制作，录屏优先准备一档 750 面以内的模型。** 这是给美术的起始预算，750 面是待测的减面目标。两档都不保证 30 FPS。按每帧实际提交的所有实例累计，四边面拆成两个三角形，背面剔除前计数。

| 场景 | 建议拆分 | 超预算时先做什么 |
| --- | --- | --- |
| 单人跟练 | 角色 1,200 面，场景和道具共 300 面 | 保留脸、关节和轮廓，衣纹用色块 |
| 三人同场 | 每人 400 面，跑道和道具共 300 面 | 远处角色换简模，固定背视角才移除看不到的正面 |
| 录屏精简档 | 主体 600 面，其他 150 面 | 关闭装饰层，轨道与圆环可改用 Canvas 线段 |

优先使用 1× 采样。RGBA 输出占 660 KiB，工作区 1× 占 825 KiB，2× 占 3,300 KiB，另计网格、宿主和缓存。模型铺满视野或多层重叠时，即使面数相同也会变慢。请在目标设备上按最接近镜头的视角测热机和录屏。静态展台可按需刷新。

同一副 RG 上两轮普通录屏，四环场景，1× 采样，限帧 30 Hz。每档每版取四段各 10 秒，中间 8 秒计算应用绘制帧率和宿主 CPU，单核为 100%。

| 三角形 | 0b4e9b8 → v0.14.0 绘制 FPS | 宿主 CPU | 新版帧间隔 P95 的分段均值 |
| --- | --- | --- | --- |
| 1,536 | 5.84 → 19.57 | 97.96% → 93.60% | 66.84 ms |
| 6,144 | 5.31 → 14.91 | 98.17% → 96.76% | 84.62 ms |

连续热测因测试页被隐藏而中断，未验证 AR 混录或稳定 30 FPS。欢迎提交 500、750、1,000、1,500 面的同场景对照，并注明画面占比、录屏方式与 P95。

**升级注意**：配套更新 `assets/mono3d.wasm` 与 `lib/mono3d.js`。JS 接口不变。直接调用 Wasm 的项目需要将 `begin(scratch, scale)` 改为 `begin(scratch, scale, out)`，传入与 `finish` 相同的输出地址。

## 快速入口

| 想做什么 | 从这里开始 |
| --- | --- |
| 选角色画风 | [四款轻量角色的真机画面与画法](reports/rg-style-guide.md) · [逐秒测试数据](reports/rg-styles/results.json) |
| 直接看效果 | 下载仓库，解压后双击 [录屏实验室](recording.html) 或 [马匹演示](demo.html)。两个页面都能离线运行 |
| 在眼镜上跑对照 | 用 AIUI 单页调试打开 [recording.ink](recording.ink)，观察四轮各 10 秒的输出。详见 [测试记录](reports/录屏与帧率.md) |
| 画骨架、轨道和环 | [原生 Canvas 投影](lib/tubes.js) 和 [四环示例](examples/tubes.js) |
| 画有遮挡的模型 | [三角形光栅器](lib/mono3d.js)、[立方体](examples/cube.js) 和 [马匹](examples/horse.js) |
| 重复播放固定镜头 | [序列帧缓存](lib/sequence.js) · [接入示例、真机数据与限制](reports/sequence.md) |
| 控制帧率或减面 | [帧率调度](lib/pacing.js) 和 [离线网格简化](lib/lod.js) |
| 选择舞台和画质 | [双人舞台](examples/stage-lab/README.md)与[画质档位](examples/stage-lab/QUALITY.md)按需导入。Gym 支持 1× 和 2×，eye-v3 与 360 保留 1×。默认 stock 不变。另见[可选光照与深度遮挡](examples/shading-lab/README.md) |
| 一起完善 | [贡献指南](CONTRIBUTING.md) · [更新记录](CHANGELOG.md) · [致谢](#致谢) · [许可证](LICENSE) |

## 录屏实验室

用同一份四环运动轨迹试三种画法。精细网格 6,144 面，轻量网格 1,536 面，原生线段 96 段。拖动改变视角，双击回正。可以选自动、固定 30 或固定 60。暂停后切换画法，容易看清遮挡和边缘差异。

**想挑战渲染算法？** 试试只拆分交叉处的线段，让四环的前后遮挡更接近精细网格。欢迎带着同一视角下的对比图、线段数和绘制耗时[提交 PR](CONTRIBUTING.md)。

在一副 RG 的普通录屏中，两段原生线段各提交 **298 帧 / 10 秒**。视频中间 8 秒分别为 **29.80、30.05 帧/秒**。这个例子只绘制四个环。线段按中点深度近似排序，厚物体互穿、布料遮挡或近距离特写请使用三角形路径。设备、模型与相机混录的差异会影响结果。[查看数据与限制](reports/录屏与帧率.md)

## 运行和修改

用 Node.js 22 或 24 在仓库根目录执行。`node check.mjs` 可直接离线检查渲染。首次跑完整测试或更新锁文件后，先用 `npm run setup:tests` 安装 Ink 单页和 Misa Live 的测试依赖。安装需要本机缓存或可用的软件源。

```sh
npm run setup:tests
npm test
npm run bench
```

用 `npm run test:rg-trace` [离线复算 RG 单页记录并测试播放与缓存](tools/rg-trace/README.md)。可换用自己的时间记录，无需眼镜或课程素材。

`createEyePlayback(ctx, wasm, {adaptive:true, reuse:true})` 可开启按负载调速、前两片精确色深复用和余量预热。[接入与回退](examples/characters/misa-eye-v3/PLAYBACK.md) · `npm run bench:reuse` 对照主机开销。全新姿态的首次绘制可能更慢。

改动 `lib/` 或 `examples/` 后，执行 `npm run demo` 重建离线实验室和 AIUI 单页，再跑测试。观马页保留原场景，构建时同步打包后的共享内存内核。每次提交会检查演示页是否和源代码一致。

## 固定镜头的动作回放

短动作需要重复播放、视角和光照固定时，可以离线渲染一次，在眼镜上只更新变化的像素。每段最多支持 256 种 RGBA 颜色，保留透明像素。实时转头、自由移动相机或临时换装仍然走原来的渲染路径。这个模块按需导入，不改变默认帧率。

运行 `npm run bench:sequence` 可逐帧核对三组马匹镜头，比较每帧耗时与缓存大小。[查看示例代码、RG 测量方法和结果](reports/sequence.md)

[GLB 自动生成与混合渲染](reports/hybrid.md) · [English](reports/hybrid.en.md) · [日本語](reports/hybrid.ja.md) · [Français](reports/hybrid.fr.md)。跟练播放单绿序列帧，自由观察使用实时三维。可提前加载下一段，在空闲时间解码首帧，并按动作内容自动选择关键帧。

## 用原生 Canvas 画三维环

```js
import {tubeOrbit} from './examples/tubes.js'
import {FramePacer} from './lib/pacing.js'

export function start(ctx) {
  const draw = tubeOrbit(ctx, 24)
  const pace = new FramePacer()
  const clock = () => performance.now()
  const start = clock()
  let job, stopped = false
  function next() {
    if (stopped) return
    const t = clock()
    if (pace.ready(t)) {
      const seconds = (t - start) / 1000
      draw(seconds, .05 * Math.sin(1.4 * seconds))
      if (ctx.flush) ctx.flush()
      pace.submit(clock() - t)
    }
    job = requestAnimationFrame(next)
  }
  next()
  return () => { stopped = true; cancelAnimationFrame(job) }
}
```

把 480 × 352 的 Canvas 2D 上下文传给 `start`，页面隐藏或退出时调用返回的清理函数。上例需要显示回调和单调时钟。宿主有自己的调度器时，直接用现有回调驱动 `ready` 即可。

- `createTubes(capacity, focal)` 预分配线段工作区。每帧先 `begin()`，再调用一次或多次 `path(xyz, matrix, width, light, closed)`，最后 `draw(ctx, shine)`。坐标和线宽使用相同世界单位，矩阵为行主序 3 × 4 刚体变换。跨过 0.14 米近面的段会跳过。中点深度排序适合几十到几百段。
- `new FramePacer()` 默认依次使用 40、30、20、15、10 Hz。传入 `{rates:[30]}` 可固定档位，传入 `{rates:[60,40,30,20,15,10]}` 可从 60 Hz 起自适应。每次 `ready(nowMs)` 为真后调用一次 `submit(costMs, poseId, warm)`。只在连续运动期间提供姿势编号，静止时省略。动作还没备齐时传 `warm=false`。在 `idleMs(nowMs, limitMs, reserveMs)` 返回的时间内小步准备下一动作。重新进入页面时 `reset()`。录屏开关由宿主控制。
- `reducePatch(xyz, indices, targetFaces, {locked:[0,3]})` 用于离线处理单一刚体和单一材质的小网格。返回保留顶点的原编号 `sources`、新三角形 `indices` 和每个旧点的归属 `root`。按 `sources` 复制属性。先分开不同骨骼、材质和 UV 接缝，锁定边界、眼角和握点。目标为软约束，按实际三角形数和轮廓验收。该工具不保证大网格拓扑或无自交。
- 测录屏文件时可选用 `node tools/video.mjs local.mp4 4 12`。需将 ffprobe 加入 PATH。用首个有效视频时间戳为零点，计算左闭右开的秒数区间。工具只读取本机文件。

## 三角形光栅器

包入口 `aiui-mono3d/mono3d.wasm` 继续提供与 0.16.1 相同的原始字节。`aiui-mono3d/mono3d-2x.wasm` 对应本树 `assets/mono3d.wasm`，支持原 1× 与优化后的 2×。内置示例采用该文件。回退可用 `assets/mono3d-016.wasm`，两版接口和输出约束相同。重建与对照见[构建检查](tools/BUILD-CHECKS.md)。

核心为固定分辨率单绿软件光栅器。运行时只需要 `assets/mono3d.wasm`、`lib/mono3d.js` 和 `lib/matrix.js`。可选的 `lib/orientation.js` 用于 3DoF 转头。1× 和 2× 指光栅化采样，最终都输出 480 × 352。

## 先画出一个立方体

把 `assets`、`lib` 和 `examples/cube.js` 按包内目录结构放入 AIUI 工程。以下示例假设页面位于 `pages/index/index.ink`，调用时传入已有的 480 × 352 Canvas 2D 上下文。

```js
import mono from '../../assets/mono3d.wasm';
import {bindCube} from '../../examples/cube.js';

async function initCube(ctx) {
  const paint = await bindCube(ctx, await mono.arrayBuffer(), 1);
  paint(0);
  return paint;
}
```

保存返回的 `paint` 函数。在页面已有的绘制回调里传入经过的秒数，如 `paint((Date.now() - start) / 1000)`。每次绘制会更新整个画布，需要叠加文字时先绘制模型。页面退出时停止绘制并释放引用。切换精细采样时将第三个参数改为 2 并重新初始化一次。

需要 3DoF 时可以创建 `new Headset()`，调用 `start()`，在视线稳定后轮询 `lock()` 至首次成功。此后用 `view()` 读取相对旋转矩阵，传给 `paint(seconds, matrix)`。传感器不可用或数据过期时 `view()` 返回 null，可切换到固定视角。重新校准调用 `recenter()` 后再次锁定，页面退出时调用 `stop()`。该模式只支持固定眼点的旋转。

## 复用核心

`assets/mono3d.wasm` 和 `lib/mono3d.js` 组成绘制模块，`lib/matrix.js` 负责矩阵。核心不包含马术内容。运行 `node check.mjs` 可在没有浏览器、传感器和网络的情况下核对前后遮挡、画面边界、清屏和两档采样。

AIUI 页面通过相对路径导入 wasm 资源，用 `await asset.arrayBuffer()` 取得字节，再调用 `loadMono3D(bytes, memory, scratch, out)`。马术大师使用场景模块导出的固定大小内存，核心通过 `env.memory` 共用这段内存。不要在绘制中途扩展它。示例内存布局见 `check.mjs`。

1. 给每个顶点写入连续四个 Float32，依次为米制 XYZ 和 0 至 255 的亮度。相机朝向负 Z，正 Y 向上。三角形使用 Uint16 索引。只接收开发者校验过的本地网格，位置、长度和索引必须在分配区间内。
2. 调用 `begin(1)` 或 `begin(2)` 清空深度和亮度。每帧只调用一次。
3. 调用 `draw(mesh, matrix, focal)` 可绘制多个物体。mesh 的 vertices 和 indices 是内存字节偏移，count 是顶点数，length 是索引数，solid 是可做背面剔除的连续前缀索引数。非闭合物体建议设为 0。矩阵是 3 行 4 列的行主序，焦距以输出像素为单位。投影会覆盖输入的顶点工作区，每次绘制前重填工作区。
4. 调用 `finish()` 返回发光像素数。从 `pixels` 读取共享 RGBA 视图，复制到 ImageData 后提交画布。黑色区域使用透明背景。多次绘制可共用同一片深度缓冲。
5. 固定眼点转头可选用 `offAxis` 和 `reproject` 做视野缓存。观察点、网格、光照或物体姿势改变时必须重新绘制。缓存只适用于 3DoF。视线停稳时，马术大师会再用精细网格计算一次。

用字节偏移量指定互不重叠的缓冲区。工作区、输出和顶点按 4 字节对齐，索引按 2 字节对齐。`length` 和 `solid` 应为 3 的倍数，且 `0 ≤ solid ≤ length`。`length: 0` 只做投影。渲染器检查地址范围和投影参数。加载模型时还需检查每个索引小于 `count`、顶点坐标有限、亮度在 0 到 255 之间，避免每帧重复扫描。

本版针对已知大小、固定观察范围的模型。深度小于 0.14 米的顶点会令相应三角形被舍弃，不做近裁剪面的三角形拆分。没有材质贴图、透明排序、物理碰撞、双目视差与空间定位。纹理和光照可由场景转换成顶点亮度，光栅化核心只负责单绿投影与遮挡。

## 编译与校验

源码在 `moon` 中。原始 0.12.0 内核构建使用 moon 0.1.20261207 和 moonc v1.0.0-rc2。使用 [MoonBit](https://www.moonbitlang.com/) 的 [Wasm 线性内存后端](https://docs.moonbitlang.com/en/latest/toolchain/moon/package.html) 编译。重新编译会生成中间文件 `moon/_build/wasm/release/build/mono3d.wasm`。

```powershell
moon -C moon build --target wasm --release
node tools/kernel.mjs
npm run demo
npm run setup:tests
npm test
```

使用共享内存时请加载 `assets/mono3d.wasm`。当前内核没有动态分配，但 MoonBit 编译器仍会生成一段分配器初始化数据。直接加载中间文件会在实例化时改写场景的第 10000 至 10023 字节，可能拉长马尾的三角形。`tools/kernel.mjs` 只移除已核对的初始化段，遇到未知数据段会停止。更换编译器时请复核内核是否仍然完全使用调用方提供的工作区。

改动内核并编译后，用 `node check.mjs` 和 `node bench.mjs` 测试更新后的 `assets/mono3d.wasm`。再运行 `npm run demo` 同步观马页和录屏实验室。

## 致谢

在眼镜上边录屏边画三维场景，哪些计算可以省，哪些细节得留下？优化跑步大师、整理 Mono3D 时，我们带着这个问题读了下面几个项目的源码。谢谢各位作者和贡献者把实现细节公开，让我们有机会在单色眼镜上试验这些思路。

| 项目 | 作者与贡献者 | 我们参考的思路 |
| --- | --- | --- |
| [AIUI Canvas Boost](https://github.com/1977744311/aiui-canvas-boost) | [Steven](https://github.com/1977744311) | [显示回调、离屏画布与快照提交](https://github.com/1977744311/aiui-canvas-boost/blob/main/canvas-boost.js)，以及[在 RG 上对照测试 Mono3D 的方法](https://github.com/1977744311/aiui-canvas-boost/blob/main/reports/mono3d.md) |
| [AIUI Chuzhao3D](https://github.com/1977744311/aiui-chuzhao3d) | [Steven](https://github.com/1977744311) | [复用局部图像，独立更新投影变换](https://github.com/1977744311/aiui-chuzhao3d/blob/main/src/paint.js)，控制缓存占用 |
| [Filament](https://github.com/google/filament) | Google 的 Filament 团队及贡献者 | [先判断整组物体是否在视野内](https://github.com/google/filament/blob/main/filament/src/Culler.cpp)，跳过完全不可见的部分 |
| [ozz-animation](https://github.com/guillaumeblanc/ozz-animation) | [Guillaume Blanc](https://github.com/guillaumeblanc) 及贡献者 | [复用动画采样结果](https://github.com/guillaumeblanc/ozz-animation/blob/master/src/animation/runtime/sampling_job.cc)，减少相邻帧的重复计算 |
| [TGX](https://github.com/vindar/tgx) | [Arvind Singh](https://github.com/vindar) 及贡献者 | [软件渲染时先检查面的可见性](https://github.com/vindar/tgx/blob/main/src/Renderer3D.inl)，再花时间计算明暗 |
| [bgfx](https://github.com/bkaradzic/bgfx) 和 [bx](https://github.com/bkaradzic/bx) | [Branimir Karadžić](https://github.com/bkaradzic) 及贡献者 | 结合[绘制排序](https://github.com/bkaradzic/bgfx/blob/master/src/bgfx.cpp)与[基数排序](https://github.com/bkaradzic/bx/blob/master/include/bx/inline/sort.inl)，思考如何降低关节按深度排序的成本 |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) | [Arseny Kapoulkine](https://github.com/zeux) 及贡献者 | 从[按位置生成索引](https://github.com/zeux/meshoptimizer#shadow-indexing)出发，检查合并同位置顶点会不会丢掉不同的法线 |

可选的展示模块收录了 Steven 的 [Canvas Boost 0.4.0](vendor/canvas-boost/canvas-boost.js)，附[原版 MIT 许可](vendor/canvas-boost/LICENSE)。Misa Live Mesh 也使用它做双缓冲。动态缓存跟练与轨迹包不包含该模块。Chuzhao3D 用于研究与对比，未随引擎分发。也谢谢每一位愿意在自己的设备上跑一遍四环、反馈掉帧或提交修复的朋友。

## 示例资源

演示马匹基于 Mint 的 [Black Stallion Horse](https://mint.gg/free-3d-models/black-stallion-horse)，底模按 [CC0](https://creativecommons.org/publicdomain/zero/1.0/) 授权。此说明只涉及马匹底模。马术大师的课程、业务流程、账号配置和 AIX 安装包均未包含在本包内。

## 许可

本仓库的原创代码采用 [MIT](LICENSE) 许可。马匹底模保留上面的 CC0 来源说明。原演示页内的品牌图标不属于代码许可范围。贡献时请只提交有权公开的代码与素材。
