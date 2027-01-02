# 按动作时钟播放 Misa eye-v3

直接呈现的 `r2` 默认读取预生成的全行核 `r2-turn.wasm`，可用 `--stock-kernel` 回退到 `r2.wasm`。定时播放器的默认核仍为 `r2.wasm`。直接呈现页可另选 [`--smooth-turn`](TURN.md) 开启自动半行绘制。该选项默认关闭。全行和半行都不额外限帧，CPU 占用可能上升。加 `--turn-hz=30` 可恢复原来的转向上限。持续慢帧时会隔行绘制，细线可能断续或变粗。耗时持续回落后可在转向中恢复全行，停转或暂停立即恢复。加 `--no-half-rows` 可保持全行。下文介绍定时播放器。

## 选择调度与精确复用

通过 `performance:true` 单独开启短时负载分档。真实入口、阈值、恢复规则与资源用量见[性能与回退](../../../docs/PERFORMANCE.md)。

```js
import {createEyePlayback} from 'aiui-mono3d/misa-eye-v3/playback'

const player = createEyePlayback(ctx, r2Exports, {
  hz:40, adaptive:true, phaseMs:7,
  reuse:{limit:16*1024*1024}, warmMs:4
})
player.play([{id:0,durationMs:400},{id:1,durationMs:400}])
// player.hz、player.cacheBytes、player.cacheStats 可在播放中读取。
```

- `adaptive` 与 `reuse` 可独立开启。省略两项仍使用原来的 44 Hz 时钟和 R2 单片缓存。`npm run demo:misa-eye-v3 -- new-demo zh adaptive` 生成可独立运行的示例，把末尾配置改成 `timed` 即可在另一个新目录生成原调度示例。`createGym` 同样支持 `adaptive`、`hz` 和 `phaseMs`。
- 定时页的角度默认按整度显示。只更新变化的角度或动作名，两者同时变化时合并为一次 `setData`。按键转向仍使用实际偏航角。用 `node tools/misa-360.mjs --eye-v3 new-turn zh timed --turn-hz=30 --angle-step=5` 可生成对照页，连续转动时限制调度频率，读数按 5° 分档。停止转动后回到原调度。两个开关各自独立，均不代表实际图层帧率或单核 CPU 占用。
- 在独占 480 × 352 画布的 R2/B 实时转向路径，`turnStrips:true` 可开启窄条上传。直接调用时用 `actor.configure({turnStrips:true})`。默认关闭，stock 不变。每帧仍按原姿态、相机和角度完整计算颜色和深度。仅窄条池的像素存储上限为 4 MiB，进入时释放普通上传缓冲，退出时清池。压力通知后等待显式恢复。RG 静置转向对照中传输量较低，但帧率改善尚未证实。用 `turnStrips:false` 或省略该选项回退。
- `createPlayback` 开启自动调速后按 40 → 30 → 15 或显式 30 → 15 → 10 Hz 反馈实际工作时间。常规判窗为 1.5 秒，满 650 毫秒即可因平均工作超过周期的 78% 降档，长停顿可更早触发。升档需达到高一档周期 71% 以下并持续至少 1.8 秒，还要满足迟到与停顿限制。用定时器的应用可单独调用 `FramePacer.sample`，同一实例只使用一种时钟入口。原有 `ready/submit` 的显示脉冲判据保持不变。
- 有效源频率和调度频率分开。30 或 40 同频时将目标放到下一格内 7 毫秒，40 档读取 30 或 32 Hz 时每 3 或 4 格可插入一次半格显示机会。固定相机、有稳定姿态键的持帧无需重画。运动相机仍可更新。60 Hz 源按实际课钟选行。降低档位不会放慢动作。设 `phaseMs:0` 关闭偏移。
- 只在可复用的静态视角保存最后两片及本片的精确色深矩形。命中后把记录移到当前片。公开 R2 轨道不同动作编号的姿态集合互不相交，若短片列表在两次切换内没有相同动作，直接走实时路径。已过两次切换且查询不少于 96 次时，若省下的光栅化不足一成，本列表停止缓存。这是主机开销保护，可用 `play` 重新开始。
- 局部命中且前景耗时小于 10 毫秒、前一次未命中不超过预算、距目标还能预留 6 毫秒时，最多预热一个未来样本。跨片命中和预热命中不触发连锁预热。同步计算无法中途抢占，超过预算会关闭本轮预热。`warmMs:0` 仅关闭预热。调用 `pressure()` 释放并停止缓存，`invalidate()` 在修改资源和画布后强制重绘。不要在播放器之外改写同一个 Wasm 实例。
- `cacheStats.bytes` 计入颜色、深度、姿态键和每项 256 字节的记账余量。默认上限 16 MiB。固定 Wasm 内存、画布上传缓冲、运行时对象开销及垃圾回收峰值另计。未命中会增加保存成本。`npm run bench:reuse` 在主机比较实际 R2 光栅化及画布复制，按合成时钟选姿。`npm run test:rg-trace` 另行复算[历史应用样本](../../../tools/rg-trace/README.md)。

