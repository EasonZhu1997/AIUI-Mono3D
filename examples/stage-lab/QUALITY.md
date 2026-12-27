# Stage、编辑器和可选画质档位

## 接入与回退

导入 `aiui-mono3d/stage` 或 `aiui-mono3d/quality` 选择分层舞台和画质档位。旧的单层场景仍使用 `aiui-mono3d/scene`，根入口、stock 和现有发布预设保持原样。画质档位的渲染尺度与传入资源必须匹配。2× 仅用于 Gym，切换时换用对应的 HD 素材，在 480 × 352 画布上一次性解析。eye-v3 和 360 限 1×。姿态输入只需要头部旋转。

Gym 和 Dynamic 默认通过[统一语义输入](../../docs/INTERACTION.md)处理原有按键。构建时设置 `MONO3D_STAGE_INPUT=0` 可回退旧页面入口。回退到单层播放器时先销毁舞台，再交回旧版单层 JSON。多层描述不能传给单层入口。

## 编辑器、标记与页面输入

将编辑器保存的 scene 原样提供给 Stage。独立标记文件用作者组的 `markClip(raw,raw.events)` 重新校验。训练室线段来自本地代码，不能写进 JSON。

```js
const stage=createStage(ctx,{scene,meta,read,host,backgroundLines:studioLines(),
  markers:{tracks:{jog:markClip(raw,raw.events)},eventsBetween},
  plugins:[{onFrame(frame){inspect(frame)},onEvent(event){record(event)}}]})
stage.setPaused(true)
await stage.show()
stage.seek('0',37)
stage.setPaused(false)
```

每层使用未取模的动作时间。首次成功提交包含零行，后续只发上次游标之后、当前行及以前的标记。重选动作从零开始，seek 静默重置该层，暂停与隐藏不累计宿主经过的时间。同一行两个标记之间发生隐藏时，保留迭代器到恢复提交。切换会取消旧动作剩余迭代。原单层没有 id 时使用字符串 `'0'`。

输入适配器在构建时把原页面处理器保留为 `applyKey`，真实 `onKeyUp` 经 `dispatch('key',code)` 调用，应用也能传 `dispatch('swipe',1)`、`dispatch('confirm')` 或已识别的 `dispatch('gesture','nod')`。保留 Gym 开机重试、菜单、方向和相机快捷键，以及 Dynamic 的左右键、空格和数字键盘确认。重复键、隐藏状态和无处理器的 Backspace 不被吞掉。这里没有新增宿主手势识别 API。

## 档位、准备和释放

画质档可选 `performance:true`、`sustainedLoad:true` 和 `onDemand:true`，默认关闭。Eye 的 R2、B 还可在正缓存预算下选择 `adaptiveCache:true`。用 `resourceStats()` 读取所属内存，聚合时只登记外层控制器。见[负载判定与回退](../../docs/PERFORMANCE.md)。

```js
import {createQualityStage} from 'aiui-mono3d/quality'
import {createQualityEye,qualityKernels} from 'aiui-mono3d/quality/eye'

const gym=createQualityStage(ctx,{scene,meta,read,host,
  profile:{character:'gym',scale:2,hz:40,warm:true,firstFrameMs:25}})
await gym.prepare()
await gym.show()
console.log(gym.stats().quality)
await gym.dispose()

const kernels=qualityKernels(readBundledBytes,{capacity:2})
const eye=createQualityEye(canvas,{ownsSurface:true,kernels,host,view:{zoom:1.025},
  profile:{character:'eye-v3',kernel:'r2',hz:40,warm:true,cacheBytes:16*1024*1024}})
eye.prepare(0,110)
eye.play(0,{offsetMs:110*1000/60})
console.log(eye.stats().quality)
eye.dispose()
kernels.dispose()
```

