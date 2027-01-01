# Mono3D 渲染与调试

**简体中文** · [English](ENGINE.en.md) · [日本語](ENGINE.ja.md) · [Français](ENGINE.fr.md)

[返回首页](../README.md) · [接入 Web 或 Ink](INTEGRATION.md)

以下命令从源码根目录执行，使用 Node.js 22 或 24。浏览器示例的模块路径也以源码根目录为准。Ink 示例另行注明页面路径。

## 四环对照

[首页的静态图](images/orbit.png)来自桌面 Chromium 中的[录屏实验室](../recording.html)。采集时用可控的动画时钟把首个绘制回调设在开始后 4.6 秒，关闭自动转头，偏航为零。暂停后切换画法，左右并排放置两张 480 × 352 画布，以黑色衬底显示透明区域。画法、计数和刻度是图注。画面没有经过眼镜光学系统，也不代表设备帧率。

在同一帧核对[页面逻辑](../examples/lab.html.in)和[两种画法共用的姿态](../examples/orbit.js)。在浏览器 ES 模块里传入画布上下文 `ctx` 和 `assets/mono3d.wasm` 的字节 `bytes`。两次调用会先后覆盖画布，想并排比较时请分别保存输出。

```js
import {
  tubeOrbit
} from './examples/tubes.js'
import {
  createOrbit
} from './examples/orbit.js'

const draw = tubeOrbit(ctx, 24)
draw(4.6, 0)

const orbit =
  await createOrbit(bytes)
orbit.draw(4.6, false, 0)
const frame =
  ctx.createImageData(480, 352)
frame.data.set(orbit.pixels)
ctx.putImageData(frame, 0, 0)
```

改用 `orbit.draw(4.6, true, 0)` 可以切到 1,536 个三角形的轻量网格，它与右图的精细网格共用运动轨迹。要改变环的粗细，调整 `rings` 中每组的第二个值，在根目录运行 `npm run demo` 后重新打开页面。用 AIUI 单页调试打开 [recording.ink](../recording.ink) 可做另一次对照。[录屏条件与限制](../reports/录屏与帧率.md)记录了绘制、提交与成片帧率的区别。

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

- `createTubes(capacity, focal)` 预分配线段工作区。每帧先 `begin()`，再调用一次或多次 `path(xyz, matrix, width, light, closed)`，最后 `draw(ctx, shine)`。坐标和线宽使用相同世界单位，矩阵为行主序 3 × 4 刚体变换。跨过 0.14 米近面的段会跳过。中点深度排序适合几十到几百段。Canvas 默认按从远到近的排序名次调节亮度。增减线段可能改变其他线段的亮度。
- 要让颜色保持稳定，可像四环示例一样用 `createTubes(capacity, focal, {lightRange: [4, 4.9]})`。`lightRange` 是 `[near, far]`，两个值均为有限数，单位为米，须满足 `0 <= near < far`，否则抛出 `RangeError`。线段中点的相机深度从近端到远端变化时，`light` 的系数从 0.92 平滑降至 0.42，超出范围时取对应端点值。深度模式忽略此选项。
- Canvas 按中点排序时，可先把每条长线分成 8 段或更多，并按拆分后的总段数设置 `capacity`。粗杆相交时，按[深度模式示例](../examples/shading-lab/README.md)用 `createTubes(capacity, focal, {depth: pass, vertices: reserved})`，在同一次 `pass.renderPose` 中绘制网格并调用圆管队列的 `draw()`。`HybridPlayer` 负责在序列回放与实时三维之间切换，不会自动修正遮挡。
- `new FramePacer()` 默认依次使用 40、30、20、15、10 Hz。传入 `{rates:[30]}` 可固定档位，传入 `{rates:[60,40,30,20,15,10]}` 可从 60 Hz 起自适应。每次 `ready(nowMs)` 为真后调用一次 `submit(costMs, poseId, warm)`。只在连续运动期间提供姿势编号，静止时省略。动作还没备齐时传 `warm=false`。在 `idleMs(nowMs, limitMs, reserveMs)` 返回的时间内小步准备下一动作。重新进入页面时 `reset()`。录屏开关由宿主控制。
- `reducePatch(xyz, indices, targetFaces, {locked:[0,3]})` 用于离线处理单一刚体和单一材质的小网格。返回保留顶点的原编号 `sources`、新三角形 `indices` 和每个旧点的归属 `root`。按 `sources` 复制属性。先分开不同骨骼、材质和 UV 接缝，锁定边界、眼角和握点。目标为软约束，按实际三角形数和轮廓验收。该工具不保证大网格拓扑或无自交。
- 测录屏文件时可选用 `node tools/video.mjs local.mp4 4 12`。需将 ffprobe 加入 PATH。用首个有效视频时间戳为零点，计算左闭右开的秒数区间。工具只读取本机文件。