### 低命中时自动退避

在 R2/B 中设置 `reuse:{limit:16*1024*1024,adaptive:true}` 可启用自适应缓存。顶层的 `adaptive` 单独控制调速。缓存开关不改变播放时钟、相机角度、采样行或色深精度。移除内层 `adaptive` 即恢复上面的 96 次策略。

1. 先检查两次切换内的同动作片段，考虑源时间偏移和循环边界。短片区间不相交时直接绘制。持续转向时也直接绘制。手动连续改视角时，先绘制两次再尝试缓存。行号和片段起点只用于估计复用机会，命中仍要求完整姿态字节及渲染状态相同。
2. 每轮至少观察 48 次绘制和两次切换，最多观察 96 次。真正省下的光栅化不足一成，或连续四次无法存入时，释放快照，先直接绘制 96 次。连续低收益时等待次数加倍，最多 384 次。退避期间若最近两个片段起点中有相同行和角度，允许提前重试。连续无法存入时仍等满本轮。压力和分配失败须显式恢复。
3. 本轮已经省下至少两次光栅化且占比达到一成时，才允许按原有时间预算预热。预热命中计入 `warmHits`，不抵扣预热本身的工作。

`cacheStats.queries` 和 `warmQueries` 分别记录前景与预热的实际查表次数。`bypassed` 统计自适应策略下绕过查表的绘制次数，`warmSkips` 记录因收益不足而拒绝的预热，`backoffs`、`cooldown`、`retries` 分别表示累计退避次数、剩余等待次数和已开始的重试轮数。`keyBytes` 统计复制的姿态键，`savedBytes`、`restoredBytes` 统计色深快照双向复制，`stagedBytes` 统计打包缓冲中的深度暂存与颜色复原，`clearedBytes` 统计恢复时清零的平面字节。原生颜色快照已包含在保存量中。

资源管理只登记播放器一次。`player.resourceStats()` 返回 `{bytes,peak,limit,blocked,disposed,lastError}`。快照、单片缓存和可选转向条带池由不同路径互斥使用，因此峰值和上限均取最大值。固定 Wasm 和画布上传缓冲另计。调用 `pressure()`、`resume()`、`dispose()` 统一管理内部缓存。

用 `node --test tools/raster-adaptive.test.mjs` 检查回归。用 `node --expose-gc tools/raster-adaptive-bench.mjs <可信旧版目录> 10 r2` 比较相同 Wasm、源行和截止时间，末尾换成 `b` 可测实验内核。JSONL 逐轮保留前 96 次和完整 384 次调用的墙钟、线程及进程 CPU 微秒，包含提交后的同步预热。前景耗时截至 `onSubmit`。像素、深度与传输量另跑，不计入耗时。主机计时和接口字节均不能推算眼镜帧率或 GPU 实际流量。

### 运行状态、失败与恢复

播放默认沿用 stock 工程，`timed` 和 `adaptive` 必须显式选择。应用直接传 R2/B 内核时，`reuse:false` 关闭跨片色深复用，仍可用原单片颜色缓存。设 `liveOnly:true` 关闭两种缓存。沿用原缓存策略时，低收益退出在同一列表内持续有效，`invalidate()`、隐藏和恢复不会重新尝试该列表。显式 `play()` 才重算资格。压力或分配失败会阻止重新填充，待宿主确认可用空间再调 `resume()`。此操作不绕过列表策略。预热的一般错误只暂停预热。销毁后恢复返回 false。

