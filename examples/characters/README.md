# Misa 与小猴子 · 可动模型

**简体中文** · [English](README.en.md) · [日本語](README.ja.md) · [Français](README.fr.md)

**[Misa 松风 · 二十四式太极拳](misa-taichi/README.md)** · [离线播放](../../index.html) · [动画 GLB](misa-taichi/Misa-TaiChi.glb)

**[Misa 360 · 1,000 面全视角模型](misa-360/README.md)** · [GLB](misa-360/Misa.glb) · [360°](misa-360/Misa.png)

[Misa eye-v3](misa-eye-v3/README.md) · 可选补充，869 顶点、右食指戒圈、双腕无表

`r2` 默认使用预生成的精确转向核，始终绘制全行，画面和调度不变。加 `--stock-kernel` 可恢复原 R2 核。此前 RG1 的少量常速样本中，全行绘制中位耗时约从 19.1 ms 降到 16.5 ms。RG2 未测，引擎无法消除整机变慢的原因。

[流畅转向](misa-eye-v3/TURN.md)默认关闭。开启后，八个动作都使用直接呈现。全行和半行都不额外限帧，CPU 占用可能上升。加 `--turn-hz=30` 可恢复原来的转向上限。持续慢帧时会隔行绘制并复制补齐，细线可能断续或变粗。耗时持续回落后，即使还在转向也会恢复全行。停转或暂停立即恢复。加 `--no-half-rows` 可保持全行，或用 `--turn-threshold-ms=26` 调整进入和恢复门槛。恢复门槛为进入门槛的 60%（默认 15.6 ms），能减少误切换，不会让每帧更快。

```sh
npm ci --ignore-scripts --prefix examples/characters/misa-live
npm run demo:misa-eye-v3 -- ../eye-smooth zh r2 --smooth-turn
```

**可选光影 · Gym 与 eye-v3 R2**

先按上面的命令准备锁定的 AssemblyScript 0.27.31。在仓库根目录为每次构建指定新路径。

```sh
npm run demo:gym -- ../gym-light zh --light=enhanced
npm run preview:gym -- ../gym-light.html zh --light=enhanced
npm run demo:misa-eye-v3 -- ../eye-light zh r2 --light=enhanced
```

`enhanced` 同时开启主光和弱补光、单像素描边、随抬脚淡出的接触微光。用逗号组合开关，例如 `--light=dual,left,outline=120,contact`。`dual` 可拆为 `key` 和 `fill`，`left` 对调光向。`outline` 的强度为 1–255，默认 160。省略列表中的项目即可单独关闭。

