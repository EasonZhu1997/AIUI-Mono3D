# 一起完善 Mono3D

**简体中文** · [English](CONTRIBUTING.en.md) · [日本語](CONTRIBUTING.ja.md) · [Français](CONTRIBUTING.fr.md)

无需眼镜也可以参与。解压后，在根目录用 Node.js 22 或 24 先运行 `npm run setup:tests`，再运行 `npm test`。打开 [recording.html](recording.html) 即可体验录屏实验室。代码采用 MIT 许可，提交前请确认拥有分享权限。

## 第一次提 PR

想用浏览器做一个小改动，可以从 [#1 · 复制本轮性能数据](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/1) 开始。录屏实验室的页面模板在 [examples/lab.html.in](examples/lab.html.in)。

1. 看看 Issue 里有没有人正在做。愿意接手就留个言，或从[其他入门任务](https://github.com/EasonZhu1997/AIUI-Mono3D/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)里挑一个。
2. Fork 仓库，克隆自己的副本，从最新的 `main` 新建分支。按下方清单测试后，把分支推到自己的仓库。
3. 向 `EasonZhu1997/AIUI-Mono3D` 的 `main` 发起 PR。写清楚怎么复现和验证。完整解决某个 Issue 时，在描述里写上 `Closes #编号`，例如 `Closes #1`。

如果只是发现某个角度会穿模，或一打开录屏就掉帧，也欢迎直接[提交性能反馈](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/new?template=performance.md)。能让别人复现的一小段操作就很有用。

## 想试试渲染和调度

1. **遮挡**。打开四环演示，暂停并拖动视角。找出线段中点排序与网格深度测试产生不同遮挡的例子。可以尝试只在交叉附近拆分线段，给出拆分前后的段数、耗时和画面。
2. **预备动作**。用 `FramePacer.idleMs` 写一个按截止时间分批完成的小任务。在模拟显示时钟中加入唤醒延迟、回调丢失、连续换动作，统计迟到次数和最长等待。
3. **内核运算**。针对空白区域、单绿输出和深度写入改进 MoonBit 路径。保持 1× 与 2× 路径的像素位置和遮挡一致，附上可复测的前后耗时。

## 提交前

- 从当前版本建分支，一次提交解决一个问题。优先提交小而可复现的测试。
- 修改 JS 后运行 `npm run demo`、`npm test` 和 `npm run bench`。模板在 `examples/`，生成的两个 recording 文件要同步提交。用 `npm run check:offline` 核对生成物与源码。
- 可用 `npm run bench:compare -- ../baseline` 与可信的本地源码快照交替计时，逐帧比较 RGBA 和发光像素数，逐字节核对自动关键帧编码。两份源码均已具备 `tools/glb` 的依赖时，追加 `--glb` 检查三组模型。结果只反映本机 CPU 耗时。
- 修改 MoonBit 后按 README 编译，运行 `node tools/kernel.mjs` 更新 `assets/mono3d.wasm`，然后运行 `npm run demo` 和 `npm test`，同时提交源代码。观马演示会同步打包后的共享内存内核。请一并提交更新过的 `demo.html`。
- 说明测试机型、采样和录屏状态。浏览器、普通录屏和带相机混录的数据分别写。性能比较用同一设备、相同场景、前后交换顺序。没有真机时直接说明本机结果。
- 不提交设备序列号、绝对路径、令牌、隐私影像、未授权角色或商业应用包。可用新建的几何示例重现。不要用重复帧或跳动作来提高数字。