`stats()` 返回累计提交、跳过、预热、错误、目标频率、运行时间与缓存状态。实际前景查表量读 `cacheStats.queries`。没有有效键时也可能记一次 `misses`，直接绘制也可能在播放层返回 `hit:false`。宿主自行提供 `events` 时可接入 [内存、可见性及功耗事件](../../../docs/HOST-COMPATIBILITY.md)，销毁时自动退订。通用播放器的 `profile` 可配置 `hz`、`adaptive`、`phaseMs`、`warmMs`、`lowPowerHz`、`onDemand` 和 `sustainedLoad`。只有显式启用按需重绘、单片单姿态循环且相机静止时才休眠。

### 限速和连续负载

调用 `setLowPower(true)` 会关闭预热，并以当前档和 `lowPowerHz` 两者中的较小者限制调度。默认上限为 15 Hz 或更低的配置频率。限速保留起帧时钟，并在节能时记录最近一秒的同步绘制返回时间。15 Hz 时要等第 15 个之前的真实提交满一秒才允许下一次自动绘制，避免先慢后快的上传在滑动一秒内挤入第 16 次提交。非整数频率仍按原周期排程，滑动一秒内的上限向上取整。30 ms 短片切换、混合、重新选择和转动视角共用同一组时隙。迟到后直接按源时钟取姿，不追补。片尾在下个可用时隙画出末姿并通知一次。暂停中的手动重绘和内存压力解除后明确标为 `surfaceLost` 的画布修复仍即时执行。这些显式修复可能打破单秒上限，后续自动播放仍会把它们计入预算。提交以同步绘制返回为准，不能据此推算光学刷新率。

```js
import {batteryPower, PlaybackMetrics} from 'aiui-mono3d'
import {createEyePlayback} from 'aiui-mono3d/misa-eye-v3/playback'

const metrics = new PlaybackMetrics()
const player = createEyePlayback(ctx, r2Exports, {
  metrics, adaptive:true, hz:30, warmMs:0, lowPowerHz:15,
  sustainedLoad:{afterMs:120000, recoveryMs:60000, busyRatio:.8, recoveryRatio:.55},
  events:{onLowPower:batteryPower(navigator)}
})
player.play(6)
// 在同一前台测量窗口结束时读取
const report = metrics.report(player.now(), player.stats())
player.dispose()
```

持续负载策略默认关闭。设为 `true` 时采用上例阈值。每满一秒，以绘制、提交回调及同步预热的总用时除以前台采样跨度。连续 120 秒达到 80% 后限速。恢复要连续 60 秒同时满足实际占用和按原目标频率估算的占用不超过 55%，以免只因降频就立即升档。判定在完整采样窗结束时发生。暂停、隐藏、回拨、超过 600 ms 的空档和外部限速都会截断累计判窗，保留已触发的保护。切片不会清除高负载证据。普通自适应的快速过载反馈仍独立工作。

`report.load` 记录播放器生命周期内的进入和退出次数、最近完整判窗的 `duty` 和 `projected`，以及正常、自动限速、外部限速三个阶段的活跃时间、同步工作时间、采样数和提交数。它排除暂停期间的手动画面和未完成的回调。外部限速期间不评估自动恢复。重置指标采集器不会清除播放器累计值。实际图层呈现仍需单独输入。

### 每档同步工作预算

下表用单帧中位毫秒数乘以目标 Hz 再除以 10，估算同步工作占用一个线程的百分比。桌面为 M1 Pro、Node 24.14.0 运行 `node bench.mjs --json`，马匹全身 1× 的中位 2.062 ms、P95 2.275 ms。眼镜列取 `1121170` 的两轮独立 R2 调试页，固定 90° 高命中 0.416 ms，24°/s 转向零命中 19.074 ms。实际设备可能无法维持表中频率。

|目标 Hz|桌面 1×|RG 固定|RG 转向|预热建议|
|---:|---:|---:|---:|---|
|10|2.1%|0.4%|19.1%|关闭|
|15|3.1%|0.6%|28.6%|关闭|
|20|4.1%|0.8%|38.1%|负载分档中的过渡档，关闭预热|
|30|6.2%|1.2%|57.2%|低端先用 `warmMs:0`|
|40|8.2%|1.7%|76.3%|固定视角且有余量时至多 4 ms|
|44|9.1%|1.8%|83.9%|转向关闭，静态先测余量|
|48|9.9%|2.0%|91.6%|仅作直接路径实测对照|

