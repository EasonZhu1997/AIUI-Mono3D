# 转头选片与按键回退

在仓库根目录用 Node 22 或 24 运行一次[短示例](head-replay.mjs)。无需安装依赖、接眼镜或打开浏览器。

```sh
node examples/interaction-lab/head-replay.mjs
```

脚本把合成的四元数送入 `SceneCamera` 的 `head` 模式，驱动[轻量菜单](menu.js)。它用内存画布和虚拟时钟跑完下列步骤，成功时输出一行 JSON，包含 `"synthetic":true`、`"wearTested":false` 和 `"firstFramesChecked":2`。断言失败时进程以非零状态退出。

| 合成时间 | 操作 | 应看到的结果 |
| --- | --- | --- |
| 0–300 毫秒 | 保持偏航 −179° 完成校准 | 进入 `tracking` |
| 350–800 毫秒 | 右转 3° 到 +178°，保持 450 毫秒 | 只确认一次，选中拳击 |
| 1520 毫秒 | 传感器已停报 720 毫秒，按一次 Enter | 降级到 `unavailable`，旧指向失效 |
| 同一时刻 | 手动聚焦慢跑，再按 Enter | 选中慢跑 |
| 1600–1900 毫秒 | 在 60° 方向重新校准，模拟旧回调迟到 | 新朝向成为正前方，没有额外选片 |

两次切换都检查播放器的当前片段，并逐行比较画布中的缩略图与该片段第 0 帧的 RGBA。退出时检查两次启动、两次释放，以及监听器和调度回调都已清空。

## 转头只移动焦点

如果希望用户看准后再按键，可在独立的 `GazeController` 或 `createStageInput` 中设置 `dwellConfirm: false`。此时热点仍更新 `focus`，停留进度保持为 0。省略此选项沿用自动停留确认。它只控制热点，单独声明的按键和角度规则仍会执行。下例只配置一个热点，复用应用已有的相机和选片函数。

```js
import {createStageInput} from 'aiui-mono3d/stage'

const input = createStageInput({
  layers: [{id: 'coach', asset: 'original', clip: 'jog'}],
  hotspots: [{id: 'box', x: 250, y: 150, width: 90, height: 52}],
  triggers: [{hotspot: 'box', layer: 'coach', clip: 'boxing'}]
}, camera, {dwellConfirm: false, select: (layer, clip) => selectClip(clip)})

// 每次成功提交画面后，传入同一帧的视图和单调递增的毫秒时间。
function onSubmitted(nowMs, view) { input.update(nowMs, view) }
function onKeyUp(event) { return input.onKeyUp(event) }
```

传感器不可用时仍可用方向键或 `input.dispatch('focus', 'box')` 选中热点，再按 Enter。手动选中后调用 `input.setPointing(true)` 可重新启用头动指向。相机的拥有者负责在隐藏时调用 `camera.hide()`、重显时调用 `camera.show()`，在焦点变化时调用 `camera.setFocused(value)`。退出时释放 `input` 和相机。

## 校准和防误触

- 传入 `[x, y, z, w]` 四元数。传感器时间戳只用于同一次订阅内的排序。开始收到带时间戳的读数后，缺失、重复和倒序时间戳都不会更新姿态。全程无时间戳的旧宿主仍可使用本地时钟。
- 校准至少需要 4 个有效读数，首末读数相隔至少 256 毫秒。等待刷新不能补足样本。超过 3200 毫秒仍未校准，或跟踪中连续 720 毫秒没有有效更新，下一次检查会释放传感器。可调用 `camera.recenter()` 从新朝向重新采样。
- 自动确认要求显示时间和有效读数覆盖停留时长。默认任一间隔超过 250 毫秒，未完成的停留重新计时。已确认的热点要实际离开再进入才会重触发。即使把热点停留设为 0 毫秒，`head` 也需两次不同读数，`simulate` 仍可立即命中。
- 相对偏航和侧倾进入后半圈后，跨过 ±180° 时保留进入方向，回到正面半圈后再按当前方向判定。固定眼点只做 3DoF 旋转，无法测量平移、眼球视线或距离。

运行 `node --test --test-concurrency=1 tools/head-input-replay.test.mjs` 复核三轴转向、静止噪声、停报、焦点切换和重复确认。合成结果只验证软件行为。真实佩戴时的长期漂移、误触率、按键映射、权限和显示延迟需要单独实测。