## 三角形光栅器

包入口 `aiui-mono3d/mono3d.wasm` 继续提供与 0.16.1 相同的原始字节。`aiui-mono3d/mono3d-2x.wasm` 对应本树 `assets/mono3d.wasm`，支持原 1× 与优化后的 2×。内置示例采用该文件。回退可用 `assets/mono3d-016.wasm`，两版接口和输出约束相同。重建与对照见[构建检查](../tools/BUILD-CHECKS.md)。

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

## 固定镜头的动作回放

短动作需要重复播放、视角和光照固定时，可用 [bakeSequence 和 SequencePlayer](../lib/sequence.js) 离线渲染一次，在眼镜上只更新变化的像素。每段最多支持 256 种 RGBA 颜色，保留透明像素。实时转头、自由移动相机或临时换装仍然走原来的渲染路径。这个模块按需导入，不改变默认帧率。

运行 `npm run bench:sequence` 可逐帧核对三组马匹镜头，比较每帧耗时与缓存大小。[查看示例代码、RG 测量方法和结果](../reports/sequence.md)

[GLB 自动生成与混合渲染](../reports/hybrid.md) · [English](../reports/hybrid.en.md) · [日本語](../reports/hybrid.ja.md) · [Français](../reports/hybrid.fr.md)。跟练播放单绿序列帧，自由观察使用实时三维。可提前加载下一段，在空闲时间解码首帧，并按动作内容自动选择关键帧。转换工具需单独安装依赖，运行 `npm ci --ignore-scripts --prefix tools/glb` 后用 `npm run test:glb` 验证。

## RG 场景预算 · 480 × 352

**动态实体场景先按每帧合计 1,500 个三角形以内制作，录屏优先准备一档 750 面以内的模型。** 这是给美术的起始预算，750 面是待测的减面目标。两档都不保证 30 FPS。按每帧实际提交的所有实例累计，四边面拆成两个三角形，背面剔除前计数。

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

从 0.14.0 之前的版本升级时，一起更新 `assets/mono3d.wasm` 与 `lib/mono3d.js`。JS 接口不变。直接调用 Wasm 的项目需要将 `begin(scratch, scale)` 改为 `begin(scratch, scale, out)`，传入与 `finish` 相同的输出地址。

## 示例与复测

在仓库根目录运行 `npm run setup:tests`，再运行 `node bench.mjs --tubes --phases --jog --json`。保留原有马匹基准，另测四个深度圆环（共 96 或 192 段，1× 和 2×），列出准备、清屏、绘制和合成的耗时。Jog 按合成的 48 Hz 时钟回放侧视、转向和恢复，使用同步内存复制模拟画布。这些本机耗时无法推算眼镜显示帧率。

运行生成命令前选择新路径。浏览器回放、模拟输入和各份历史 RG 报告有不同的测试条件。评估新场景时，记录设备、视角、录屏状态和采样倍率。历史数据无法预测松风的设备表现。

- [马匹演示](../demo.html)沿用[独立场景](../examples/horse.js)。[光照与深度](../examples/shading-lab/README.md)可以在同一姿态下比较描边、线段与网格。离线减面用 [reducePatch](../lib/lod.js)。
- [双人舞台](../examples/stage-lab/README.md)与[网格合批](../examples/stage-mesh/README.md)适用于多角色。查看[画质档位](../examples/stage-lab/QUALITY.md)，运动馆支持 1× 与 2×，eye-v3 与 360 保留 1×。2× 采样缓存需要显式开启。
- [运动馆](../examples/characters/misa-gym/README.md)与 Dynamic 默认共用输入。构建时用 `MONO3D_STAGE_INPUT=0` 恢复旧按键映射，用 `MONO3D_STAGE_INPUT=1` 为宿主已识别的手势生成 Ink 回调。[播放恢复](PLAYBACK-RECOVERY.md)说明一次性进度的适用条件。[动作分片](../examples/assets/README.md)与[相交检查](../tools/inspect/README.md)可单独接入。
- [渲染选项与回退](../examples/characters/RENDERING.md)覆盖重复帧复用、双缓冲和 [eye-v3](../examples/characters/misa-eye-v3/README.md) 的 R2 缓存，B 遮挡实验默认关闭。用 `performance:true` 开启 [`createPlayback` 动态限速](PERFORMANCE.md)，用 `adaptiveCache:true` 减少 Eye 低命中时的写入。`npm run test:performance` 检查恢复，`npm run bench:performance` 用虚拟时钟重放负载。按秒查看[时间线](../tools/rg-trace/TIMELINE.md)。
- [Live Mesh](../examples/characters/misa-live/README.md)逐帧计算明暗与遮挡，配有[历史记录](../reports/rg-live-mesh.json)。运行 `npm run demo:spatial -- ../misa-spatial` 可试[空间缓存](../examples/dynamic/SPATIAL.md)。[RG 对比](../reports/rg-comparison.md) · [逐秒数据](../reports/rg-comparison.json) · [实时绘制](../reports/rg-realtime.md)。
- 用 `npm run demo:trajectory -- ../misa-replay` 重放转头轨迹。用 `npm run demo:showcase -- ../mono-showcase` 比较[直接提交与双缓冲](../lib/showcase.js)。不同场景单独计时。

