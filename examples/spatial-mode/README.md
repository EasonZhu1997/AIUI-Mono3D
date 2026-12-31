# 空间模式原型（AIUI 0.22，可选开启）

把 Mono3D 的 480 × 352 画布所在页面，经 `requestSession('immersive-ar')` 和 `requestPageLayer()` 放进空间模式。头部旋转由系统在显示前校正，Mono3D 不读传感器，也只在内容变化时重画。实验功能：没有真机验证，见 [测试计划](../../docs/RG1-TEST-PLAN.md)。

```sh
node examples/spatial-mode/build.mjs ../mono3d-space zh     # 或 en
aix pack ../mono3d-space -o ../mono3d-space.aix
```

`app.json` 保持 `engine >=0.20.0`。页面先启动普通绘制，探测到支持 `immersive-ar` 后再显示「进入空间」。旧宿主或探测尚未完成时，仍可使用转动和头动开关。

## 三种视图

| 视图 | 头部旋转由谁处理 | 光栅化时机 |
| --- | --- | --- |
| 固定（默认） | 无 | 只在转动动画或内容变化时 |
| 头动 | Mono3D：`SceneCamera` 读传感器，矩阵并入模型 | 每帧读一次传感器，只在视角矩阵变化、转动动画或失效时光栅化。头完全不动时保持上一帧；转头时每个调度节拍都画。没有传感器或传感器失效时显示正视图，与固定视图一样休眠 |
| 空间 | 系统：页面图层随头部朝向校正 | 只在转动动画或内容变化时；关闭「转动」后零唤醒。从头动视图进入也一样，页面不再读传感器 |

页面按钮：进入/退出空间、转动开关、头动开关。`?probe=1` 每 2 秒向 `console.log` 输出一行 `M3SPACE {...}` 计数，默认关闭。`wakes` 只计绘制循环的帧请求，探针自己的 2 秒定时回调单列为 `timerWakes`，`held` 是读过视角但没有提交的帧，`session` 是会话状态。`?fps=N`（1–40，默认 15）设上限。查询参数在 Page 的 `onLoad(options)` 中读取。

`?hold=0` 关闭头动保持帧，`?anim=0` 以转动关闭启动。为兼容原有探针，`rasters` 和 `draws` 都统计成功执行的绘制。见[头动是否重画](../../docs/AIUI022-HEAD-MOTION.md)。

设备测试没有查询串，构建时可写入默认值：`node examples/spatial-mode/build.mjs DIR zh --probe --head --still --no-hold --fps=15 --label=H1`（只改页面默认值，不加参数时与发布页一致）。

## 会话状态

`createSpaceSession()` 的状态是 `idle → entering → active → ending → idle`，同一时间只有一次尝试拥有控制器。

- **进入失败**（拒绝、不支持、图层失败）：结束已经拿到的会话，回到普通页面，`error` 在 `idle` 通知之前写好，`onError(error, 'enter')`。
- **退出与重复退出**：`exit()` 在 `entering` 时取消这次尝试，迟到的会话会被结束且不安装图层；在 `ending` 时返回同一个结果。`end()` 被拒绝且没有 `end` 事件时，会话回到 `active`，`onError(error, 'exit')`，可以再次退出；相机在会话真正结束（`end` 事件或 `end()` 完成）之前保持交给系统。
- **迟到的异步结果**：被取消或已被新尝试取代的请求，无论成功还是失败，都不改状态、不写错误、不重复结束新会话。
- **隐藏与卸载**。页面隐藏时取消未决进入或请求结束活动会话。若紧接着卸载，`dispose()` 立即移除监听器并复用已经发出的 `end()` 请求。宿主拒绝退出且没有发出 `end` 事件时，`exit()` 返回 `false`。卸载后不会再启动相机或绘制循环。
- 每个会话的具名 `end` 监听器和 Ring 的 `select` 监听器只移除一次。

## 和现有 3DoF 注视、校准的关系

- 进入空间：`spaceCamera.enter()` 把 `SceneCamera` 切到 `fixed`，同时 `recenter()` 递增 `calibration`。传感器停读，`GazeController` 的停留计时被重置，之后 `rotationView()` 对 `fixed` 状态返回 false，**头部停留确认在空间模式里不可用**。脚本侧拿不到头部姿态（文档：不提供追踪姿态或 XR 动画帧回调），无法算出画布内的视线点。
- 离开空间（`end` 事件，含系统返回）：`leave()` 恢复进入前的模式。若原来是 `head`，重新校准，需要约 256 ms 稳定读数才能锁定原点，期间沿用固定视图。
- 滑动、确认、返回这些语义输入（`dispatch('swipe'|'confirm'|'back')`）与空间无关，照常可用。
- 页面内的点按坐标是否仍对应画布像素，要真机确认。

## Ring

Ring 映射在 `lib/ring-input.js`（导出 `./ring-input`），不在 `lib/input.js`。`input.js` 被现有页面整份打包，合进去会让立方体入门页超过 128 KiB。

- 普通页面和 `immersive-ar`：`onRingEvent` → `createRingInput(...).handle(event)`，只处理 `keyup`，处理了才同步 `preventDefault()`。此页的映射是 Swipe 切换头动视图、Fist 在空间中退出。Tap 故意不映射，让平台默认继续激活当前按钮。
- `inline` + `rokid-ring`：`createSpaceSession({mode:'inline', ring:true, target})` 把 `select` 转成 `confirm`。会话的 `enabledFeatures` 不含 `rokid-ring` 时不安装 `select`；宿主不提供 `enabledFeatures` 时按是否有输入源判断。`ownsInput` 为真时控制器归这个会话，页面忽略仍然收到的 `onRingEvent`，一个手势只走一条路。示例页用 `immersive-ar`，`ownsInput` 始终为假。不用时间防抖，真实的连续手势不会被吞掉。

## 验证

```sh
npm run test:space   # 或单独：node --test tools/xr-space.test.mjs tools/ring-input.test.mjs tools/spatial-mode.test.mjs
npm i --prefix /tmp/ink022 @yodaos-pkg/ink@0.22.1 --ignore-scripts
INK_SDK=/tmp/ink022/node_modules/@yodaos-pkg/ink node examples/spatial-mode/ink-check.mjs ../mono3d-space
```

`tools/spatial-mode.test.mjs` 在 Node 中执行实际生成的页面脚本和 Wasm，用虚拟时钟、脚本化的方向传感器和假 XR 宿主覆盖进入、失败、退出、重复退出、迟到结果、隐藏、卸载、静止、恢复、Ring 和旧宿主。

`ink-check.mjs` 在隔离的无头 Chrome 中检查页面绘制和动画。Ink Web SDK 0.22.1 还检查页面处理 Swipe、保留 Tap 和 Fist 的默认行为。0.21.1 没有 Ring 接口，三项均标为 `n/a`。两版桌面环境都无法验证 immersive-ar、空间图层呈现、头部校正或眼镜功耗。