省略 `--light` 或选 `original` 恢复预编译原画。R2 仍用全行快速核，加 `--stock-kernel` 可恢复原核。增强会增加绘制耗时，帧率策略不变，真机耗时待测。 [运行时切换](RENDERING.md#misa-light)

想改动作或研究网格，请下载下表中的 GLB。四份文件均按 glTF 2.0 导出，每份都内嵌贴图与动作，可单独拖入支持 glTF 的 3D 工具。想在 RG 上先试接近 60 FPS 的轻量骨架，可从 [AI Skill](../../README.md#ai-skill) 开始。

**[Misa 4,062 · 8 个动作 / 8 motions / 8 動作](misa-4062/)**　·　[简体中文](../../reports/dynamic.md) · [English](../../reports/dynamic.en.md) · [日本語](../../reports/dynamic.ja.md) · [Français](../../reports/dynamic.fr.md)

**Misa Live Mesh · 1,765 △**　·　[简体中文](misa-live/README.md) · [English](misa-live/README.en.md) · [日本語](misa-live/README.ja.md) · [Français](misa-live/README.fr.md)

新版采用顶点色，专为正面跟练制作。可选择[眼镜端实时生成和缓存](../../reports/dynamic.md)或[预渲染回放](../../reports/motion.md)。下表保留 V4 和小猴子，方便已有工程继续引用。

| 角色 | 原色 | 单绿 | 每个模型的三角面 | 动作 |
| --- | --- | --- | ---: | --- |
| Misa V4 | [运动服](misa-v4/Misa_Retro.glb) | [单绿](misa-v4/Misa_Green.glb) | 3,660 | 慢跑、快走、打招呼 |
| 小猴子 V3 | [黄色 Honey](monkey-v3/Honey.glb) | [单绿 Mint](monkey-v3/Mint.glb) | 500 | 抬膝踏步 |

## 离线看动作

下载并解压仓库，在支持 WebGL 2 的浏览器里双击下列页面。保留目录结构和共用的 `preview.js`，无需安装依赖。页面由建模源码直接绘制，漫画描边、灯光和转台效果只在浏览器中展示。导入 GLB 后，请在查看器里选择对应的动画片段。

### Misa V4

![Misa 正面、招手与单绿跑姿](misa-v4/Misa.png)

打开 [misa-v4/index.html](misa-v4/index.html)，拖动角色或按左右键转身，按空格暂停。可切换复古、柔光和单绿等显示效果。模型有 63 个网格，使用节点变换驱动，三个动作可分别循环。

| 片段 | 动作 | 一轮时长 |
| --- | --- | ---: |
| `MisaJog` | 慢跑 | 0.80 秒 |
| `MisaWalk` | 快走 | 1.13 秒 |
| `MisaWave` | 打招呼 | 2.10 秒 |

### 小猴子 V3

![黄色与单绿小猴子的正面、侧面、背面和踏步](monkey-v3/view.png)

打开 [monkey-v3/index.html](monkey-v3/index.html)，选「背面」观察尾巴和脚步，选「并排对比」查看柔光和漫画描边。躯干、双腿和尾巴共用连续网格。导入时保留蒙皮，播放 `KneeLift`，每秒循环一次。

## RG 上的性能边界

2026 年 12 月 19 日，使用 RG 眼镜上的独立 AIUI 测试页，按显示回调播放单人 `MisaJog`，画布 480 × 352，不限帧。测试使用 Mono3D v0.14.0 的 1× Wasm 软件光栅器与额外的 UV 采样模块，保留原来的 7 张贴图。每段 45 秒，剔除首尾各 2 秒。两种状态分别测两段，取两段平均值。

| Misa 单绿版 | 图层实际呈现 | 宿主 CPU | 录屏进程 CPU |
| --- | ---: | ---: | ---: |
| 不录屏 | 6.85 FPS | 95.6% | — |
| 系统普通录屏 | 6.78 FPS | 95.6% | 6.3% |

呈现帧率按 SurfaceFlinger 去重时间戳计算，CPU 以一个核心为 100%。**这个模型适合作为精细造型参考和性能对照，尚未达到 60 FPS。** 当前引擎需要调用方处理 glTF 解析、动作插值与贴图采样，本目录不包含真机测试页。小猴子 V3 的网格版未做同条件实测。两款均未验证带相机的 AR 混录。

## 修改预览

[Misa 建模](misa-v4/misa.js) · [小猴子建模与动作](monkey-v3/main.js) · [躯干与尾巴蒙皮](monkey-v3/lower.js) · [漫画描边](monkey-v3/comic.js)

改动预览源码后，在本目录用 Node.js 22 或 24 重建共用的浏览器脚本。

```sh
npm install --no-package-lock
npm run build
```

构建只更新 `preview.js`，GLB 和 PNG 保持原样。要导出新的模型，可在对应页面的浏览器控制台调用下表中的方法，返回 GLB 字节数组。

| 页面 | 原色 | 单绿 |
| --- | --- | --- |
| Misa | `await window.exportMisa(false)` | `await window.exportMisa(true)` |
| 小猴子 | `await window.exportOne(0)` | `await window.exportOne(1)` |

[项目许可](../../LICENSE) · [Three.js r164 许可](THREE-LICENSE.txt)
