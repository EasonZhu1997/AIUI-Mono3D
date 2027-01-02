<div align="center">
  <a id="aiui-mono3d--单绿-3d-引擎"></a>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/mono3d-dark.svg">
    <img src="assets/brand/mono3d.svg" alt="AIUI Mono3D" width="196">
  </picture>

**简体中文** · [English](README.en.md) · [日本語](README.ja.md) · [Français](README.fr.md)

**AIUI Mono3D** 用明暗和遮挡，帮你在 Rokid 眼镜的单绿屏上画出 3D 场景。

[![同一姿态的四环陀螺。左侧是 Canvas 线段，右侧是带明暗和深度测试的 Wasm 网格。](docs/images/orbit.png)](examples/lab.html.in)

[桌面预览 · 第 4.6 秒](docs/ENGINE.md#四环对照) · [Canvas](examples/tubes.js) / [Wasm](examples/orbit.js)

</div>

**Ink 0.22**　在当前完整源码根目录，先用 `npm run build:ink -- ../eye eye` 生成 Ink 0.22 原生工程。上下换动作，确认暂停或继续。精确时钟、头动与逐角控制用原兼容页。每包只带一套渲染实现，运行中失败须手动打开另建的兼容包。 [迁移矩阵](docs/NATIVE-INK.md)

生产建议只打包需要的单装和动作。 `npm run dist:ink -- ../jog gym --model=original --actions=jog --lang=zh`

**模型用多少面？** RG1 单人转身可先试约 20 万面。30 万面的一次 15 秒实测为 59.53 FPS，不能保证持续帧率。多人共享网格要另测。[查看 RG1、RG2 与 Ink Web 实测，验证自己的 GLB](reports/rg-native.md)

<a id="快速入口"></a>
<a id="录屏实验室"></a>

## 运行四环示例

1. 下载并解压 **v0.21.0** [源码包](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-source.zip)，用浏览器打开根目录的 [`recording.html`](recording.html)。四个绿环会绕不同的轴转动。无需安装软件或连接眼镜。
2. 两个环交叉时点「暂停」，从「原生线段」切到「精细网格」。对比同一个交叉点，观察前面的环如何遮住后面的环。
3. 左右拖动改变视角，双击回正。三种画法共用[同一条运动轨迹](examples/orbit.js)。

<a id="先画出一个立方体"></a>

**试试点选立方体。** 在源码根目录用 Node.js 22 或 24 运行以下命令。

```sh
node check.mjs
node examples/cube-lab/build.mjs
```

看到三条 `PASS` 和 `Built cube-lab.html` 后，打开生成的 `cube-lab.html`，在「点选」模式下点击一个可见面。展开图会标出同一个面。[观察室源码](examples/cube-lab/scene.js) · [操作说明](examples/cube-lab/README.md)

## 选哪种画法

<a id="用原生-canvas-画三维环"></a>

**Canvas 适合细线、轨道和骨架。** [`createTubes`](lib/tubes.js) 按线段中点的深度排序。四环只用 96 段，粗线相交时前后关系可能出错。在源码根目录的浏览器模块中，传入 480 × 352 的 Canvas 2D 上下文 `ctx`，就能画出左图。

```js
import {
  tubeOrbit
} from './examples/tubes.js'

const draw = tubeOrbit(ctx)
draw(4.6)
```

长线段按中点排序时容易画错前后关系，可以先把每条长线分成 8 段或更多。粗杆真正相交时，请给 `createTubes` 显式传入第三个参数 `{depth: pass, vertices: reserved}`，让圆管和网格[共用深度缓冲](examples/shading-lab/README.md)。

<a id="三角形光栅器"></a>
<a id="复用核心"></a>

**MoonBit / Wasm 适合有厚度的物体。** [`loadMono3D`](lib/mono3d.js) 加载软件光栅器，逐采样点比较深度，右图的四个环共用 6,144 个三角形。试试 [12 个三角形的立方体](examples/cube.js)，再看[线条与网格共用深度缓冲](examples/shading-lab/README.md)。1× 和 2× 采样都输出 480 × 352。

<a id="固定镜头的动作回放"></a>

视角和光照固定时，可以[预渲染短动作](reports/sequence.md)。需要转头观察时，切回[实时绘制](reports/hybrid.md)。

## 接入 Web 或 AIUI Ink

已有模型时，可用 [Hyper3D / GLB 导入工具](docs/HYPER3D.md)离线查看单绿旋转效果，或把模型自带的动作做成 Ink 工程。无需密钥。

1. **先接画布。** 按[接入指南](docs/INTEGRATION.md)生成独立页面，或在现有循环中先画模型、再画文字。用 [`FramePacer`](lib/pacing.js) 控制绘制节奏，页面隐藏时停止回调。
2. **再接输入。** [交互指南](docs/INTERACTION.md)介绍按键、点选和停留。桌面可以模拟转头。眼镜端的 3DoF 需要朝向权限，只测原地旋转，无法追踪眼球或位置。传感器不可用时保留固定视角与手动操作。语音和手势事件需由宿主先识别。
3. **按需深入。** [渲染 API 与内存布局](docs/ENGINE.md#复用核心) · [宿主兼容性](docs/HOST-COMPATIBILITY.md) · [调试面板](examples/debug-panel/README.md) · [构建与回退](docs/RELEASE.md)

<a id="rg-场景预算--480--352"></a>

评估性能时，分开看绘制、提交和实际呈现。先看[场景预算与历史测量](docs/ENGINE.md#rg-场景预算--480--352)，再用自己的设备复测。[录屏实验室](reports/录屏与帧率.md)网页只统计浏览器绘制。

## [Misa 运动馆](index.html)

解压后打开 `index.html`，选择项目，拖动旋转，按空格暂停。若页面空白，检查同目录下的五个 `gym-*.js` 和 `gym-engine.js.map` 是否齐全。也可直接下载[独立网页](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-Gym.html)，或打开[演示包](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-showcase.zip)内的 `web/Misa-Gym.html`。

<a id="misa-松风--二十四式太极拳"></a>

在「经典演示」里按招式查看[二十四式太极拳](examples/characters/misa-taichi/README.md)，或下载[太极单页](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-TaiChi.html)。

[运动馆 API](examples/characters/misa-gym/README.md) · [四语 AIX 与下载说明](DOWNLOADS.md) · [SHA256SUMS](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/SHA256SUMS)

## [Misa 360 · 1,000 面全视角模型](examples/characters/misa-360/README.md)

<a id="角色模型"></a>
<a id="画风推荐"></a>

下载 [Misa 360](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-360.html) 或 [eye-v3](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-eye-v3.html) 后离线打开，拖到背面检查轮廓。要选模型，先对照[轻量骨架的画风](reports/rg-style-guide.md)和[完整网格](examples/characters/)，两者的绘制成本不同。

<a id="misa-3dof--空间动态缓存"></a>
<a id="misa-live--端上动态缓存--on-device-frame-cache--端末内フレームキャッシュ--cache-sur-les-lunettes"></a>
<a id="misa--动作切换试用--motion-preview--動作切替プレビュー--aperçu-des-mouvements"></a>

按场景选择[固定视角缓存](reports/dynamic.md)、[3DoF 重投影](examples/dynamic/SPATIAL.md)或[动作切换](reports/motion.md)。[历史示例和复测命令](docs/ENGINE.md#示例与复测)列出了各自的适用条件。

<details>
<summary>播放调度、动态限速与缓存</summary>

用 `createEyePlayback` 配置[动作预热与复用](examples/characters/misa-eye-v3/PLAYBACK.md)。在本地 `index.html` 的地址末尾加上 [`#mono3d-performance`](index.html#mono3d-performance) 可试动态限速。普通入口保持原节奏。`createResourceBudget` 可按预算释放资源。见[性能选项与回退](docs/PERFORMANCE.md)。

</details>

<a id="用-npm-安装运行-misa-热身"></a>
<a id="misa-live-mesh--逐帧实时三维"></a>

<details>
<summary>用 npm 生成 Misa Live Mesh 热身工程</summary>

[npm 上的命令行工具](https://www.npmjs.com/package/aiui-mono3d)单独发布，版本为 `0.14.0`。在自己的项目目录中运行，使用尚不存在的输出目录。四环和立方体示例无需安装它。

```sh
npm install aiui-mono3d@0.14.0
npx aiui-mono3d ./misa-live zh
```

支持 `zh`、`en`、`ja`，省略语言可生成三份工程。要生成法语版，在完整源码根目录运行 `npm run demo:live-mesh -- ../misa-fr fr`。[AIX 检查与模拟器预览](examples/characters/misa-live/README.md) · [RG 测量条件](reports/rg-live-mesh.md)

</details>

<a id="ai-skill"></a>

<details>
<summary>用 AI Skill 生成示例</summary>

[技能指南](skills/aiui-mono3d/SKILL.md)列出可选画风和接入方法。要锁定版本，请让 Codex 用 `$skill-installer` 安装 [v0.21.0 技能目录](https://github.com/EasonZhu1997/AIUI-Mono3D/tree/v0.21.0/skills/aiui-mono3d)。也可用 [Skills CLI](https://skills.sh/docs/cli) 安装仓库当前版本。

`npx skills add EasonZhu1997/AIUI-Mono3D --skill aiui-mono3d`

</details>

<a id="运行和修改"></a>
<a id="编译与校验"></a>

## 参与开发

首次运行完整测试或锁文件变更后，在源码根目录依次执行以下命令。仅验证渲染可直接运行 `node check.mjs`。

```sh
npm run setup:tests
npm test
```

修改引擎后按[编译与校验](docs/ENGINE.md#编译与校验)更新离线页。反馈问题时请附复现步骤、运行环境和录屏状态。

[贡献指南](CONTRIBUTING.md) · [更新记录](CHANGELOG.md) · [录屏实验室议题](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/1) · [性能反馈](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/new?template=performance.md) · [提交问题](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/new/choose)

<a id="致谢"></a>
<a id="示例资源"></a>
<a id="许可"></a>

## 许可与致谢

原创引擎和示例代码采用 [MIT](LICENSE)。素材请逐项核对。松风模型、动作、衍生角色和品牌仅随本项目演示，公开分发或另作他用前请向权利人确认[授权范围](examples/characters/misa-taichi/ASSETS.md)。其他角色、服装和动作以各自的说明为准。

Mint 的 [Black Stallion Horse](https://mint.gg/free-3d-models/black-stallion-horse) 仅底模为 [CC0](https://creativecommons.org/publicdomain/zero/1.0/)。[第三方实现与致谢](docs/ENGINE.md#致谢) · [Canvas Boost 许可](vendor/canvas-boost/LICENSE)
