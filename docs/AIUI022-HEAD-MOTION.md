# 头动是否每次重画（v0.21.0 代码，实测）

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