同步时间不含宿主其他线程的合成、布局和常驻负载。上述 RG 固定和转向场景的实测进程单核等效 CPU 分别约 61% 和 117%，须另行验收。表中估算不能用于认定达到单核 80%、有效 40 FPS 或耗电目标。20 Hz 一行按同一历史数据推算。启用短时分档后，只要仍低于目标频率就暂停预热，恢复到目标频率后再检查每帧的余量。

默认仍提交每帧。独占画布和两块 Wasm 工作面、内容跨提交持久时，才可传 `surface:{exclusive:true,retained:true}`。同一驻留结果可跳过实际提交，`unchanged` 单独计数。仅当宿主同步读取且独占时才传 `surface:{exclusive:true,synchronous:true,ImageData}`。初始化探测、真实视图身份或实际上传任一失败均回到原生复制。画布被清空、外部改写或丢失上下文后必须 `invalidate()`。

`onError(error,{phase,frame,consecutive,fatal})` 为可选同步通知。连续三次前台失败会停止并释放定时器和显示回调。原画已提交时，观察器失败不会回滚画面。显式 `play()` 可以重试。预热、重置、结束或错误通知自身的异常不会切断有效的新播放。回调中切换、隐藏或销毁后，旧回调失效。通用 `createPlayback` 的 `now()` 可用于记录输入与查询指标，与内部校正时钟一致。回退在下一次受控入口执行重置。回调间空闲至少 600 ms 会清空反馈窗口，真正的长帧仍参与过载判定。`preserveTime` 仅保留时间位置，要求片段边界与循环方式一致。

### 接入自己的模型

```js
import {createPlayback, RasterCache} from 'aiui-mono3d'

const cache = new RasterCache()
const render = frame => renderer.renderPose(cache, frame, renderState(), r => {
  // 每次提交完整、可独立清屏的场景。draw 会投影并改写顶点。
  drawFreshMeshes(r, frame)
})
const loop = createPlayback({
  adaptive:true,
  onReset:() => cache.clear(),
  draw(frame){
    const result = render(frame)
    present(renderer.pixels)
    return result
  }
})
loop.play(clips)
```

`renderer` 是 `loadMono3D` 的结果。应用提供 `clips`、`drawFreshMeshes` 和 `present`。`clip.poseKey(row)` 返回完整不可变的有类型数组，键长计入缓存预算。超过 4 KiB 仍可缓存，键缺失、非视图或超出预算时直接重绘，`skippedKeys` 记录旁路次数。哈希仅作索引，命中仍复核类型与每个字节。`renderState()` 必须返回 `{camera,geometry,material,lighting,depthState,generation}`。相机是完整的有限数值序列，包含投影参数。其余字段是不可变身份或版本号，分别涵盖几何与场景、材质、光照、深度条件和资源代次。原地修改后必须换版本并调用 `loop.invalidate()`。有外部深度输入、动态遮挡或副作用时走实时路径。1× 恢复完整 RGBA 和原深度位，混合与 2× 直接绘制。`renderPose` 完成一次完整提交准备，之后直接使用 `pixels`，无需再调用 `finish`。用 `warm:frame => renderer.renderPose(cache,frame,renderState(),r => drawFreshMeshes(r,frame),{warm:true})` 增加可选同步预热。回调只能写工作面，禁止提交画布或推进业务。

资源可由 `AssetLoader` 做分片及整体校验，`AssetSlot.generation` 在发布和重置时递增。已有低频轨道时，可用 `await loop.prepare(loadVerifiedTracks,{preserveTime:true,timeoutMs:5000,signal})` 在原时刻切换到已验证的高频轨道。要求分段边界和循环模式不变。加载器应检查收到的 `stale()` 并响应同一个中止信号。超时按提交前检查，调用方负责停止后台工作。校验失败抛错，旧轨继续。显式 `play` 可切回原轨。引擎不会从相邻图像推算新姿态。

[播放器](playback.js) · [通用调度](../../../lib/playback.js) · [测量](../../../lib/playback-metrics.js) · [姿态混合](../../../lib/rigid-blend.js) · [内核选项](../RENDERING.md) · [MIT](../../../LICENSE)

## 在运动馆切换动作

沿用 480 × 352 独占画布。以下示例从仓库根目录引入 ES 模块。每个角色使用自己的 Wasm 实例。`ctx` 是已经取得的二维上下文。`r2Bytes` 是本目录 `r2.wasm` 的字节。需要测量从按键到首帧的完整耗时时，在处理输入时记录 `inputAt`，包括随后等待资源的时间。

