<!-- mono3d-report {"date":"未记录","version":"未记录","revision":"未记录","device":"构建机型号未记录 / RG","host":"未记录","clock":"40 Hz 源帧","conditions":"固定与动态关键帧，录屏未记录","summary":"1,360 帧像素一致，存储与跳转成本需权衡","reproduced":"未复测","files":[]} -->

# 从 GLB 到单绿跟练

[简体中文](hybrid.md) · [English](hybrid.en.md) · [日本語](hybrid.ja.md) · [Français](hybrid.fr.md)

## 导入动作

在仓库根目录运行。只有[离线工具](../tools/glb/bake.mjs)需要安装依赖。输出目录必须是新目录。

```sh
npm ci --ignore-scripts --prefix tools/glb
npm run bake:glb -- examples/characters/monkey-v3/Honey.glb --list
npm run bake:glb -- examples/characters/monkey-v3/Honey.glb ../knee --clip KneeLift --scale 2
npm run test:glb
```

按名称或从 0 开始的序号指定 `--clip`，默认首段。静态模型旋转一圈，时长两秒。先遍历全部姿势确定镜头，再均匀采样，末尾不重复第一帧。默认 480 × 352，`--fps 40`，`--levels 11` 档绿加透明色，`--scale 1`。可选 2× 超采样、`--yaw=30` 调整朝向、`--max-interval 80` 限制跳转跨度、`--max-bytes 16777216` 限制单个回放文件大小。

- `motion.m3s` 可直接交给播放器。Ink 工程只需带 `motion.wasm`，以 `new Uint8Array(await asset.arrayBuffer(), meta.wasmOffset)` 读取。它只存数据，不执行。`motion.json` 记录偏移量、采样和关键帧，`poster.png` 是回放首帧。
- 使用本地、资源完整的 GLB 2.0。支持三角网格、节点动画、骨骼蒙皮、变形、顶点色及内嵌 PNG/JPEG 的基础色和透明裁切。每个图元最多 65,536 个顶点。使用首套 UV，按边缘夹取，半透明材质按阈值裁切。工具不加载外部文件，不支持 Draco、KTX2 或完整 PBR。灯光为单绿显示重新计算，导出结果与原彩色渲染会有差异。
- 工具将动作烘焙为二维序列。自由观察需要另行提供同一动作的实时渲染回调。眼镜端无需 Three.js。

## 在跟练和自由观察之间切换

[完整的马匹示例](../examples/hybrid.ink.in)用同一个时间轴。轻点进出自由观察，跟练时滑动切换全身和肩侧。转头依赖姿态传感器，无信号时可滑动调整。RG 已核对切换路径，实时绘制成本仍随网格复杂度变化。

```sh
node tools/sequence-bench.mjs --hybrid ../hybrid
aix check ../hybrid
aix pack ../hybrid -o ../hybrid.aix
```

```js
import {SequencePlayer} from '../lib/sequence.js'
import {HybridPlayer} from '../lib/hybrid.js'

const actor = new HybridPlayer(new SequencePlayer(bytes), renderLive)
await actor.preload('next', cancelled => readNext(cancelled), renderNextLive)

// Inside the host's frame loop
drawRGBA(actor.frame(elapsedMs, observing ? camera : null))
actor.idle(pacer.idleMs(performance.now()))
if (advance && actor.activate('next')) resetActionClock()

// On hide or unload
actor.cancel()
```

`renderLive(seconds, camera)` 返回独立 RGBA 视图，不能覆盖回放缓冲。传入单位矩阵也会启动实时绘制，传入 `null` 回到该时刻的回放帧。宿主管理时钟、传感器和画布提交。

[播放器](../lib/hybrid.js)只保留一个候选动作。相同 ID 共用读取，改选或退出后丢弃迟到的结果。加载失败可重试，调用方处理 Promise 拒绝和解码错误。默认上限为 4 MiB 的输入缓冲，另需一张解码画面。首帧每批最多 512 条指令，每次最多 32 批，批间检查空闲时间。预算是软限制，解析表格、分配缓冲和单批解码可能超时。候选未就绪时 `activate` 返回 false，当前动作继续。

## 动态关键帧

`bakeSequence({count, draw, keyInterval:'auto', maxKeyInterval:80})` 逐帧比较完整编码与差量编码的实际指令数，并在给定最大间隔内寻找总体积最小的方案。回调只绘制一次，离线过程需要临时编码缓冲。默认上限为两秒。等间隔结果仍用 M3S1，非等间隔用 M3S2，将关键帧标记放在偏移量最高位。旧播放器应继续使用整数间隔。手动调用时默认仍为一秒固定间隔，GLB 工具默认自动选择。

在相同的 40 Hz 单绿源帧上，与每 40 帧固定插入关键帧比较。下表为本地马术动作的 M3S 字节数。1,360 帧、14 个循环接缝和 280 次随机定位均逐像素相同。原始素材不随仓库发布。最大回溯范围由一秒放宽到两秒，任意跳转时可能多解码。体积变化不代表 AIX 包大小、功耗或帧率变化。

| 动作 | 帧数 | 固定 | 自动 | 减少 |
| --- | ---: | ---: | ---: | ---: |
| 热身 | 504 | 809,130 | 705,498 | 12.81% |
| 慢步八视角 | 376 | 2,367,010 | 2,181,508 | 7.84% |
| 喂马 | 480 | 2,601,278 | 1,979,472 | 23.90% |
| 合计 | 1,360 | 5,777,418 | 4,866,478 | 15.77% |