- 输出固定 480×352。Gym 的 `meta` 和文件必须来自同一份 `gymAssets(undefined,scale)`。1× 直接合成，2× 使用真实 gym-hd，先在原生双倍采样面完成层叠，再按覆盖率还原直通 RGBA。只上传声明的 viewport。默认档位 1×、stock、44 Hz、关闭预热和缓存。
- `tools/quality-profiles.mjs` 在构建时读取原有八项配置。stock、gym、r2、r2-zoom、b、timed 映射到真实内核及镜头初值。buffered 与 taichi 明确要求原专用播放器。另可用 `character:'eye-v3',kernel:'stock'` 做同模型对照。Eye 和 360 只接受 1× 独占画布。仅 eye-v3 的 R2 或 B 支持正的缓存预算，最大 16 MiB，零预算禁用内置像素缓存。普通 Hz 取 1 到 60，自适应起始值只接受 30 或 40。
- Gym 每个 Stage 私有一个角色架和动作读取器，至多三模型四轨道，只加载实际引用的模型和动作。准备不提交画布，保留初始姿势行。压力释放候选及可选行，显示中保留必要角色。隐藏时释放角色、局部上传面和借用的视图，恢复时从保存的动作和游标重新加载。
- Eye 读取器同步返回已获授权的本地 Uint8Array 或 ArrayBuffer。四份库存模块按文件、长度和项目现有标签核对，仅适用可信内置素材。不可变编译模块按角色和内核复用，容量 1 到 4，超出淘汰最久未使用者。每次创建播放器都分配独立 Wasm 实例。R2 和 B 的遮挡表已嵌入内核。准备至多试绘一个有效源行，不上传也不把试绘结果用作缓存命中。播放继续由原适配器缓存私有行视图和控制像素复用。
- Eye 的压力和隐藏清空可选缓存及未开始播放的准备实例。活动时间线保留私有内核以便恢复，dispose 释放该实例。显式压力后须调用 `resume()` 恢复缓存。共享模块库由应用最终 dispose。隐藏或压力会清空共享库的编译项，不影响别的在播实例。
- 同步读取、初始化或试绘中发生隐藏、压力、销毁或更新的选择，未完成的 `play` 或 `prepare` 返回 `false`。再次显示或解除压力需要重新选择。若清空或销毁内核库打断了正在执行的 `open`，它返回 `null` 且不写缓存。在库已销毁后另行调用 `open` 仍会抛错。已经发给其他使用者的实例保持独立。
- `warmMs` 默认开时 4、关时 0。首次提交预算默认一个目标周期，可显式覆盖。超过准备窗口不再启动可选行或试绘。同步 Wasm 不可抢占，首帧超时只记账。准备时间与 show/play 到首次成功提交时间分别记为 prepareMs 和 firstMs。actualHz 为排除首帧的累计实际提交数除以活跃源时间，含手动重绘，不能当作显示刷新率。命中率只统计真实颜色及深度缓存查询。独立版本按提交观察降档，调度器补丁直接记录节奏改变。memory 分列实际借用缓冲、保留预算及缓存记账量，不含编译器原生开销或不可见宿主分配，不应与进程 RSS 相加。

## D3 同步取消回归

最小复现见 [quality-owner.test.mjs](../../tools/quality-owner.test.mjs)。在 R2 的 `read` 中同步调用播放器的 `hide()` 或 `dispose()` 再返回原字节，检查 `play(0)` 的返回值、上传、调度和实例。第三例在库的 `read` 内调用该库的 `dispose()`。单进程运行 `node tools/quality-owner.test.mjs`。

| 场景 | ef5e335 | 修复后 |
| --- | --- | --- |
| 读取中隐藏 | 返回 true，running，提交 1 次，保留 2,818,048 字节与两个调度句柄 | 返回 false，hidden，提交、留存字节和句柄均为 0 |
| 读取中销毁 | 返回 true，running，错误 1 次，保留 2,818,048 字节与两个调度句柄 | 返回 false，disposed，错误、留存字节和句柄均为 0 |
| 库在读取中销毁 | 成功返回实例，缓存回填 1 项 | 返回 null，条目为 0 |

留存字节取自播放器持有的 Wasm 线性内存。这里不测进程 RSS、物理设备或帧率。可单独回退包含此测试的提交，原始缺陷也会重新出现。

## 独立分支的历史记录

