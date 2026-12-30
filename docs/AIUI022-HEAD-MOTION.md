# 头动是否每次重画（v0.21.0 代码，实测）

> **合并后的状态（0.22 集成分支）**：下面的表和结论描述 v0.21.0。引擎分支的 `93ca206` 之后，`onDemand:true` 的 head 页在矩阵和内容都没变时跳过光栅和提交，见本页末尾「合并后」一节。`onDemand:false` 保持 v0.21 的每节拍重画。

## 结论

- **事实**：`camera.mode==='head'` 时，Stage 与立方体观察室的调度器每个节拍都光栅化并提交，头不动也一样。内容不变时 `fixed` 视图只画一次。
- **证据**：[tools/head-raster.test.mjs](../tools/head-raster.test.mjs)。真 Wasm 的 Misa 静止姿态，Stage `onDemand:true`，3 s，传感器 20 Hz，视图状态已是 `tracking`：

| 相机 | renderCalls | submissions |
| --- | --- | --- |
| fixed | 1 | 1 |
| head，头不动 | 121 | 121 |
| head，头持续转动 | 121 | 121 |

- **原因**：`lib/stage.js` 的 `maySleep=onDemand&&data.camera.mode!=='head'&&…`，head 模式不允许休眠，`continuous` 恒为真。`lib/camera.js` 的 `view()` 每次返回新矩阵（回正时也是新的字面量数组），`draw()` 里按 `previous.view.matrix===view.matrix` 比较，永远不相等，所以无法复用上一帧。立方体观察室走 `createPlayback({continuous:true})`，同理。
- **例外**：`lib/spatial.js` 的空间图层缓存一张图，头转时只用 `reproject()` 做 2D 画布变换，只有矩阵变了才合成。它不重新光栅化，但每次头动仍有一次 `clearRect` + 分块 `fillRect` 加 `flush`，成本落在 Canvas 一侧。
- **推断（未实测）**：纯旋转无位移，所以不重画在理论上成立。3DoF 路径的 110% 宿主 CPU 里，光栅占比需要在真机上用同一场景拆分。

## 空间模式能省什么

| | 头动重画（今天） | `spatial.js` 缓存重投影 | 0.22 空间模式 |
| --- | --- | --- | --- |
| 头动时的 Wasm 光栅 | 每节拍 | 无 | 无 |
| 头动时的脚本唤醒 | 每节拍 | 每帧读视角 | 无（`createDemandLoop` 休眠） |
| 头动时的 Canvas 提交 | 每节拍 | 变化时合成 | 无 |
| 传感器 | 页面读取 | 页面读取 | 页面不读取（系统） |
| 校正时机 | 页面画完那一刻的姿态 | 页面合成时 | 系统在显示前按最新朝向（文档，仅全屏沉浸式、Android 眼镜） |
| 头部停留确认 | 可用 | 可用 | 不可用 |

没有被实测的部分：页面图层本身的系统开销、图层帧率、转头时的画面滞后和宿主 CPU。见 [RG1 测试计划](RG1-TEST-PLAN.md)。

## 只在动画或内容变化时提交

`lib/xr-space.js` 的 `createDemandLoop({draw,animated,fps})`：`animated()` 为假且没有 `invalidate()` 时不挂 `requestAnimationFrame`，`sleeping` 为真，计数里 `wakes` 不增。示例页关闭「转动」后进入该状态。桌面测试 `xr-space.test.mjs` 证明静止后 100 个模拟帧内 draw 次数为 0。

## 可选路径的回退

默认入口不变：不点「进入空间」就没有 `navigator.xr` 调用（`spaceSupport()` 只读 `isSessionSupported`）。进入失败、被拒、旧宿主，页面留在 `fixed` 视图。退出时 `end` 事件恢复进入前的相机模式。

## 合并后：两处保持帧，各管一类页面

| | Stage（`lib/stage.js`，引擎 `93ca206`） | 空间示例页（`examples/spatial-mode`，自己的 `createDemandLoop`） |
| --- | --- | --- |
| 适用 | `createStage` 且 `playback.onDemand:true` 的 head 页 | 不用 Stage、直接调用 `bindCube` 绘制的页面 |
| 保持条件 | 矩阵数组同一个对象、偏航、相机状态、库版本、各层轨道都与上次提交相同，且没有层在动 | 矩阵数组同一个对象、相机状态、动画时间都与上次绘制相同，且「转动」为关 |
| 矩阵身份来源 | `SceneCamera.view()` 对逐元素相同的方向返回上次的数组（`lib/camera.js`，引擎 `93ca206`） | 同左，页面自己比较 `shown.matrix===camera` |
| 重画触发 | 选层、跳帧、回正、暂停、显隐都会 `epoch++` | 切视图、开关转动、进出空间、恢复显示都清空 `shown` |
| 关闭 | `onDemand:false` | `?hold=0`，或构建时 `--no-hold` |

**重复吗**：两处判断的是同一件事（相机矩阵没变且内容没变就不重画），但作用在两条不同的绘制路径上。空间示例页不经过 Stage，Stage 的保持帧管不到它。没有合并，原因：Stage 版依赖 Stage 内部的 epoch、库版本和各层轨道，示例页只有一个立方体；把示例页改成走 Stage 会改变它作为「不依赖 Stage 的最小示例」的用途，也要把 `createDemandLoop` 的零唤醒接进 Stage 的调度，改动大于收益。保留的共同点只有 `SceneCamera.view()` 的矩阵身份。`createDemandLoop` 本身（内容不变时零唤醒）Stage 没有对应物：Stage 的 onDemand 在 fixed 视图下已休眠，但 head 视图仍每个节拍唤醒一次，只是不光栅。示例页的 head 视图同样每个 RAF 唤醒（`ticks` 120 对 `draws` 30，每 2 秒），这是未处理的唤醒成本。

**spaceCamera 与保持帧的交互**：`spaceCamera().enter()` 把 `SceneCamera` 切到 `fixed`，`leave()` 恢复原模式。`setMode` 会 `recenter()`，状态依次是 `tracking`、`fixed`、`calibrating`、`tracking`，相邻两个视图的 `state` 都不同，所以 Stage 的比较和示例页的比较都不会把它们当成同一帧。`view()` 的矩阵复用只看数组内容，不看模式，所以不会把 fixed 的常量数组错当成 head 的上一帧：即使数值相同，`state` 不同也会重画。`tools/head-raster.test.mjs` 的最后一项按这个顺序断言。

**桌面实测（Ink Web 0.22.1，空间示例页，转动关闭，头动视图，`?probe=1`，每 2 秒一行）**：

| 条件 | 光栅（`rasters`） | 保持（`held`） | 页内忙碌（`busyMs`） |
| --- | --- | --- | --- |
| 头不动，保持开 | 0 | 30 | 1–2 |
| 头不动，`hold=0`（v0.21 行为） | 30 | 0 | 约 510 |
| 头转动（24°/s），保持开 / 关 | 30 / 30 | 0 / 0 | 约 66–86 |

头转动时两种设置的画布哈希相同。数值来自 `.work/desktop/head2.mjs`，桌面数据不代表眼镜。
