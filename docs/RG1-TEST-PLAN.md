# RG1 真机测试计划（AIUI 0.22 空间模式、原生组件、Ring）

前提：主人更新眼镜到 0.22 后再安排。本次没有连接 ADB 或任何眼镜，下面的条目全部未执行。长期性能结论以这些实测为准，桌面数据只用于功能。

## 准备

- 构建：`node examples/spatial-mode/build.mjs ../ms zh`、`node examples/native-3d/build.mjs ../n3 zh`，再用 `aix pack`。桌面已确认两者能打包（空间页 78 KB，原生页 1.17 MB）。
- 对照包：v0.21.0 的 `cube-lab` 或 `showcase`，同一设备同一亮度。
- 记录：宿主 CPU 用单核口径（`top`/`dumpsys cpuinfo` 折算，写明折算方法），采样 ≥ 30 s，每项 3 次取中位数，设备先静置到温度稳定。
- 空间页带 `?probe=1`，每 2 秒一行 `M3SPACE {view,ticks,draws,wakes,busyMs,sleeping,sensor}`。`?fps=N` 设上限。
- 通过线：宿主 CPU ≤ 80%（单核），原画不变。

## A. 空间模式

| # | 步骤 | 记录 | 期望 / 判定 |
| --- | --- | --- | --- |
| A1 | 进入页面，不点进入 | 是否出现「进入空间」按钮；`spaceSupport` 结果 | 0.22 眼镜有按钮。无按钮即回退路径可用 |
| A2 | 点「进入空间」（immersive-ar，dom-overlay 可选） | 是否成功、`xrError`、`domOverlayState` | 成功。失败则页面仍可用，记录错误名 |
| A3 | 进入后转头（左右 90°，上下 45°，各 10 次） | 画面滞后（高速相机或肉眼评分）、有无黑边或撕裂、边缘渐隐 | 无明显滞后。记录 |
| A4 | 关闭「转动」，转头 30 s | 宿主 CPU、`M3SPACE.draws`、`wakes`、`sleeping` | draws=0、wakes=0，CPU 明显低于 A5 |
| A5 | 开「转动」，空间模式 | CPU、draws/s | 与 B2 同内容比较 |
| A6 | 对照：普通页面「头动：开」（今天的路径），同样转头 | CPU、draws/s | 预期 draws≈ticks（桌面测试已证） |
| A7 | 图层帧率 | `dumpsys SurfaceFlinger --latency` 或系统调试叠加，记录页面图层刷新率；转头与静止对比 | 记录。是否随画布无更新而降低 |
| A8 | 退出：点「退出空间」；系统返回；离开页面；进入中途系统返回 | 状态是否恢复，`end` 是否触发，有无残留传感器 | 全部回到普通页面，无异常日志 |
| A9 | 退出后切回「头动」 | 重新校准是否恢复，约 256 ms 锁定 | 恢复 |
| A10 | 空间中点按画布 | 点按坐标是否仍对应画布像素；`GazeController` 停留是否不触发 | 记录。停留预期不可用 |
| A11 | `inline` + `rokid-ring` 会话（需把 `createSpaceSession` 改为 `mode:'inline',ring:true` 重新打包） | `inputSources`、`select` 是否到达；`onRingEvent` 是否还会到 | 记录两路是否互斥 |
| A12 | 连续进入/退出 20 次 | 内存、重复会话、监听器泄漏 | 稳定 |

## B. 原生立方体与 Mono3D 立方体

| # | 步骤 | 记录 |
| --- | --- | --- |
| B1 | 原生 `<box>` 页面，静止 30 s、`@keyframes` 旋转 30 s | CPU、系统图层帧率、温度 |
| B2 | Mono3D 立方体（空间页，普通模式，转动开，fps=15 与 40 各一次） | CPU、`draws/s`、实际帧率（基线 2× 采样约 3.96 FPS，1× 约 110.6% CPU） |
| B3 | 原生 `<model>` Misa Hello 循环 | 载入时间、CPU、帧率、内存（1.22 MB 文件） |
| B4 | 原生 vs Mono3D 画面 | 同一姿态拍照：单绿外观、面明暗、轮廓、边缘锯齿、深度遮挡、透视差异 |
| B5 | Misa `COLOR_0` 顶点色是否显示 | 记录 |
| B6 | 大文件：Misa-TaiChi 5.14 MB 或 4062 面版 | 是否载入、时间、失败时子节点是否出现 |

## C. Ring 手势

| # | 步骤 | 期望 |
| --- | --- | --- |
| C1 | 空间页（普通模式）Swipe 左右各 20 次 | 每次一次视图切换，不滚动页面；`keyup` 只处理一次 |
| C2 | Tap | 不被拦截，激活焦点按钮（默认动作保留） |
| C3 | Fist（普通模式、空间模式） | 普通模式：无效果；空间：退出 |
| C4 | DoubleTap | 平台默认（返回或关闭根页面），不被拦截 |
| C5 | 响应时间 | Ring 事件到 `setData` 的延迟（在 `onRingEvent` 里 `performance.now()` 打点） |
| C6 | 失去焦点后 keyup 不到 | 记录是否出现悬空 keydown |
| C7 | 空间模式里 immersive-ar 下 `onRingEvent` 是否继续到达 | 记录 |
| C8 | 旧版 0.21 固件上同一个包 | 无 Ring 入口、无异常、画面同 v0.21 示例 |

## 结果表

每个编号一行：设备固件版本、日期、CPU（单核%）、FPS、通过/不通过、原始日志文件名。负面结果原样保留。