用 `npm run test:rg-trace` [离线复算 RG 单页记录并测试播放与缓存](../tools/rg-trace/README.md)。可换用自己的时间记录，无需眼镜或课程素材。

`createEyePlayback(ctx, wasm, {adaptive:true, reuse:true})` 可开启按负载调速、前两片精确色深复用和余量预热。[接入与回退](../examples/characters/misa-eye-v3/PLAYBACK.md) · `npm run bench:reuse` 对照主机开销。全新姿态的首次绘制可能更慢。

### 生成离线网页和 Ink 工程

起始模板见[接入指南](INTEGRATION.md)。[技能指南](../skills/aiui-mono3d/SKILL.md)的四款轻量角色共用原地跑动作。用 `node skills/aiui-mono3d/scripts/create.mjs ./mono3d-demo --style monkey` 生成 `preview.html` 和 `app`，通过 `--fps 60` 可将默认目标从 40 改为 60。嵌入时由宿主调度 `runner.draw(elapsedSeconds)`。这些是目标值，实际表现见[画风对照](../reports/rg-style-guide.md)和[逐秒数据](../reports/rg-styles/results.json)。

```sh
npm run preview:gym -- ../Misa-Gym.html
npm run demo:gym -- ../Misa-Gym-zh zh
npm run preview:taichi -- ../Misa-TaiChi.html zh
npm run demo:taichi -- ../Misa-TaiChi-zh zh
npm run preview:misa-360 -- ../Misa-360.html
npm run demo:misa-360 -- ../misa-360-zh zh
```

在[完整太极 Ink 应用](../examples/characters/misa-taichi/README.md)中，主动暂停后若宿主关闭页面，使用同一版本、语言和动作包可恢复一次暂停时间，视角回到正面。主动返回会清除进度。此功能需要应用私有存储。

### 旧版示例

- [Misa 360 历史版](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/v0.15.1) · 松风 v0.15.2 [实录](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.2/Misa-TaiChi.mp4)与[动画 GLB](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.2/Misa-TaiChi.glb) · [素材范围](../examples/characters/misa-taichi/ASSETS.md)。
- [端上逐步缓存](../reports/dynamic.md)用 [createDynamicPlayer](../lib/dynamic.js) 和 [PoseCache](../lib/pose-cache.js) 复用固定视角下当前动作的帧，换动作时重算。用 `npm run demo:dynamic -- ../misa-cache` 生成网页和四语工程。[历史发布](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/dynamic-preview-1) · [网页](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live.html) · AIX [中文](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live-zh.aix)、[English](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live-en.aix)、[日本語](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live-ja.aix) · [法语版从源码生成](../reports/dynamic.fr.md#intégrer-son-propre-moteur)。
- [动作切换](../reports/motion.md)可比较自适应与固定 60 的预热和升帧。用 `npm run demo:motion -- ../misa-preview` 生成工程。[历史发布](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/motion-preview-1) · [网页](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/motion-preview-1/Mono3D-Misa.html) · [Misa 4,062 的单独许可说明](../examples/characters/misa-4062/README.md)。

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

可选的展示模块收录了 Steven 的 [Canvas Boost 0.4.0](../vendor/canvas-boost/canvas-boost.js)，附[原版 MIT 许可](../vendor/canvas-boost/LICENSE)。Misa Live Mesh 也使用它做双缓冲。动态缓存跟练与轨迹包不包含该模块。Chuzhao3D 用于研究与对比，未随引擎分发。也谢谢每一位愿意在自己的设备上跑一遍四环、反馈掉帧或提交修复的朋友。

## 示例资源

演示马匹基于 Mint 的 [Black Stallion Horse](https://mint.gg/free-3d-models/black-stallion-horse)，底模按 [CC0](https://creativecommons.org/publicdomain/zero/1.0/) 授权。此说明只涉及马匹底模。马术大师的课程、业务流程、账号配置和 AIX 安装包均未包含在本包内。

## 许可

本仓库的原创代码采用 [MIT](../LICENSE) 许可。马匹底模保留上面的 CC0 来源说明。原演示页内的品牌图标不属于代码许可范围。贡献时请只提交有权公开的代码与素材。

[品牌图标](../assets/brand/)与松风模型、动作和衍生角色资源的使用范围见 [ASSETS.md](../examples/characters/misa-taichi/ASSETS.md)。其他素材请查阅对应目录的声明。
