# 空间模式原型（AIUI 0.22，可选开启）

把 Mono3D 的 480 × 352 画布所在页面，经 `requestSession('immersive-ar')` 和 `requestPageLayer()` 放进空间模式。头部旋转由系统在显示前校正，Mono3D 不读传感器，也只在内容变化时重画。实验功能：没有真机验证，见 [测试计划](../../docs/RG1-TEST-PLAN.md)。

```sh
node examples/spatial-mode/build.mjs ../mono3d-space zh     # 或 en
aix pack ../mono3d-space -o ../mono3d-space.aix
```

`app.json` 保持 `engine >=0.20.0`。页面只在能力探测通过后显示「进入空间」，旧宿主上看不到入口，`onRingEvent` 也不会被调用，画面与 v0.21 示例相同。

## 三种视图

| 视图 | 头部旋转由谁处理 | 光栅化时机 |
| --- | --- | --- |
| 固定（默认） | 无 | 只在转动动画或内容变化时 |
| 头动 | Mono3D：`SceneCamera` 读传感器，矩阵并入模型 | 矩阵变化或「转动」开时画；头不动且转动关时保持上一帧（`?hold=0` 恢复每节拍重画，见 [头动是否重画](../../docs/AIUI022-HEAD-MOTION.md)） |
| 空间 | 系统：页面图层随头部朝向校正 | 只在转动动画或内容变化时；关闭「转动」后零唤醒 |

页面按钮：进入/退出空间、转动开关、头动开关。`?probe=1` 每 2 秒向 `console.log` 输出一行 `M3SPACE {...}` 计数，默认关闭。`?fps=N`（1–40，默认 15）设上限。`?hold=0` 关闭头动保持帧，`?anim=0` 以转动关闭启动。`probe` 行含 `rasters`、`held`。

设备测试没有查询串，构建时可写入默认值：`node examples/spatial-mode/build.mjs DIR zh --probe --head --still --no-hold --fps=15 --label=H1`（只改页面默认值，不加参数时与发布页一致）。

## 和现有 3DoF 注视、校准的关系

- 进入空间：`spaceCamera.enter()` 把 `SceneCamera` 切到 `fixed`，同时 `recenter()` 递增 `calibration`。传感器停读，`GazeController` 的停留计时被重置，之后 `rotationView()` 对 `fixed` 状态返回 false，**头部停留确认在空间模式里不可用**。脚本侧拿不到头部姿态（文档：不提供追踪姿态或 XR 动画帧回调），无法算出画布内的视线点。
- 离开空间（`end` 事件，含系统返回）：`leave()` 恢复进入前的模式。若原来是 `head`，重新校准，需要约 256 ms 稳定读数才能锁定原点，期间沿用固定视图。
- 滑动、确认、返回这些语义输入（`dispatch('swipe'|'confirm'|'back')`）与空间无关，照常可用。
- 页面内的点按坐标是否仍对应画布像素，要真机确认。

## Ring

Ring 映射在 `lib/ring-input.js`（导出 `./ring-input`），不在 `lib/input.js`。`input.js` 被现有页面整份打包，合进去会让立方体入门页超过 128 KiB。

- 普通页面和 `immersive-ar`：`onRingEvent` → `createRingInput(...).handle(event)`，只处理 `keyup`，处理了才同步 `preventDefault()`。此页的映射是 Swipe 切换头动视图、Fist 在空间中退出。Tap 故意不映射，让平台默认继续激活当前按钮。
- `inline` + `rokid-ring`：`createSpaceSession({mode:'inline', ring:true, target})` 把 `select` 转成 `confirm`。该路径在示例页中未启用，只有单元测试和下面的桌面验证覆盖其接口形状。

## 验证

```sh
npm run test:space   # 或单独：node --test tools/xr-space.test.mjs tools/ring-input.test.mjs tools/spatial-mode.test.mjs
npm i --prefix /tmp/ink022 @yodaos-pkg/ink@0.22.1 --ignore-scripts
INK_SDK=/tmp/ink022/node_modules/@yodaos-pkg/ink node examples/spatial-mode/ink-check.mjs ../mono3d-space
```

`ink-check.mjs` 用公开的 Ink Web SDK 0.22.1（无需登录）在隔离的无头 Chrome 中打开项目：确认页面绘制、动画在跑、没有进入按钮时仍是普通页面、Ring 的 Swipe 被页面消费而 Tap、Fist 留给平台。它不能验证 immersive-ar、页面图层、头部校正或功耗。
