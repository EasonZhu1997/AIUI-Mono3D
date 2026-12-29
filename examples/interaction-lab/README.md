# 3DoF 交互模板

想先验证转头选片和断流后的按键回退，可以直接运行 `node examples/interaction-lab/head-replay.mjs`。[合成回放说明](HEAD-REPLAY.md)列出了预期结果和手动确认的接法。

从仓库根目录生成一个本地 HTML，双击即可预览。只写新文件，目标存在时请换一个文件名。使用本机 Node 和仓库已有构建模块，无需服务端、联网或传感器权限。

```sh
mkdir -p .gym-local
node examples/interaction-lab/build.mjs .gym-local/interaction-lab.html
node --test examples/interaction-lab/compat.test.mjs
node --test tools/interaction-lab.test.mjs
```

三个模板都能单独下载场景 JSON。用「读取场景 JSON」在任意标签下重新打开，页面按文件自动切到对应模板。菜单还可选择「试试半程自动换片」，将两个动作的标记和切换规则一并导出。[技能参考](../../skills/aiui-mono3d/references/interaction-lab.md) 给出可复制的三份配置和接入方法。[templates.js](templates.js) 负责在独占的 480 × 352 画布上交接播放器。教练用 `defineStage`，导览用 `defineScene`，菜单把舞台数据中的单层动作、热点和触发器交给 `defineScene`。详见[交互场景与动作标记](../../docs/INTERACTION.md)。

| 模板 | 操作 | 实际绘制路径 |
| --- | --- | --- |
| 角色教练 | 数字 1、2、3 选择慢跑、跳绳、拳击。向左或右转到 3° 停留 450 毫秒，回正后可再触发。 | [Gym](../characters/misa-gym/README.md) 角色和场馆线框，Stage 直接选片，按原始动作行发出开始和半程标记。 |
| 空间导览 | 点击立方体的可见面，或按 1 至 6 查阅面名和亮度。调整朝向后，中心准星在同一面停留 650 毫秒即可选中。 | [openCube](../cube-lab/scene.js) 以 2× 渲染并检测提交后的可见面。 |
| 轻量菜单 | 点击屏内按钮、按 1 或 2，或在左、右 3° 停留 450 毫秒。左 8° 停留 300 毫秒返回慢跑。 | [trainingMenu](../stage-lab/menu.js) 通过 `createMono3DPlayer` 驱动 [Dynamic 和 SequencePlayer](menu.js)，转头只改变指向。 |

左右键每次调整 1°。手动选择后，移动滑块或按方向键重新启用停留。暂停、隐藏和回正都会重置停留。模拟只改变原地朝向，未接入佩戴输入、识别器、物理按键或设备权限。

## 回读和离线验证

`await deck.load(json)` 接受导出的字符串或已解析对象，返回后重新取 `deck.player`。回读会先校验场景，再交接画布。仅接收这三类模板已有的素材和控件，导入页只打开 64 KiB 以内的本地 JSON。可以调整热点、停留时间、标记和触发条件。未知素材、位置平移、无效行号和可执行字段会被拒绝。文件不含已播放时长或累计停留，切换标签后迟到的读取不能覆盖新场景。

有独立的 Chromium 153 无头版时，可显式指定 `chrome-headless-shell` 的路径并检查本地页面。脚本只在临时配置目录中运行，禁用后台网络和更新，用匿名管道操作离线文件。可选的最后一个参数指定已建好的空截图目录。

```sh
node examples/interaction-lab/check-page.mjs "$CHROMIUM_HEADLESS_SHELL" .gym-local/interaction-lab.html
```

可在命令末尾追加新目录路径保存两种视口的页面截图。脚本会创建目录，遇到同名截图即停止，保留旧文件。

检查覆盖 1280 × 900 和 390 × 844 两种视口、暂停和恢复、点击和键盘、模拟停留、自动换片及四种配置的实际下载和回读。无头浏览器只用于验证行为。

## 回放口径

菜单从可信 Gym 源按固定视角生成两段 192 × 144 单绿预览，摆放在舞台上方。慢跑原始 60 fps 每 5 行取一行，拳击 48 fps 每 4 行取一行，得到 12 fps 的 30 和 18 帧，周期仍为 2.5 和 1.5 秒。编码、解码使用已有 M3S 格式。`MotionTransition` 通过 Dynamic 控制显示采样，选片重开该片段，未增加姿态混合。标记沿用未取模源时间，手动选片重置游标。画布提交与物理显示刷新分开计量。

定向测试读取生成页面里的实际字节，独立用角色 ABI 渲染并逐像素核对全部菜单帧，检查三份配置回读、模拟停留、按键和点击、跨循环事件、无传感器、慢读被替换、暂停、隐藏及释放。真实浏览器可在断网情况下按上表逐项验证，再下载三份 JSON 核对。