```js
import {createEyePlayback} from './examples/characters/misa-eye-v3/playback.js'
import {PlaybackMetrics} from './lib/playback-metrics.js'

export async function openGym(ctx, r2Bytes, inputAt = performance.now()){
  const {instance} = await WebAssembly.instantiate(r2Bytes, {})
  const metrics = new PlaybackMetrics()
  const actor = createEyePlayback(ctx, instance.exports, {hz:44, zoom:1.025, metrics})
  actor.select(0, {inputAt})
  return {
    focus(id){actor.select(id, {matchPhase:true})},
    turn(radiansPerSecond){actor.setView({turn:radiansPerSecond})},
    pause(value){actor.setPaused(value)},
    onHide(){actor.hide()},
    onShow(){actor.show()},
    onUnload(){actor.dispose()},
    report(){return metrics.report(performance.now())}
  }
}
```

异步挂载时由页面核对实例是否仍然有效。隐藏页不要启动播放器，卸载时销毁。`play` 和 `select` 同步尝试首帧。`select(0)` 用于反复到来的同一焦点通知，焦点不变时保持原进度。`play(0)` 显式重新开始。0 至 7 对应 Hello、March、Target、Knee、Curl、Open、Jog、Easy。正常动作 150 行，Easy 300 行，原轨均为 60 Hz。`setView({yaw,pitch,turn,zoom})` 以弧度和弧度每秒为单位，`turn:0` 停止自转。画布被清空时调用 `invalidate()`。

## 循环与过渡

以下示例保留每 6 秒切换一次的节奏。播放迟到时，直接取当前段和当前姿态。固定分段的 `yaw` 优先于全局视角，手动转向时可省略它。

```js
const actor = createEyePlayback(ctx, r2Exports, {zoom:1.025, blendWasm:stockExports})
actor.play([
  {id:0, durationMs:6000, yaw:0, blendMs:160},
  {id:6, durationMs:6000, yaw:Math.PI/2, blendMs:160}
])
// 手动切到快走，保留归一化的动作相位。
actor.play(1, {matchPhase:true, blendMs:120})
```

- `durationMs` 指该段占据的时间，默认一个源周期。段内 `loop:false` 会停在最后一行。`play(list,{repeat:false})` 只播放一轮列表，最后一段结束后停止调度，触发构造选项 `onEnd(frame)`。
- `offsetMs` 指起始源时间。`matchPhase:true` 用上一动作当前相位选择新动作的起点。手动过渡从上次实际提交的姿态开始，支持混合中途再次切换。定时过渡的两条轨道继续按时钟推进。过渡包含在目标段时长内。已经编好衔接轨的动作可把它作为单独一段播放，关闭额外混合。
- `blendMs` 默认 0。启用时传入独立原版 `misa-eye-v3.wasm` 的 `stockExports`。中间姿势使用全量双面绘制，避免使用仅对源行有效的 R2/B 遮挡表。混合器临时借用专用实例的一行，绘制后立即恢复，原始播放轨道不写入。`actor.canBlend` 为假时直接切换。关闭混合可省下这个实例及过渡运算。
- `blendRigidPose(a,b,t,out)` 对一组行主序 3 × 4 矩阵逐个做短弧四元数插值，线性插值位移和正轴缩放，保留眨眼。中间值拒绝反射、奇异轴和明显剪切。它不求解脚底接触或骨架关节约束。跨动作组合仍需检查姿态和足部接触。

## 接入其他角色

```js
import {createPlayback} from './lib/playback.js'

const player = createPlayback({
  hz:44,
  draw(frame){
    const image = frame.clip.lookup(frame.row)
    if(!image) return false
    ctx.putImageData(image, 0, 0)
    ctx.flush?.()
  }
})
await player.prepare(async stale => {
  const track = await loadTrack()
  if(stale()) return
  return {
    count:track.rows.length, fps:track.fps,
    poseKey:row=>track.rows[row], lookup:row=>track.image(row)
  }
})
```

`loadTrack`、`track.image` 和实际资源由应用提供。`prepare(load)` 等待新资源时允许旧动作继续，切换、隐藏或卸载后丢弃过期结果。已经准备好的轨道可直接 `play(clip)`。`draw(frame)` 同步提交，缺数据返回 `false` 并保留上一画面。首帧成功前锁住第一个姿态，此后迟到按实际时间选姿。返回 `{hit,poseKey}` 可指定本次缓存结果和实际提交姿态。混合时用 `frame.from`、`frame.weight` 和目标 `frame.row` 绘制，并返回混合后的姿态键。`onSubmit(frame,{at,hit,poseKey,costMs})` 只在成功后触发。

