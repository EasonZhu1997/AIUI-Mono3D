<!-- mono3d-report {"date":"未记录","version":"motion-preview-1","revision":"未记录","device":"未记录","host":"未记录","clock":"60 Hz 源帧","conditions":"固定镜头，录屏未记录","summary":"1,350 个预渲染姿势，转头需实时路径","reproduced":"未复测","files":[]} -->

# Misa 跟练 · 动作切换试用版

此页记录预渲染版。需要在眼镜上从关节数据生成画面，可试用 [Misa Live 动态缓存版](dynamic.md)。

[简体中文](motion.md) · [English](motion.en.md) · [日本語](motion.ja.md) · [Français](motion.fr.md) · [GitHub Release](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/motion-preview-1)

![Misa · 4,062](../examples/characters/misa-4062/Misa.png)

## 直接试用

1. 下载 [Mono3D-Misa.html](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/motion-preview-1/Mono3D-Misa.html)，保存后在浏览器打开。页面可离线使用。右上角可切换简体中文、English 和日本語。
2. 选择「自适应」并重新开始。观察目标帧率，等前后动作预热后点「下一个」，查看切入时已有多少帧可用。改为「固定 60」重复相同操作。方向键换动作，空格暂停或继续。
3. 在 RG 眼镜试用可下载[中文 AIX](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/motion-preview-1/Mono3D-Misa-zh.aix)。安装到支持 AIUI 的开发设备后，滑动换动作，轻点暂停或继续。眼镜示例默认开启自适应，开关对比在浏览器进行。

需要制作自己的动画，可下载 [Misa.glb](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/motion-preview-1/Misa.glb)。[模型和 8 个动作](../examples/characters/misa-4062/)采用 [MIT](../LICENSE) 许可。允许修改、再分发和商用，需保留原版权和许可声明。4,062 个三角面、26 个关节节点，背面几何不完整。

## 实际运行方式

3D 模型先按固定镜头渲染为 1,350 个姿势，每秒采样 60 次。眼镜按时间选择姿势，通过[行数据解码器](../lib/rows.js)还原原始单绿像素。每个姿势可独立定位。自由转头或改变灯光仍需使用实时 3D。GLB 是交换文件，示例从紧凑姿势数据生成，直接修改 GLB 不会改变示例。

- [MotionTransition](../lib/transition.js) 根据绘制耗时，从 40 逐档升到 45、50、55、60 FPS。动作比较平缓时优先开始升帧，持续超预算时降档。手动换动作立即处理，准备好时可保持当前档位。
- MotionWarmup 利用空闲时间轮流准备相邻两个动作，各最多 12 帧。预热图像共用 4 MiB 上限，大动作能准备的帧数可能较少。这个上限不含原始数据和工作内存。离开页面释放队列，过期加载结果会被丢弃。
- 「固定 60」使用同一素材，直接请求 60 FPS，关闭上述调度。「画布绘制」指浏览器每秒提交的画面数。目标帧率、实际绘制次数和眼镜屏幕呈现帧率可能不同。

## 从源码生成

使用 Node.js 22 或 24，在仓库根目录运行。输出目录必须为新目录。第二行可选，生成不含 Misa 的太空伙伴示例。仅最后两步需要 AIX CLI。


```sh
npm run demo:motion -- ../misa-preview
npm run demo:motion -- ../space-preview --space
aix check ../misa-preview/zh
aix pack ../misa-preview/zh -o ../Misa-zh.aix
```

生成目录内有独立 HTML、LICENSE 和 zh、en、ja、fr 四个眼镜工程。接入自己的播放器时，参考[共享播放循环](../examples/motion/player.js)。动画进度取单调时钟，每次屏幕回调只执行一次调度。重建两个可选的 Wasm 模块时使用以下命令。


```sh
npx --package=assemblyscript@0.27.31 asc tools/rows.ts --outFile assets/rows.wasm --runtime stub --noAssert --importMemory --optimize --noExportMemory
npx --package=assemblyscript@0.27.31 asc examples/characters/misa-4062/raster.ts --outFile examples/characters/misa-4062/raster.wasm --runtime stub --noAssert --importMemory --optimize --noExportMemory
npm test
```
