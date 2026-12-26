# 3DoF 交互模板

从仓库根目录生成一个本地 HTML，双击即可预览。只写新文件，目标存在时请换一个文件名。使用本机 Node 和仓库已有构建模块，无需服务端、联网或传感器权限。

```sh
mkdir -p .gym-local
node examples/interaction-lab/build.mjs .gym-local/interaction-lab.html
node --test examples/interaction-lab/compat.test.mjs
node --test tools/interaction-lab.test.mjs
```

三个模板都能单独下载场景 JSON。[技能参考](../../skills/aiui-mono3d/references/interaction-lab.md) 给出可复制的三份配置和接入方法。[templates.js](templates.js) 负责在独占的 480 × 352 画布上交接播放器。原始单层 `defineScene` 用于立方体，带触发器的配置使用 `defineStage`。

| 模板 | 操作 | 实际绘制路径 |
| --- | --- | --- |
| 角色教练 | 数字 1、2、3 选择慢跑、跳绳、拳击。向左或右转到 3° 停留 450 毫秒，回正后可再触发。 | [Gym](../characters/misa-gym/README.md) 角色和场馆线框，Stage 直接选片，按原始动作行发出开始和半程标记。 |
| 空间导览 | 点击立方体的可见面，或按 1 至 6 查阅面名和亮度。调整朝向后，中心准星在同一面停留 650 毫秒即可选中。 | [openCube](../cube-lab/scene.js) 以 2× 渲染并检测提交后的可见面。 |
| 轻量菜单 | 点击屏内按钮、按 1 或 2，或在左、右 3° 停留 450 毫秒。左 8° 停留 300 毫秒返回慢跑。 | [trainingMenu](../stage-lab/menu.js) 通过 `createStageInput` 驱动 [Dynamic 和 SequencePlayer](menu.js)，转头只改变指向。 |

左右键每次调整 1°。手动选择后，移动滑块或按方向键重新启用停留。暂停、隐藏和回正都会重置停留。模拟只改变原地朝向，未接入佩戴输入、识别器、物理按键或设备权限。

## 回放口径

菜单从可信 Gym 源按固定视角生成两段 192 × 144 单绿预览，摆放在舞台上方。慢跑原始 60 fps 每 5 行取一行，拳击 48 fps 每 4 行取一行，得到 12 fps 的 30 和 18 帧，周期仍为 2.5 和 1.5 秒。编码、解码使用已有 M3S 格式。`MotionTransition` 通过 Dynamic 控制显示采样，选片重开该片段，未增加姿态混合。标记沿用未取模源时间，手动选片重置游标。画布提交与物理显示刷新分开计量。

定向测试读取生成页面里的实际字节，独立用角色 ABI 渲染并逐像素核对全部菜单帧，检查三份配置回读、模拟停留、按键和点击、跨循环事件、无传感器、慢读被替换、暂停、隐藏及释放。真实浏览器可在断网情况下按上表逐项验证，再下载三份 JSON 核对。
