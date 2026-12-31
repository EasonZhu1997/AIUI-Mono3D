# 头动是否每次重画（v0.21.0 代码，实测）

## 0.21 旧页与显式保持帧

旧页原有的 `camera.mode:'head'` 和 `playback.onDemand:true` 可以原样保留。默认仍逐拍绘制、提交并通知插件。需要保留最后一帧的页面可在创建时明确传入 `playback:{onDemand:true,holdStill:true}`。使用 `createQualityStage` 时在 Gym 的 `profile` 中传这两个选项。直接创建 Stage 时，`playback.holdStill:false` 可覆盖 `playback.profile.holdStill:true`。关闭 onDemand 也会关闭头动保持帧。固定视角原有的按需休眠规则不变。

启用保持帧后，姿态和画面不变时仍处理注视与交互，但不会提交或触发 `onFrame`。插件依赖逐拍回调显示计时或进度时，请保留默认值。只在宿主能保留上一帧时开启。隐藏后恢复会重画。

[逐拍回归](../tools/stage-head-compat.test.mjs) 使用 40 Hz 虚拟时钟和 20 Hz 传感器。静止 3 秒包含首帧，默认或显式关闭时提交 121 次，开启时提交 2 次、保持 119 次。两种情况都在 525 ms 确认注视。用两版 Ink 对照同一个 0.21 旧页时，1 秒处主线和默认路径都应显示 1 秒、41 次回调。此处记录桌面合成输入，不能推算真机降耗。

## 0.21 的行为

- **事实**：`camera.mode==='head'` 时，Stage 与立方体观察室的调度器每个节拍都光栅化并提交，头不动也一样。内容不变时 `fixed` 视图只画一次。
- **证据**：[旧页回归](../tools/stage-head-compat.test.mjs) 和 [显式保持帧对照](../tools/head-raster.test.mjs)。真 Wasm 的 Misa 静止姿态，Stage `onDemand:true`，3 s，传感器 20 Hz，视图状态已是 `tracking`：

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

| | Stage（`lib/stage.js`） | 空间示例页（`examples/spatial-mode`，自己的 `createDemandLoop`） |
| --- | --- | --- |
| 适用 | head 页同时启用 `onDemand` 和 `holdStill` | 不用 Stage、直接调用 `bindCube` 绘制的页面 |
| 保持条件 | 矩阵数组同一个对象、偏航、相机状态、库版本、各层轨道都与上次提交相同，且没有层在动 | 视角矩阵各元素相同、没有失效请求且「转动」为关 |
| 矩阵身份来源 | `SceneCamera.view()` 对逐元素相同的方向返回上次的数组（`lib/camera.js`） | 页面用 `sameView` 比较上次绘制时复制的矩阵 |
| 重画触发 | 选层、跳帧、回正、暂停、显隐都会 `epoch++` | 切视图、开关转动、进出空间、恢复显示都强制重画一次 |
| 关闭 | `holdStill:false` 或 `onDemand:false` | `?hold=0`，或构建时 `--no-hold` |

**重复吗**：两处判断的是同一件事（相机矩阵没变且内容没变就不重画），但作用在两条不同的绘制路径上。空间示例页不经过 Stage，Stage 的保持帧管不到它。没有合并，因为 Stage 版依赖 Stage 内部的 epoch、库版本和各层轨道，示例页只有一个立方体；把示例页改成走 Stage 会改变它作为「不依赖 Stage 的最小示例」的用途，也要把 `createDemandLoop` 的零唤醒接进 Stage 的调度，改动大于收益。

从头动视图进入空间后，页面停止读传感器。关闭转动且没有失效请求时，绘制循环休眠。离开空间后恢复原视图并强制重画。头动视图在有活动传感器时仍需轮询，探针的定时唤醒单独统计。

**合并前的桌面实测（Ink Web 0.22.1，空间示例页，转动关闭，头动视图，`?probe=1`，每 2 秒一行）**：

| 条件 | 光栅（`rasters`） | 保持（`held`） | 页内忙碌（`busyMs`） |
| --- | --- | --- | --- |
| 头不动，保持开 | 0 | 30 | 1–2 |
| 头不动，`hold=0`（v0.21 行为） | 30 | 0 | 约 510 |
| 头转动（24°/s），保持开 / 关 | 30 / 30 | 0 / 0 | 约 66–86 |

头转动时两种设置的画布哈希相同。这些数据来自桌面合成输入，眼镜上的表现仍需实测。
