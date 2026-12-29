# 双人网格舞台与变体预热

参见[混合场景与双人分屏](MIXED.md)了解前几层静止时的缓存、分屏复制条件、独立基线对照和回退方式。

这是两个独立的可选入口。双人舞台读取原始网格与骨骼姿态，使用通用 Mono3D 光栅器。变体播放器在单角色专用画布上复用已初始化的库存内核。现有 Stage、Gym、Eye 和默认构建均保留原路径。

在仓库根目录用本地 Node 24 生成单文件，输出必须为新文件。双击后可断网运行。素材均来自仓库的 [Misa eye-v3](../characters/misa-eye-v3/README.md) 与 [MIT 许可](../../LICENSE)。

```sh
node examples/stage-mesh/build.mjs stage-mesh.html
```

- 选择双人，暂停，勾选靠近并转动视角。保持暂停切换合批，可对照同一帧的前后遮挡与 draw 次数。默认逐网格、1×。第二个角色使用另一条原始动作，每秒取 60 个源样本，播放时钟目标为 40 Hz。
- 选择 R2 或实验 B，勾选预热，再点重新加载。重播和往返切换可查看实例命中。预热未完成时允许直接开播。两个单角色内核有各自的遮挡数据，只绘制它们自己的原始角色。

## 一个世界和一块深度面

`lib/stage-mesh.js` 导出 `characterMesh`、`createMeshBatch` 和 `createMeshStage`。使用方式见 [scene.js](scene.js) 和 [app.js](app.js)。以下示例中的 `renderer` 由 `loadMono3D` 使用仓库内 `assets/mono3d.wasm` 建立。`ctx` 是独占的 480 × 352 同步画布。调用方为网格保留从 4096 字节开始，到 65536 字节之前的工作区，`scratch` 至少为 65536。

```js
import {createPlayback} from '../../lib/playback.js'
import {createMeshStage} from '../../lib/stage-mesh.js'
import {trainingPair} from './scene.js'

const scene = trainingPair(groups, hello, jog)
const stage = createMeshStage(ctx, {
  renderer, ...scene, start: 4096, end: 65536, scale: 1, batch: true
})
const player = createPlayback({hz: 40, continuous: true, draw: stage.draw})
player.play({fps: 60, count: 150})
// 卸载时先停止时钟，再释放舞台。
function close() {
  player.dispose()
  stage.dispose()
}
```

`hello` 和 `jog` 是各含 150 行的 Float32Array，每行 28 个行优先 3 × 4 世界矩阵。构建脚本通过已有的 `eyeWorldPoses` 展开原始动作。角色的位置写入其骨骼的世界坐标，相机矩阵保持独立。通用内核使用自己的像素中心、近裁面和深度测试。光照使用角色的源法线与亮度，在世界坐标计算漫反射、轮廓光和高光。像素等价对照使用同一世界下的逐网格通用绘制。Gym ABI 1 另有自己的像素中心、光照和光栅规则。

- `layers` 按输入顺序绘制。每项的 `mesh` 包含 Float32Array 顶点 XYZ 与亮度、Uint16Array 局部三角索引以及可选的闭合前缀索引数 `solid`。蒙皮网格额外有每点一个 Uint8 骨骼槽 `slots`，可带 Float32Array 法线 `normals`。调用 `characterMesh(groups)` 可从原始角色分组得到这种格式。静态网格可与角色交错。
- 蒙皮层使用 `track: {fps, count, sample(row)}` 和可选的非负 `offsetMs`。按 `floor((elapsedMs + offsetMs) * fps / 1000 + 1e-6) % count` 取原始源行。采样器可以借出自己的解码区，舞台在下一次采样前复制 336 个 f32。切换动作、混姿和场景输入仍由宿主控制。适配器拒绝含 `from` 的过渡帧。
- `camera` 是 `{matrix, focal}` 或返回该结构的同步回调。所有层共用相机、世界逆深度单位和焦距。层上的可选 `matrix` 是同一相机下的完整固定模型视图矩阵，将单独调用原生 draw。不得把独立矩阵的平移揉进顶点来消除这次调用。不同相机、屏幕裁剪、像素层、外部材质或容纳不下单个网格时，构造器在开始帧前返回 `fallback(reason)` 提供的原控制器。未提供回退控制器时抛错。变更层配置需重建。
- `material` 可指定 256 项 Uint8 亮度表，槽零保持透明。相同网格和材质对象只保存一份只读源数据，独立姿态始终生成独立的工作顶点。只合并连续、材质相同、无独立矩阵的网格。保留三角形次序和等深时先画者获胜的规则。开放面后遇到闭合前缀、顶点总数超过 65536 或光照容量不足时分批。近裁面沿用原生 0.14 米规则。极端投影会拆批以保留单个网格的屏外剔除。
- `[start,end)` 是渲染器内存中独占的可覆写区域，起点 4 字节对齐，在深度工作区之前，并避开输出和其他计划。各批重用这一区域。额外合批预算 `maxBatchBytes` 限制所有重排索引和最大合批工作区之和，默认是区域长度的两倍。设为零退回逐网格。单网格所需的工作区、源快照、姿态行和固定帧缓冲分别统计。内存增长或分离后重建计划。
- `stage.stats()` 区分上传、完成提交、实际调用、分拆原因、退化次数、工作区、源快照、姿态和输出占用。失败的 flush 不算成功提交。`stage.pressure()` 释放可选索引、行缓冲和上传图像，后续按原顺序逐网格绘制。重新开启合批需重建。`dispose()` 终止适配器，外部时钟、pass 和 renderer 由调用方管理。

### 与统一深度绘制配合

