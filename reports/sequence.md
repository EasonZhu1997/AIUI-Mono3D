<!-- mono3d-report {"date":"未记录","version":"Ink 0.22.0-rc.20261217151341，引擎版本未记录","revision":"未记录","device":"Rokid RG","host":"Ink 0.22.0-rc.20261217151341","clock":"提交返回时间","conditions":"静置，固定镜头，40 Hz 上限，未录屏","summary":"全身马匹实时 3.91、回放 38.50 次提交/秒","reproduced":"未复测","files":[]} -->

# 固定镜头的序列帧回放

**简体中文** · [Français](sequence.fr.md)

参阅[从 GLB 生成动作、混合渲染与动态关键帧](hybrid.md)。下文基准保留固定间隔与原始测试条件。

同一副 RG 上播放同一组 40 个姿势，实时渲染每秒提交 **3.91 帧**，回放预先计算的画面每秒提交 **38.50 帧**。这组数据对应固定机位、53,080 个三角形的全身马匹示例。回放以存储空间换取较低的逐帧运算量。实时网格的绘制速度仍取决于面数和画面覆盖率。

适合短循环、固定机位的教学动作和重复出场的角色。改变视角、模型、光照或遮挡关系后，需要另一段素材或切回实时绘制。每个角度单独占用空间。

## 接入

在构建机上把现有的 RGBA 绘制函数交给 [bakeSequence](../lib/sequence.js)。这里用仓库里的立方体示范。整个过程无需浏览器。

```js
import {readFileSync, writeFileSync} from 'node:fs'
import {makeCube} from './examples/cube.js'
import {bakeSequence} from './lib/sequence.js'

const draw = await makeCube(readFileSync('assets/mono3d.wasm'))
const clip = bakeSequence({
  count: 40, fps: 40, keyInterval: 20, maxBytes: 2_000_000,
  draw(index, seconds) { return draw(seconds) }
})
writeFileSync('turn.m3s', clip)
```

播放器接受本地生成的 `Uint8Array`。在宿主原有的绘制循环中调用 `paint`，叠完其他图层后由宿主提交画布。

```js
import {SequencePlayer} from './lib/sequence.js'

function bind(ctx, bytes) {
  const player = new SequencePlayer(bytes)
  const image = ctx.createImageData(player.width, player.height)
  const dst = new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength)
  return function paint(elapsedMs) {
    const frame = Math.floor(elapsedMs * player.fps / 1000) % player.count
    dst.set(player.seek(frame))
    ctx.putImageData(image, 0, 0)
  }
}
```

- 源图默认 480 × 352，也支持更小的矩形。回调同步返回四字节对齐的 RGBA8 视图，可以复用同一块内存。素材帧率默认 40，可指定 1 至 240 的整数。素材帧率和应用的提交频率分别设置。
- 每个变化的像素用 16 位记录跳过距离和颜色索引。长距离另加跳转指令。调色板保存完整的 RGBA 值，超过 256 色或超出输出预算时会报错。默认预算为 16 MiB，仅限制生成数据的字节数。高噪点或大面积变化的画面可能更适合实时绘制。
- 关键帧默认相隔一秒。倒退或跨段跳转从最近的关键帧重建。缩短间隔可以减少跳转的工作量，但会增加数据大小。从末帧直接回到首帧有单独的差量记录。原始动作首尾差异很大时，循环处仍可能耗时较长。
- 输入字节和返回的像素视图要保持只读。播放器默认持有一张 RGBA 画面，全屏占 660 KiB。可将四字节对齐的专用输出视图作为构造函数第二个参数传入。输出不得与素材重叠。当前格式使用小端字序。

## 复现

在仓库根目录用 Node.js 22 或 24 运行以下命令。第二条命令要求输出目录尚不存在，安装和启动眼镜测试由使用者自行选择。

```sh
npm run bench:sequence
node tools/sequence-bench.mjs --app ../sequence-example
aix check ../sequence-example
aix pack ../sequence-example -o ../sequence-example.aix
```

[构建脚本](../tools/sequence-bench.mjs) 从演示页取出马匹场景，加载当前的 `assets/mono3d.wasm`。它逐帧比较三组镜头的 RGBA，检查相邻姿势和循环接缝。每组 40 帧，1× 采样，时刻为 0、25、50 毫秒直至 975 毫秒。全身、肩侧、头部的回放数据分别占 256,944、560,488、825,586 字节。桌面耗时含一次 RGBA 复制，不含画布和显示。每条路径预热两轮，交替顺序测八轮。

[眼镜测试页](../examples/sequence.ink.in) 只使用全身镜头。Ink 通过 Wasm 资源读取二进制，示例将回放数据放进名为 `M3S` 的自定义段。该文件仅作为数据读取。安装运行后查看 `M3SEQ` 日志。每段先预热四帧，按顺序提交每一个姿势，实时绘制一轮，回放六轮。较慢的路径会花更多时间完成同一轮动作。业务播放按经过时间取帧，示例基准专门测量逐帧处理能力。

## RG 实测

同一副 RG，Ink 0.22.0-rc.20261217151341，USB 连接，静置，480 × 352，固定 40 Hz 上限。两条路径都复制到 ImageData，再调用 putImageData 和 flush。以下四段顺序执行，期间未录屏。计时从绘制回调开始至提交返回，间隔按相邻提交结束时刻计算。

| 顺序 | 路径 | 帧数 | 首末提交间隔（ms） | 提交帧/秒 | 平均耗时（ms） | 间隔 P95（ms） | 最长间隔（ms） |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 实时 | 40 | 9897.90 | 3.94 | 234.94 | 273.50 | 274.43 |
| 2 | 回放 | 240 | 6165.80 | 38.76 | 6.37 | 36.49 | 69.50 |
| 3 | 回放 | 240 | 6249.81 | 38.24 | 6.24 | 37.34 | 68.67 |
| 4 | 实时 | 40 | 10052.29 | 3.88 | 235.43 | 275.05 | 275.49 |

每段按帧数减一除以首末提交间隔计算。合并同一路径时分别相加分子和分母。单帧平均耗时由 235.19 ms 降至 6.31 ms。回放最长间隔仍有 69.50 ms，未达到持续锁定 40 FPS。

另开一轮普通 ADB 录屏，480 × 640，8 Mbps，24 秒。取视频第 1 至 9 秒和第 11 至 19 秒，结束时间不含在内。比较相邻画面中马匹区域的绿色通道，横坐标取 [76, 407)，纵坐标取 [209, 509)。单像素差值超过 12 才计入。下表给出各门槛下每秒达到条件的次数，分母为首末画面的时间戳差。

| 路径 | 视频帧数 | 时间戳跨度（秒） | ≥ 8 像素 | ≥ 20 像素 | ≥ 40 像素 | ≥ 80 像素 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 实时 | 100 | 7.949 | 3.90 | 3.65 | 2.01 | 0.50 |
| 回放 | 290 | 7.967 | 35.90 | 33.26 | 19.96 | 5.52 |

呼吸动作幅度很小，压缩噪声与阈值都会影响结果。录屏只能辅助判断画面是否变化，无法测出镜片最终的刷新率。本轮没有测试 AR 混录、持续热负载、续航或自由视角。
