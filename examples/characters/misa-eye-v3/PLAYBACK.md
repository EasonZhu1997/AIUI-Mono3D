# 按动作时钟播放 Misa eye-v3

## 选择调度与精确复用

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
- `createPlayback` 开启自动调速后按 40 → 30 → 15 或显式 30 → 15 → 10 Hz 反馈实际工作时间。常规判窗为 1.5 秒，满 650 毫秒即可因平均工作超过周期的 78% 降档，长停顿可更早触发。升档需达到高一档周期 71% 以下并持续至少 1.8 秒，还要满足迟到与停顿限制。用定时器的应用可单独调用 `FramePacer.sample`，同一实例只使用一种时钟入口。原有 `ready/submit` 的显示脉冲判据保持不变。
- 有效源频率和调度频率分开。30 或 40 同频时将目标放到下一格内 7 毫秒，40 档读取 30 或 32 Hz 时每 3 或 4 格可插入一次半格显示机会。固定相机、有稳定姿态键的持帧无需重画。运动相机仍可更新。60 Hz 源按实际课钟选行。降低档位不会放慢动作。设 `phaseMs:0` 关闭偏移。
- 只在可复用的静态视角保存最后两片及本片的精确色深矩形。命中后把记录移到当前片。公开 R2 轨道不同动作编号的姿态集合互不相交，若短片列表在两次切换内没有相同动作，直接走实时路径。已过两次切换且查询不少于 96 次时，若省下的光栅化不足一成，本列表停止缓存。这是主机开销保护，可用 `play` 重新开始。
- 局部命中且前景耗时小于 10 毫秒、前一次未命中不超过预算、距目标还能预留 6 毫秒时，最多预热一个未来样本。跨片命中和预热命中不触发连锁预热。同步计算无法中途抢占，超过预算会关闭本轮预热。`warmMs:0` 仅关闭预热。调用 `pressure()` 释放并停止缓存，`invalidate()` 在修改资源和画布后强制重绘。不要在播放器之外改写同一个 Wasm 实例。
- `cacheStats.bytes` 计入颜色、深度、姿态键和每项 256 字节的记账余量。默认上限 16 MiB。固定 Wasm 内存、画布上传缓冲、运行时对象开销及垃圾回收峰值另计。未命中会增加保存成本。`npm run bench:reuse` 在主机比较实际 R2 光栅化及画布复制，按合成时钟选姿。`npm run test:rg-trace` 另行复算[历史应用样本](../../../tools/rg-trace/README.md)。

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

`renderer` 是 `loadMono3D` 的结果。应用提供 `clips`、`drawFreshMeshes` 和 `present`。`clip.poseKey(row)` 返回完整不可变的有类型数组，最多 4096 字节，更大或缺失的键直接重绘。`renderState()` 必须返回 `{camera,geometry,material,lighting,depthState,generation}`。相机是完整的有限数值序列，包含投影参数。其余字段是不可变身份或版本号，分别涵盖几何与场景、材质、光照、深度条件和资源代次。原地修改后必须换版本并调用 `loop.invalidate()`。有外部深度输入、动态遮挡或副作用时走实时路径。1× 恢复完整 RGBA 和原深度位，混合与 2× 直接绘制。`renderPose` 完成一次完整提交准备，之后直接使用 `pixels`，无需再调用 `finish`。用 `warm:frame => renderer.renderPose(cache,frame,renderState(),r => drawFreshMeshes(r,frame),{warm:true})` 增加可选同步预热。回调只能写工作面，禁止提交画布或推进业务。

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