`poseKey(row)` 应提供不可变的数值、字符串或定型数组，内容相同的姿态必须得到相等的键。不能把行号、时间、视角、相机缩放或绘制次数当作真实姿态。eye-v3 直接比较 27 组原始矩阵的 324 个 int16 元素，第 112、113 行在静止机位只画一次。动态机位可传 `continuous:true` 继续重绘相同姿态。任意低采样率的源轨按自身的行边界推进。

默认使用 `performance.now()` 和一个截止定时器。有显示回调时再保留一个脉冲，任一回调迟到，另一路仍可按时钟推进。二者都停止时无法自行唤醒，宿主可在恢复时调用 `pulse()` 或 `show()`。单调毫秒时钟、定时器和可选显示回调可用 `host` 注入，接口见[固定时钟](../../../tools/playback-fixtures.mjs)。调度暂停或切出时冻结进度，清除挂起任务。切回时重绘并从原进度继续。

## 读数与回退

`PlaybackMetrics` 可选。一次采集建议覆盖一段连续可见时间，另起一段前 `reset()`。若跨暂停或隐藏记录，间隔包含后台时间。默认 4,096 个样本，四个时间数组共 128 KiB。超限的序列继续计总数，标出 `truncated`，间隔和滑窗返回 `null`。

| 字段 | 含义 |
| --- | --- |
| `inputToFirstMs`、`inputToChangeMs`、`firstToChangeMs` | 最近一次请求至首个提交、请求至首次不同姿态、两者的时间差。首帧后一直不动时后两项为空。 |
| `submit`、`pose`、`layer` | 提交、相邻实际姿态变化、独立图层呈现。首帧仅建立比较基准。未提供姿态键或独立呈现时间时，对应序列为空。 |
| `worst1s`、`worstAtMs` | 所有完整一秒窗 `(t,t+1000]` 中的最低计数及其相对起点。少于一秒返回空。 |
| `longestMs`、`p95GapMs`、`p95DrawMs` | 最长间隙包含采集起止处的静默。相邻事件间隔和同步绘制耗时分别按最近秩取 P95。 |
| `hits`、`lookups`、`hitRate` | 明确返回命中或未命中的绘制中，实际命中的次数、查询次数和比率。 |

只有拿到同一时间轴上的独立图层时间戳后才按序调用 `metrics.present(at)`。同一时间戳会去重。画布提交、回调和屏幕呈现没有逐帧关联时，无法确认每个姿态都到达显示层。诊断时可用 `metrics.report(now)` 分别检查这些序列。

保留 R2 作为对照。实验 B 需要显式传入 `b.wasm`，切回 `r2.wasm` 可保持相同视角和调度。R2 的原画缓存仍受 32 MiB 像素预算限制，改变机位、切换动作或隐藏时失效。传入原版 `misa-eye-v3.wasm` 可关闭该缓存。完全回退调度时继续使用既有 [DirectMisa](../misa-360/direct.js) 和 [createDirectShowcase](../../../lib/rg-direct.js)。

## 自动复验

```sh
node --test tools/playback.test.mjs
node tools/playback-bench.mjs ../new-playback-results
```

基准需要一个新目录。`summary.json` 汇总固定时钟、每组六轮交替顺序的进程 CPU 用时以及独立的 Node 实时定时器结果。`*-frames.json` 保留源行、角度、命中和换姿，`*-pairs.json` 保留每轮用户态、系统态、墙钟，`*-node-timers.json` 保留实时回调与绘制耗时。每个场景都把 R2、B 合成后的 RGBA 与原版逐字节比较。校验在计时之外。`direct` 仅重画相同帧列，`r2` 和 `b` 包含调度与测量，均使用内存画布。每轮清空缓存。固定时钟不测首帧耗时和光栅耗时。

可选第二个位置参数为本地脉冲 JSON，每行形如 `[相对时间的百分之一毫秒,类型,...]`，类型 1、2、3 表示显示脉冲。`pulseOnly` 故意丢弃全部定时器，只用前 32 秒的脉冲唤醒。回放未测眼镜图层、宿主 CPU 或功耗，不能证明设备帧率达标。仓库无需任何私有轨道或追踪文件。
