<!-- mono3d-report {"date":"未记录","version":"基线 7533421 / Canvas Boost 0.4.0","revision":"7533421","device":"Rokid RG","host":"Android 12","clock":"SurfaceFlinger 去重呈现","conditions":"静置，合成转头，未录屏","summary":"跟练优先更新视角，真人转头待验证","reproduced":"未复测","files":["rg-comparison.json"]} -->

# RG 真机对比与测试方案

[简体中文](rg-comparison.md) · [English](rg-comparison.en.md) · [日本語](rg-comparison.ja.md) · [Français](rg-comparison.fr.md) · [JSON](rg-comparison.json) · [纯实时 3D 开关对照](rg-realtime.md) · [PR #10](https://github.com/EasonZhu1997/AIUI-Mono3D/pull/10)

**跟练优先及时更新视角，展示按场景选提交方式。** 单台 RG，Android 12，480 × 352 单绿，60 Hz，未录屏。设备全程静置。下列转头输入由程序生成，真人佩戴时的漂移、抖动和光学延迟仍待验证。

## 接入后的真机复测

| 场景 | 直接提交 FPS | 双缓冲 FPS | 最低单秒帧数，直接 → 双缓冲 | 默认 |
| --- | ---: | ---: | ---: | --- |
| Canvas 四环，每环 48 段，开启高光 | 19.92 | 53.86 | 16 → 52 | 双缓冲 |
| 马匹全身，Wasm 实时光栅化，1× 采样 | 4.03 | 4.21 | 4 → 4 | 直接提交 |

两种场景分别在诊断包里按直接、双缓冲、双缓冲、直接的次序测量，每段 12 秒，从段首第 3 秒取到第 11 秒，重置同一动画时间。四环的长帧间隔从 294 次降到 98 次。马匹是压力测试，换提交方式后仍只有约 4 FPS，现阶段不适合拿它做流畅跟练。两组均确认未回退。

| Misa 轨迹，预热后各 60 秒 | 呈现次数 | FPS | 最低单秒 | P95 / P99 间隔 | 超过 25 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 小步快跑 | 3,546 | 59.10 | 56 | 16.67 / 33.33 ms | 51 |
| 无跳开合 | 3,532 | 58.87 | 54 | 16.67 / 33.33 ms | 59 |

用 [ADB 采样器](../tools/rg.mjs) 读取两个独立诊断包。仅加测试起点标记并指定起始动作。两组最大间隔均约 50 ms。帧率接近 60，仍有漏帧。

## 选择渲染方式的依据

[Mono3D 7533421](https://github.com/EasonZhu1997/AIUI-Mono3D/commit/753342166ea6c6984e6befb873d1bd31e2709adf) · [Canvas Boost 0.4.0](https://github.com/1977744311/aiui-canvas-boost/tree/76f830555c98700fcc058bbcfd20c6c12b2ec24b) · [Chuzhao3D 0.6.0](https://github.com/1977744311/aiui-chuzhao3d/tree/b5a9b8b8c773299a75066afad72489e39daaac61)

以下为接入前的 28 个对照窗口，共 304 秒、14,625 次画面呈现。Misa 使用 4,062 个三角面、26 个关节。无跳开合的 200 × 256 局部画布在转头时分块投影，缓存已填满。

| Mono3D 无跳开合 | FPS | 最低单秒 | 超过 25 ms |
| --- | ---: | ---: | ---: |
| 逐块读取画布 | 45.77 | 39 | 312 |
| 仅共享局部快照 | 58.04 | 56 | 45 |
| 仅预加载下一姿势 | 38.93 | 30 | 331 |
| 局部快照与预加载 | 58.37 | 56 | 36 |

两项一起开启时平均帧率提高 27.5%，长帧间隔减少 88.5%。主要收益来自共享局部快照。新版在快照不可用或创建失败时释放备用画布，停止预加载。表中的单独预加载来自旧版诊断开关。

| 保留局部缓存，切换提交方式 | 小步快跑 FPS | 提交 P50 / P95，ms | 无跳开合 FPS | 提交 P50 / P95，ms |
| --- | ---: | ---: | ---: | ---: |
| Mono3D 原提交 | 59.08 | 1.44 / 1.84 | 58.71 | 1.48 / 2.36 |
| Boost 直接提交 | 59.00 | 1.49 / 1.95 | 48.78 | 5.19 / 6.16 |
| Boost 全屏双缓冲 | 59.42 | 20.54 / 22.60 | 58.96 | 26.83 / 31.53 |

从应用读取姿态前计时，到对应帧的屏幕 `flush()` 返回为止。两条 Boost 路径都针对当前目标重建快照，测得的是整套接入的成本。全屏双缓冲相对 Mono3D 原提交仅多 0.33 和 0.25 FPS，却分别多等 19.10 和 25.35 ms。差值用舍入前数据计算。小幅增益可能来自波动。

| Steven 的飞机示例 | 直接提交 | 双缓冲 |
| --- | ---: | ---: |
| 关闭材质缓存 | 12.53 FPS | 34.20 FPS |
| 开启材质缓存 | 15.16 FPS | 34.58 FPS |

固定 Chuzhao3D 的 57 个部件、Wasm、深度遮挡、高光和 4 秒镜头循环，Canvas Boost 负责调度。双缓冲使用 `pattern`，八段均未回退。独立核验中，材质图集在直接提交和双缓冲下分别复用 2,355 和 5,001 次，关闭时均为零。核验不计入测速。飞机数据只适用于该模型。

## 如何接入

[Misa 空间图层](../examples/dynamic/SPATIAL.md) 在每个显示回调读取最新视角，不把整张屏幕排队。以下[展示接口](../lib/showcase.js)适合固定视点自动演示，使用独立画布。

```js
import { createShowcase } from './lib/showcase.js'

const display = createShowcase(ctx, (target, seconds) => {
  paintModel(target, seconds)
}, { buffered: true })

display.show()
```

`paintModel` 由应用提供，同步绘制整帧到传入的目标。展示接口负责清屏、调度与提交，每张画布只有一个循环。切镜头后调用 `invalidate()`，下次优先直接绘制。用 `setBuffered(false)` 做对照，`stats()` 查看实际模式。两张全屏 RGBA 画布约占 1.29 MiB，另有宿主开销。隐藏、内存警告和卸载时分别调用 `hide()`、`pressure()`、`dispose()`。内存警告后该实例保持直接提交。感谢 Steven。仅展示模块包含 [Canvas Boost 源码和 MIT 许可](../vendor/canvas-boost/)。Chuzhao3D 留在上游。

<a id="protocol"></a>
## 实机测试方案

在仓库根目录使用 Node.js 22 或 24、AIX CLI 和 ADB，连接一副空闲的开发眼镜。生成目录须为新路径。以下命令以中文轨迹包为例。另两种包分别使用 `misa-spatial` 和 `mono-showcase`，语言可换为 `en`、`ja` 或 `fr`。

```sh
npm run demo:spatial -- ../misa-spatial
npm run demo:trajectory -- ../misa-replay
npm run demo:showcase -- ../mono-showcase
aix check ../misa-replay/zh
aix pack ../misa-replay/zh -o ../misa-replay-zh.aix
```

**仅限本机调试时请在打包后停下。** AIX CLI 1.0.0 的 `install` 实测回执含 `Phone upload: dispatched`，云端索引未核实。卸载也可能派发远端删除。两项均须另获相应授权。以下启动步骤只适用于已授权且空闲的测试眼镜，先将 `ANDROID_SERIAL` 设为该设备串号，核实已安装的独立测试包与本地包的应用 ID、版本和 SHA-256 一致。`launch-page` 只请求打开已安装的页面，不会更新其代码。

```sh
: "${ANDROID_SERIAL:?ANDROID_SERIAL}"
export ANDROID_SERIAL
aix launch-page ../misa-replay-zh.aix pages/index/index -s "$ANDROID_SERIAL"
```

确认当前应用对应的图层。看到“轨迹回放”后再启动采样。每次更换输出文件名。

```sh
adb -s "${ANDROID_SERIAL:?ANDROID_SERIAL}" shell dumpsys SurfaceFlinger --list
node tools/rg.mjs 60 "#0" > jog-1.json
```

1. **静置与冷启动。** 用正式空间包，固定眼镜正对标记点，记录启动至首帧、首次跟踪和首次流畅循环的时间。另测 30 秒静置，记录跟踪中断次数。若要测像素漂移，暂停动作，用固定相机透过镜片记录标记点与人物中心在首末各一秒的平均相对位置。暂停画面可能没有新帧。
2. **轨迹回放。** 独立测试包预热 12 秒。每 6 秒完成两次转动，偏航幅度 7° / 10.4°，俯仰 1.1° / 2.4°，侧倾 3.5° / 6°。每次运动 2.5 秒，回正停留 0.5 秒。分别选择小步快跑、无跳开合，换动作后至少等 12 秒，各测 60 秒，重复三轮。
3. **展示对照。** 首屏为四环，滑动切全身、肩侧、头部。轻点切提交方式，核对右上角实际模式。固定场景，用直接、双缓冲、双缓冲、直接的顺序各采 30 秒，换模式先等 3 秒。回退时单独记录。结果与上面的短窗口独立保存。
4. **真人佩戴。** 使用正式空间包，正视校准后暂停动作。保持眼点稳定，前 10 秒静止，随后 10 秒缓慢左右转头，再用 10 秒轻微点头并回正。记录回正偏差、抖动、拖影和跟踪中断。恢复动作再做一次。测实际延迟要用同步外部高速摄影。
5. **回归与判定。** 每轮测试暂停、快速切动作、退后台再返回。检查无旧帧闪回、双循环或崩溃。用 `npm test` 验证快照失效与内存回退。建议把跟练三轮均达到平均 58 FPS、最低单秒 50 帧且长间隔比例低于 5% 作为初步目标。真人重复出现明显漂移或抖动时单独判为待修复。记录固件、版本、温度和录屏状态。普通录屏、相机混录和无录屏分别测量。

### 统计口径

使用 SurfaceFlinger 实际呈现时间戳的第二列，去重后用帧数减一除以首尾时间差。采样器检查前台窗口、刷新周期和相邻读取区间的重叠，不发送按键。长间隔比例为超过 25 ms 的间隔数除以总间隔数。呈现次数可能包含重复画面。原始对照的每个模式正序、逆序各测一次，Misa 每段 15 秒取第 2 至 14 秒，飞机每段 12 秒取第 3 至 11 秒。FPS 与提交分位数取两次算术平均，长间隔计数相加，最低值与峰值取最差记录。更多细节见[各窗口及逐秒数据](rg-comparison.json)。
