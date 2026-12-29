# 播放恢复、停顿定位和头部方向验证

[接入指南](INTEGRATION.md) · [兼容边界](COMPATIBILITY.md) · [宿主能力](HOST-COMPATIBILITY.md)

## 页面退出时保留什么

完整太极 Ink 应用中，主动暂停后若宿主关闭页面，下次打开同一版本、语言和动作包时可恢复一次暂停时间，视角回到正面。主动返回会清除进度。此功能需要应用私有存储。恢复后继续保持暂停。只转动视角不会再次保存。分层单式和网页不使用这份记录。可运行 `node --test tools/taichi-resume.test.mjs` 核对四语页面的首次画面、315 秒回环和异常回退。

[八动作入口](../examples/characters/misa-360/index.ink.in)和[定时入口](../examples/characters/misa-eye-v3/timed.ink.in)在本机私有存储中保留一次性进度。[完整运动馆](#运动馆的首次画布提交)使用单独的记录。单动作调试页、浏览器示例和普通库调用不自动读写进度。无需上传或后台运行。

| 事件 | 处理 |
| --- | --- |
| 临时隐藏 | 先停绘、取消调度。已成功启动且无致命错误时写一次进度。重复隐藏和随后卸载不重复保存。原页重现时优先使用内存时钟，清除自己留下的记录。 |
| 宿主关闭页面 | 尊重宿主退出。若直接收到卸载，先执行同一隐藏逻辑，再释放对象。下次用户正常打开同一应用、同一配置，准备好资源后才尝试消费记录。外部退出本身不触发引擎异常，不自动启动或抢前台。 |
| 用户返回 | 识别到 Backspace 键释放后立即清理，并把按键交给系统。若宿主拒绝本次返回，此后用户主动操作播放器才重新允许保存。不能从单独的隐藏通知推断用户意图。 |
| 记录损坏或宿主能力不足 | 无同步存储、版本不匹配、校验失败、时钟倒退、超过默认 30 分钟、删除后无法确认等情况均从头播放。宿主未发送隐藏和卸载事件就终止进程时，无法保存最后进度。 |

### 第三方宿主怎样隔离进度

公开 AIX 每个工程有独立的应用标识，[发布检查](../tools/distribute.mjs)要求各包标识互异。请给页面提供对应应用的私有同步存储。原生私有存储沿用原键和记录，无需迁移。

[R2-zoom 和 B](../examples/characters/RENDERING.md) 是一组对照。同语言两页使用不同的 Wasm，八动作顺序、48 秒周期、机位和调度一致。[回归测试](../tools/rg-cpu.test.mjs)要求生成的 Ink 逐字节相同。两者都使用 `mono3d.progress.eye-zoom-<版本>`，键中也没有语言。若适配器把多个包直接接到同一张表，另一包可以读走暂停位置，按返回还可能清掉原包的记录。记录校验无法分辨这些来源。

第三方宿主应在读、写、删除三个方法上使用同一分区。每个包独占一个应用时按应用分区即可。若在同一应用内切换示例，另按实际配置（如 `r2-zoom` 和 `b`）、语言和动作版本分区。下例给已有的应用私有存储再分区，传给页面时只替换这三个方法。动作顺序、时长或内容变化时更新 `motionVersion`。

```js
function scopedProgress(storage, profile, lang, motionVersion) {
  const parts = [profile, lang, motionVersion]
  if (!parts.every(s => typeof s === 'string' && s.trim())) {
    return {getStorageSync() {}, setStorageSync() {}, removeStorageSync() {}}
  }
  const prefix = JSON.stringify(parts) + '/'
  return {
    getStorageSync: key => storage.getStorageSync(prefix + key),
    setStorageSync: (key, value) => storage.setStorageSync(prefix + key, value),
    removeStorageSync: key => storage.removeStorageSync(prefix + key)
  }
}
```

分区不明时禁用恢复。历史共享表里的旧记录无法可靠判断归属，不回读、搬迁或删除这些记录。

可用同一张空表验证隔离效果。在中文 R2-zoom 播到 6250 毫秒时暂停并卸载，依次冷开中文 B、英文 R2-zoom 并主动返回。两者都应从头播放。再开原中文 R2-zoom，首次提交应是第二个动作的第 250 毫秒且处于暂停，原记录仅消费一次。

### 进度和播放接口

`createPlaybackCheckpoint(storage,{profile,durationMs,maxAgeMs,now})` 由根入口和 `aiui-mono3d/playback-checkpoint` 导出。传入具有 `getStorageSync`、`setStorageSync`、`removeStorageSync` 的私有存储，删除后读取该键应返回 `undefined`。同一应用与配置应只有一个活动页面。配置名须区分内容版本，时长或动作顺序改变时更换配置名。默认时钟为 `Date.now`，只用于检查记录年龄。

- `take()` 每个页面只尝试一次。先确认删除，再返回 `{elapsedMs,paused}` 或 `null`。同步删除失败时尽力覆盖为无效值。存储完全拒绝更改时不续播，也无法保证旧值已清除。
- `hide(elapsedMs,paused)` 保存循环内位置并回读校验。活页再次显示时调用 `show()`。主动返回调用 `discard()`，用户后来恢复操作时调用 `interact()`。
- 版本 1 记录只含保存时间、循环内毫秒、暂停位和检错值。校验覆盖配置、时长与正文，用于发现截断和误改。它没有身份认证功能。不保存头部方向、相机、按键、设备或中断原因。没有心跳写盘。进度独立于 OPFS 资源缓存，避免依赖宿主退出后的异步文件关闭。资源断写仍由版本、长度、摘要和回读校验处理。
- `createPlayback({draw,...})` 的 `play(source,{startMs})` 从原时间线内部采样，支持小数毫秒。必须满足 `0 <= startMs < durationMs`，与 `preserveTime` 互斥。旧会话时长不计入本次 `runtimeMs`。不传该项时行为不变。暂停恢复应在首次播放前调用 `setPaused(true)`。宿主内存告警回收可选缓存，单纯重新获得焦点不表示内存已恢复。

## 运动馆的首次画布提交

用 `node tools/gym.mjs 新目录 zh` 生成完整 Ink 工程。普通和 `--retained` 两种画布模式都支持恢复。请在同一应用中重新打开页面。每次生成工程都会创建新的应用标识，不能用另装一份工程验证原应用的私有存储。分层动作工程、单动作调试页和导入本地素材的审阅工程不读写这份记录。

- 临时隐藏后，原实例保留播放时钟，释放头部传感器和调度。若正在换动作或换装，重显时先重试，只有最后一次选择可以恢复绘制。失败时保留上一个可播放动作。
- 页面被销毁后，再次打开会按已生效的动作、衣装、周期内毫秒和暂停位恢复。进度包括末次回调到隐藏之间的播放时间。未生效的切换请求、过渡混合的旧姿态、朝向和传感器校准均不保存。新实例使用默认固定视角，在目标时间直接提交源姿态。
- 记录把每个动作的每套衣装各排一个周期，沿用上面的一次性校验格式。作用域包括构建时完整资源目录的 SHA-256，覆盖版本、动作顺序、帧率及文件摘要。旧版运动馆没有可迁移的记录。不同资源版本互不读取，旧键可能留在原应用内。主动返回、过期、时钟倒退和读写失败的处理同上。
- 自行接入时，在内置调度器的 `gym.hide()` 后、`dispose()` 前调用 `gym.checkpoint()`。有效时返回 `{sport,model,startMs,paused}`，索引对应当前目录。外部调度器、可见状态、没有成功提交或发生致命错误时返回 `null`。传给新实例的 `layer` 应为 `{clip:meta.tracks[sport].id,asset:meta.cast[model].id}`，同时传 `startMs`，范围为当前动作的半开区间 `[0, frames * 1000 / fps)`。需要暂停时先调用 `gym.pause(true)` 再调用 `show()`。先显示再 `seek()` 会多提交一幅起始画面。

在仓库根目录用 Node 22 或 24 运行以下测试。脚本使用打包的 Wasm、模拟时钟、同步存储和画布替身，比较首个 480 × 352 RGBA 上传及提交次数。它不能验证真实存储在进程退出后的持久性，也不能证明眼镜图层已经显示。

```sh
node --test --test-concurrency=1 tools/gym-resume.test.mjs tools/gym-ink-resume.test.mjs tools/scene-unsubscribe.test.mjs
```

## 定位一次停顿

只在诊断项目中加 `--trace`。输出目录必须尚不存在。常规项目不载入探针。诊断页与常规页使用同一内核和资源。运行中不轮询主机、不逐帧打日志。键盘 `KeyT` 或首次隐藏停止记录，生成带 `M3D` 标签的相对时间数据。宿主销毁时日志可能不完整，缺块、重复、倒序、超容量和无效时钟一律拒绝。再次测量须重新打开页面。关闭诊断时重新生成不带该参数的项目。

```sh
node tools/misa-360.mjs --eye-v3 /tmp/mono3d-eye-trace zh r2 --trace
npm run --silent trace:stalls -- capture.log > relative.json
npm run --silent trace:cadence -- relative.json
npm run --silent bench:stalls -- r2 720 24
npm run --silent bench:stalls -- timed 720 24
```

也支持 `r2-zoom`、`b`、`timed`、`adaptive` 和 `performance`。定时系列生成时只移除自有 JS 中的普通行注释，保留行号、许可和模板。128 KiB 检查只针对生成的 `index.ink` 字节数。另含 Wasm 资产的完整项目仍须独立验证。R2 与 timed 是不同调度方式，分别同输入配对。上面的基准先核对每帧像素和时刻摘要，再交替执行开关组。Node 复用真实 Wasm 和模拟 480 × 352 上传，使用确定性时钟，不含日志输出、设备图层合成或真实主机 CPU。

库调用可从根入口或 `aiui-mono3d/playback-trace` 导入 `createPlaybackTrace`，将结果作为 `createPlayback({trace,...})` 的选项。传入的 `now` 与播放器必须共用单调毫秒时钟。默认保留 256 条至少 50 毫秒的区间，`seconds` 默认为 0。Ink 诊断页预留 1024 条区间和 15300 秒的双计数数组，合计 85776 字节，另有姿态比较和统计对象。四小时结束后留有 15 分钟导出余量。调用 `stop()` 冻结，再用 `snapshot()` 获取原始摘要。

| 字段 | 判断依据 |
| --- | --- |
| `schedule`、`displayWait`、`wake` | 注册耗时、收到显示脉冲的等待时间、晚于预定时刻的时间。无显示脉冲的宿主没有对应观测。 |
| `sample`、`draw`、`warm` | 采样、绘制、推测预热。直接绘制页没有独立预热。 |
| `allocate`、`copy`、`upload`、`flush` | 已插桩的画布图像分配、上传缓冲区复制、画布写入、同步提交调用。未覆盖所有 JS 或 Wasm 分配。提交返回不代表图层已经呈现。 |
| `callback`、`pressure` | 提交观察回调或页面标签更新、处理内存告警。不能仅凭时间重合归因为 GC。 |
| `submitGap`、`poseGap` | 两次提交和两次有效换姿之间的间隔。以实际姿态内容比较，首姿作为参照，单纯相机变化不算换姿。 |

阶段可能嵌套，耗时不可相加。稀疏记录无法反推全部间隔的 p95 和阈值以下的最大值。完整摘要与稀疏区间分开读取。离线转换只输出白名单中的相对数值和阶段名。原始日志应留在采集环境。浏览器 [Gym 调试面板](GYM-STATS.md) 使用独立的 `#mono3d-stats` 开关和 Chrome 回放、实时两种开销测试，不能作为 Ink 页或眼镜图层数据。

## 离线数据格式

`trace:cadence` 读取单个 JSON 文件。顶层 `schema` 为 `mono3d-cadence/1`。缺测用 `null` 或省略整组观测，实测没有事件才用空事件序列。禁止提供墙钟起点、设备标识或任意日志文本。

- `kind="short"` 使用 `fromUs`、`toUs`，以及可选的 `submitUs`、`poseUs`、`layerUs` 有序相对微秒数组和 `cpuPct`。一秒窗左闭右开，每 10 毫秒平移。间隔 p95 使用升序下标 `floor((n-1)*0.95)`。既有连续精确扫窗工具仍保留独立定义。
- `kind="long"` 的 `sessions` 每项是一段独立的前台播放。必须有 `durationMs`，其余可省略。所有时刻以这段播放开始为零点，单位毫秒。相同指标的采集窗需有序且不重叠。

| 会话字段 | 每行顺序 |
| --- | --- |
| `minutes` | 从 1 开始的分钟号、记录结束时刻、提交次数、换姿次数、60 个固定一秒格中最低换姿次数、间隔 p95、最大间隔、超过 50 毫秒的次数、命中数、缓存字节 |
| `cpu` | 采样起止时刻、单核等效 CPU 百分比、RSS 和 PSS（KiB）、第 0 温区摄氏度、热状态 |
| `layers` | 窗口起止时刻、呈现帧数、按帧间隔计算的 Hz、最差秒、间隔 p95、最大间隔 |
| `disconnects` | 断连起止时刻 |
| `slow`、`samples` | 对象含 `startMs`、`endMs`，前者另含 `phase`，后者另含 `kind`，取 `pss`、`safety`、`layer`、`log`、`disconnect` 之一 |

按 `firstHour`、`fourHours`、`whole` 分开检查。页内 `continuous` 只表示完整分钟记录连续，`fixedMeasured` 还要求最差秒都有实测值。尾段不足一分钟单列。跨退出、跨窗口、断连重叠和缺读分列，跨界区间不用于窗内极值。主机连续覆盖还要求每完整分钟至少一个有效区间，单个区间达到两分钟会标为过长。图层按帧数与按间隔的频率分列。采样与停顿的重合只能提供复查线索。验收仍要求图层呈现和有效换姿都达到 40/s，CPU 不高于 80%，并单列最差秒、p95、长间隔与未测项。

`byHostEndpoint` 按相邻两条页内记录之间的主机采样终点分组，前开后闭。分别列出有 PSS 读数、只有常规读数、缺少有效终点和上一个分钟记录缺失的情况。这里只知道主机记录的终点，无法推出 PSS 调用起点或停顿具体时刻。保留所有低谷。复测时用同一输入，轮换无额外探针、仅 PSS、仅图层、两者同时四种条件，独立记录各操作起止时刻和主机与页内时钟对齐误差。在同一条件下重复采集，并单列开关追踪的对照。

## 仅头部方向

`SceneCamera.setFocused(false)` 停止传感器，失焦时拒绝驻留、转头和显式确认。重新获焦后重新校准。隐藏或卸载必须继续转发生命周期。新读数不能让过期的已提交视图重新获得确认资格。动态空间示例暂停动画时仍可观察同一姿势，隐藏、失焦和销毁会停止跟踪。缺少焦点事件的旧宿主依赖页面隐藏通知。

`npm run --silent trace:head -- rotations.json` 读取相对毫秒事件数组。每项为 `[ms,x,y,z,w]` 四元数，或 `[ms,"show"]` 一类的动作。支持 `show hide blur focus pause resume center deny tick`。拒绝平移分量和倒序时间。只输出合成回放计数与确认时刻。传感器授权、实戴漂移、误触率和舒适度须在佩戴条件下另验。

```sh
npm run test:recovery
npm run test:playback
npm run test:assets
npm run test:rg-trace
npm run test:stage
npm run test:compatibility
```
