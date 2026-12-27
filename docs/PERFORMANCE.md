# 动态限速、资源预算与回退

## 试用

在本地打开 [index.html](../index.html#mono3d-performance)，地址末尾保留 `#mono3d-performance`。运动馆沿用原模型和动作，在状态栏显示 `dynamic` 与当前调度频率。删除片段并重新加载可恢复普通入口。只查看原有统计时使用 `#mono3d-stats`。

```sh
npm run test:performance
npm run bench:performance
npm run demo:misa-eye-v3 -- ../eye-dynamic zh performance
npm run demo:misa-eye-v3 -- ../eye-timed zh timed
```

最后两条命令分别在新目录生成 R2 负载控制示例和原 44 Hz 定时示例。前者为 40 Hz、8 MiB 精确栅格缓存，显式启用短时分档、长期保护和低命中处理。8 个标准发行档仍按 [profiles.json](../tools/profiles.json) 生成。

## 在已有应用中启用

- `createPlayback`、`createEyePlayback`、`createGym` 接受 `performance:true`。单层 `createMono3DPlayer` 把 `playback.performance` 交给挂载适配器，挂载自有播放器时须转交该参数。多层 `createStage` 接受同一选项。
- `createQualityStage` 和 `createQualityEye` 使用 `profile.performance`，另可在档位中指定 `sustainedLoad`、`lowPowerHz` 和 `onDemand`。只有配置正缓存预算的 R2、B 支持 `profile.adaptiveCache:true`。直接使用 Eye 适配器时传 `reuse:{limit:8388608,adaptive:true}`。
- 缺省或 `performance:false` 保留旧节拍。原有 `adaptive:true` 仍按源行、迟到、停顿和工作时长调速。仅需原行为时继续使用该开关。两者同时开启时，短时分档不会借降档升高已有的低频档，限速期间由同一个调度器掌管时隙。

```js
import {createResourceBudget, performanceProfile} from 'aiui-mono3d'
import {createQualityEye} from 'aiui-mono3d/quality/eye'

const eye = createQualityEye(ctx, {
  ownsSurface:true, read:readBundledBytes, host, events,
  profile:{
    character:'eye-v3', kernel:'r2', cacheBytes:8*1024*1024, adaptiveCache:true,
    hz:40, lowPowerHz:15, warm:true, sustainedLoad:true,
    performance:performanceProfile({afterMs:2000, recoveryMs:4000})
  }
})
const resources = createResourceBudget([{kind:'cache', name:'eye', resource:eye}],
  {limitBytes:10*1024*1024})
eye.prepare(6)
eye.play(6)
const state = await resources.enforce()
if (state.overBytes) console.log(state.overBytes)
// 在后续切片或内存检查点再次调用 enforce()。宿主确认有余量后调用 resume()。
// 页面卸载时等待 resources.dispose()，它也会销毁 eye。
```

`ctx` 为独占 480 × 352 画布，`readBundledBytes` 同步读取受信任的本地文件。`host` 提供单调时钟和定时器，`events` 可省略。[实际测试](../tools/performance.test.mjs)覆盖压力、恢复、隐藏和卸载。不要把同一套宿主事件重复绑定到聚合器和控制器。

## 判定及观测

每满至少一秒、至少三个有效回调形成一窗。同步工作包括绘制、提交观察和预热。实际占用 `duty` 为同步工作时长除以活跃跨度。一次长回调若占全窗工作的一半以上，不足以证明持续过载。默认连续满 2 秒达到 80% 才下降一档，降档时暂停预热。候选档按目标、40、30、20、15、10 和节能下限降序选取，只保留配置范围内的不同值。

每次升档前，按平均每次回调工作量乘以上一档频率估算 `projected`。两种占用连续满 4 秒都不超过 55% 才升一档。降档与恢复时长均不得低于 1000 ms，要求 `0 ≤ recoveryRatio < busyRatio ≤ 1`。限速期间短片、转向和重选共享时隙，按原时间取姿，不追补漏帧。手动修复丢失画布和暂停重绘仍同步执行。

无热状态、电池或系统节能事件时，只依据播放器自己的同步工作量。无法识别的热状态、温度数值和缺失读数不会解除保护。手动、宿主、热状态和长期保护分别持有自己的限制。节能触发时立即限制至现档和 `lowPowerHz` 中较低者，解除时回到短时策略仍允许的档位。暂停、隐藏、空闲、回拨、至少 600 ms 的空档、错误、重试与外部节能会中断短时证据。正常切片保留连续证据。长期保护的阈值、低电量滞回及核算见 [Eye 播放说明](../examples/characters/misa-eye-v3/PLAYBACK.md)。

`stats().performance` 与 `PlaybackMetrics.report(end, stats).performance` 给出档位表、控制器上限、升降次数、最近完整窗口、累计工作与活跃时长。当前调度频率读 `stats().hz`。采样时刻、提交返回、姿态变化及真实图层呈现保持分列。没有独立呈现时间戳时 `layer` 为空。这些统计无法测出整机 CPU、温度、耗电或镜片刷新。

## 命中率与停留

前台 `hitRate` 的分母是返回布尔 `hit` 的绘制次数 `lookups`，由当前上传路径提供。`quality.hitRate` 与 `requestHitRate` 使用缓存报告的 `hits + misses`，包括缓存键超预算导致的未命中。`queryHitRate` 的分母只计实际查表 `cache.queries`。例如 1 字节缓存容不下首个姿态键，首次请求命中率为 0，查表为零，查表命中率缺样本。分母为零时报告返回 `null`，调试台显示「—」。预热单列在 `warmQueries`，主动绕过单列在 `bypassed`。向 `metrics.report(end, eye.stats())` 传入统计快照时，`raster` 保留缓存的累计口径，窗口重置不清零。

单层场景使用 Gym 适配器时，将挂载参数中的 `onView` 和 `onHold` 一并传给 `createGym`。调度器跳过相同姿态时只触发后者。绘制返回 `unchanged` 时已在绘制内采样视角，不重复触发停留。两条路径均不增加提交次数。

## 资源边界

`createResourceBudget` 可从包根或 `aiui-mono3d/resource-budget` 导入。只登记最外层拥有者。只观察的对象传 `owned:false`，其用量单列为 `borrowedBytes`。状态按检查点采样，`enforce()` 逐项回收并重读。活动画面占用的最低内存仍可能使 `overBytes` 大于零。显式压力用 `pressure()`，有余量后 `resume()`，卸载执行 `await dispose()`。

- Eye 的 `resourceStats().bytes` 计私有 Wasm 线性内存和缓存记账字节。共享模块的编译后大小未知。隐藏或压力后可保留播放所必需的内存。
- 画质舞台按已分配的固定 ABI 1 角色内存、当前姿态缓冲区和上传面计数。像素视图已含在角色内存中。预备中的未显示轨道、宿主原生对象和进程常驻内存另计。
- 资产读取、持久缓存和回收顺序见[资源预算](resource-budget.md)。检查 `incomplete` 和 `persistentKnown`，不把未知读数当成已释放。

## 重放与回退

运动馆网页不带片段或使用 `#mono3d-stats` 时，沿用整帧复制与原调度。使用 `#mono3d-surface` 只开启独占画布保留和同步借用，使用 `#mono3d-performance` 再开启分档。删除片段并重新加载即可恢复。Ink 示例默认整帧复制，仅显式传入 `--retained` 时保留画面，仍逐次复制需要上传的像素。仅在画布独占、内容跨提交保留且外部写入可通知时选择此项。每个命令使用新的输出路径。

```sh
npm run preview:gym -- ../gym.html zh
npm run demo:gym -- ../gym-original zh
npm run demo:gym -- --retained ../gym-retained zh
```

调用 `createGym` 时省略新选项，或传 `{surface:false,performance:false}` 均保留原上传和调度。只关闭分档不会撤销宿主自行声明的 `surface`，外部修改画布后调用 `gym.invalidate()`。Eye 的 `reuse:false` 关闭跨片复用，R2 和 B 仍可使用旧的单片颜色缓存。完全实时可向 `createEyePlayback` 传 `{performance:false,adaptive:false,reuse:false,liveOnly:true,surface:false}`。质量入口选 `cacheBytes:0`。详见[选用与回退](../examples/characters/RENDERING.md)和 [Eye 缓存说明](../examples/characters/misa-eye-v3/PLAYBACK.md)。

```sh
MONO3D_REFERENCE=../trusted-0.16.1 node --test tools/gym-present/defaults.test.mjs
node tools/performance-replay.mjs ../trusted-0.16.1 --four-hours
```

基线须为本地可信源码。该命令按 30/32/60 Hz 源循环，模拟 22/49/3 ms 的同步工作，分别校验固定档和原自适应档的取姿时刻、返回时刻与行号摘要，并核对新档每次取姿。四小时指虚拟时长。对照时同时查看 `workMs`、`submissions` 和 `poseChanges`，降低工作量可能减少换姿。回退时先关闭分档和缓存策略，再切换到原示例。回到旧版本时成套恢复源码、生成文件、Wasm、动作清单与分片。