- 初版编辑器联合导出基于作者组 cf3cdda 与播放 76c14b6。19 项通过，含真实 JSON 的旋转、跳转、跨周期、回退、切换、暂停、隐藏及旧单层回读。编辑器与 Stage 的所验帧逐字节一致。开启输入接线后 29 项通过，包含页面模板、生成项目和既有 Stage 输入用例，跳过 loopback。档位增量在隔离树先后跑过 Gym 5 项和 Eye 6 项。对应日志见 `input-check.log`、`q-stage.log`、`q-eye.log`。这些计数有重叠，不是最终合并树总通过数。
- 7e8edbe 的独立宿主复现取自 stage-core 夹具。禁用与定制两例在首帧加两次唤醒中均上传 3 次，错误调用 3 次，成功提交 0 次，停止。修复后两例均上传与提交各 3 次、误调与错误均为 0，定制 submit 恰好 3 次。单独修复和含档位的合并版各跑过两项单进程断言，覆盖共享、独占、手动替换、移除、失败上报和下次恢复。见 `host-before.log`、`host-after.log`、`host-tests.log`、`host-with-quality.log`。无定制绑定时由 submitContext 读取实时方法，显式 bindContext 优先，其返回的 submit 可替换或设为 null。
- 早前同机双人实测见 [MEASUREMENTS.md](MEASUREMENTS.md)，同模型异姿共享可省 1,638,400 字节，独立模型双人比左侧单人 p95 的配对中位比为 2.055。此数据对应前一批 1×，不覆盖新档位。

### 基线实测

在独立导出的 76c14b6 播放实现上依次运行原始脚本。Apple M1 Pro，8 核，Node v24.14.0。起止一分钟负载 43.24 与 53.62，见 host.log。下表是原脚本对照，尚未在新增档位上重复执行。

| 原始测量 | 结果 |
| --- | --- |
| bench.mjs 马模型 body 1× / 2×，p50、p95 毫秒 | 2.473、6.822 / 4.609、9.638 |
| reuse-bench 两段 384 帧，R2 启用复用 | 命中 352，峰值 11,251,896 字节，六轮 CPU 中位 55.66 毫秒，耗时相对中位变化 −46.05% |
| reuse-bench 不同行 / 预热 / 旋转 | 耗时相对中位变化 +1.07% / −1.42% / −2.27%，预热 2 次且命中 2 次 |
| playback-bench 同行同角度 stock 对照 | 切换 2,818 帧、旋转 528 帧、原镜头 528 帧，所比 RGBA 差异为零 |
| Node 定时器目标 44 Hz，R2 / B | 提交 211 / 227，按首末提交间隔为 40.52 / 43.59 Hz，CPU 106.290 / 124.048 毫秒，绘制 p95 6.695 / 3.189 毫秒 |

原始记录见 horse.json、reuse.json、playback/summary.json 及同目录轨迹。高负载下不能据此调整默认值。未跑真机、悬浮窗、传感器或功耗测试，未做设备连接或发布。

## 在当前版本复验

在低负载主机上逐条运行，测试日志与上一节独立比较。

```sh
node --test --test-concurrency=1 tools/stage-core.test.mjs tools/stage-editor.test.mjs tools/host-scene-adapters.test.mjs
npm run test:quality
MONO3D_STAGE_INPUT=0 node --test --test-concurrency=1 tools/gym.test.mjs tools/dynamic.test.mjs
npm run test:stage
node bench.mjs --json > horse-repeat.json
node tools/reuse-bench.mjs --json > reuse-repeat.json
node tools/playback-bench.mjs playback-repeat
node --expose-gc tools/quality-bench.mjs gym1 > gym1.json
```

最后一条每次只替换一个参数及输出文件。依次覆盖 gym1、gym2、stock360、stockEye、r2、b、r2Cache、bCache。固定 480×352、40 Hz 虚拟唤醒，每档 192 帧、六对交替顺序，分别记录准备、首帧和前景 CPU、墙钟、p50、p95、内存及逐帧冷暖差异。核验在计时外，Eye 另对照完整 stock。脚本不并发启动其他任务。