已有 `renderPose` 回调的场景只需底层计划。合批助手不会开始、结束或提交画布。所有网格使用同一焦距。下例中 `poses` 为与条目顺序一一对应的 336 项 Float32Array 数组，静态条目可留空。原示例的 `staticMeshes` 在另一个互不重叠的区域。

```js
const plan = createMeshBatch(renderer, entries, {
  start: 16384, end: 65536, batch: true, maxBatchVertices: 1738
})
pass.renderPose(null, frame, null, p => {
  plan.draw(matrix, focal, p, poses)
  staticPlan.draw(matrix, focal)
  p.segment(segment, matrix, focal)
  p.tube(tube, matrix, focal)
}, {scale: 2, focal, lighting, outline})
```

直接传 `pass`、`lighting`、`outline` 到 `createMeshStage` 时，适配器会依据 `pass.capacity` 分批。仅使用通用内核时省略这三项。统一深度 pass 负责统一描边和最终降采样。未给角色帧自动添加光栅缓存，避免只凭单个角色的姿态命中整帧。

## 单角色实例及姿态行复用

```js
import {createVariantStage} from '../../lib/stage-variants.js'

const player = createVariantStage(ctx, {
  read, capacity: 2, maxBytes: 6 * 1024 * 1024, maxRows: 150,
  surface: {exclusive: true, retained: true},
  warmMs: 4, firstFrameMs: 25, playback: {hz: 40}
})
const jog = {character: 'eye-v3', kernel: 'r2', id: 6, row: 0, yaw: Math.PI / 2, zoom: 1.025}
player.prepare([jog, {...jog, row: 1}])
player.play(jog)
```

`read(path)` 同步提供可信包内字节，沿用 `qualityKernels` 的路径、长度和标记校验。仅接收 360 stock、eye-v3 stock、R2 和 B 的原始 1× 独占表面。角色和内核确定实例身份，源行定位到该实例内的只读姿态。运动、相机或转速变化都重新绘制，不复用旧画面。visibility、sectors 及 B 的 miss 表驻留在对应的线性内存中，按原内核的相机和行号规则启用。裁切、重拓扑、重定向和混姿网格均不得借用这些表。

- 调用 `prepare(list)` 时尚未播放。它在预算内建立实例、缓存行视图并试绘，不向画布提交。取 `warmMs` 和 `firstFrameMs` 的较小值作为检查时限。一次同步编译、解码或绘制无法中途打断，可能超时。预热失败通过 `onError` 单独通知，前台可重试。
- 代码模块与实例数量分别受 `capacity` 限制，实例按最近使用顺序淘汰。驻留上限 `maxBytes` 统计缓存实例的完整 Wasm 线性内存，行视图与遮挡表已包含在内。每实例最多保留 `maxRows` 个姿态视图。给时钟的姿态键使用独立的两块 648 字节缓冲，避免切换时旧姿态键继续引用已淘汰的内存。超出预算时跳过预热，仍可由活动的单个实例冷绘。活动但未缓存的内存、上传图像、JS 视图开销和引擎本地代码需分别看待。切换时新旧实例可短暂同时存在。
- `stats().variants` 提供行和实例命中率、降档次数、首帧及超预算次数、模块和驻留内存等。首帧从 play 请求到首次成功提交，单列准备时间。`copyDepth(new Uint32Array(480*352))` 复制最近成功提交的逆深度位，未提交时返回 false。
- `hide()` 与 `pressure()` 清理可选缓存及上传图像，活动实例保留以延续原时间线。`pressure()` 还会阻止再次缓存，直至调用 `resume()`。要释放活动实例调用 `dispose()`。独占画布切换给其他控制器前先卸载当前播放器。

### 持久画布的窄带上传

默认上传完整的 480 × 352 图像。只有播放器独占画布，宿主同步读取图像、保留上帧像素，且允许清空整个画布时，才像上例一样显式传入 `surface: {exclusive: true, retained: true}`。与已有 Eye 接口相同，两个条件都要成立。共享或无持久保证时省略 `surface`，每次会覆盖整个目标。需要保留其他图层时请使用单独的离屏画布。

- R2 和 B 使用原内核的 `present(..., false)`。若投影有越界风险，内核保留整帧输出。安全时仅传 x 从 144 到 335 的 192 × 352 条带，覆盖所有行，包括原来的角色轮廓。进入窄带前清空一次画布，离开时整帧覆盖。每次重新绘制完整颜色和逆深度。
- 上传能力由 `playback.host.bindContext(ctx)` 或 `playback.host.probeContext(ctx)` 提供。优先使用绑定的提交回调。显式禁止 flush 时不读取宿主的 flush。未提供 clearRect、明确禁用 clearRect 或 `surface.synchronous` 为 false 时整帧上传。缺少必要的创建或上传能力时，在清屏之前报错。
- 外部写入、手动清屏或上下文恢复后调用 `player.invalidate()` 重画当前时刻，暂停期间保持原姿态。可选分配失败时沿用同一帧的全图，清屏、上传或提交失败按原播放错误通道报告。发生窄带故障或 `pressure()` 后使用整帧，允许重试时调用 `resume()`。
- `stats().variants` 中的 `bandPuts`、`fullPuts`、`putBytes` 和 `clears` 记录完成的画布操作。flush 失败时实际传输量仍计入，成功提交单看 `stats().submissions`。`bandEnabled` 表示已经授权窄带，`bandBlocked` 和 `bandFailures` 单列窄带故障，压力状态看 `blocked`。

初次测量见 [MEASUREMENTS.md](MEASUREMENTS.md)，窄带复测见 [BANDS.md](BANDS.md)。
