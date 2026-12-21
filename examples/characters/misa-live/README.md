# Misa Live Mesh · 实时三维热身

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [Français](README.fr.md)

## 用 npm 安装，运行 Misa 热身

在你的项目目录中使用 Node.js 22 或 24。运行以下命令安装 [aiui-mono3d](https://www.npmjs.com/package/aiui-mono3d)，并在新目录里生成中文 AIUI 工程。

```sh
npm install aiui-mono3d
npx aiui-mono3d ./misa-live zh
```

npm `0.14.0` 支持 `zh`、`en`、`ja`。省略语言参数会在目标目录下分别生成这三个工程。要生成法语版，请在本仓库根目录运行 `npm run demo:live-mesh -- ../misa-fr fr`。每次使用尚不存在的输出目录。

在仓库根目录运行 `npm run demo:live-mesh -- ../misa-live`，即可在新目录生成 `zh`、`en`、`ja`、`fr` 四个独立 AIUI 工程。只需要中文时运行 `npm run demo:live-mesh -- ../misa-zh zh`。使用 Node.js 22 或 24，无需安装开发依赖。

每组 30 秒，依次演示肩部绕环、轻转躯干和扶稳提踵。示例提供文字提示，完成后轻点可再练一轮。没有可用的传感器读数时采用固定视角。视线超出正面展示区域时，Misa 回到画面中央。此网格适合正面跟练，不适合绕到角色背后观察。

## 接入

使用 `aiui-mono3d/misa-live.wasm` 或本目录的 `misa.wasm`。将已挂载的 480 × 352 Canvas 上下文、WASM 字节和可选视角函数传给下面的示例。视角是以眼睛为中心、按行存放的 3 × 4 旋转矩阵。`paint` 接收动作编号 0 到 2、该动作已过的秒数和视角。

```js
import { Misa } from 'aiui-mono3d/misa-live'
import { createShowcase } from 'aiui-mono3d/showcase'

export async function warmup(screen, bytes, view) {
  const {instance} = await WebAssembly.instantiate(bytes, {})
  const actor = new Misa(instance.exports, screen)
  const loop = createShowcase(screen, (ctx, seconds) => {
    if (seconds >= 90) return loop.dispose()
    actor.paint(ctx, Math.floor(seconds / 30), seconds % 30, view?.())
  })
  loop.show()
  return loop
}
```

页面隐藏时调用 `loop.hide()`，返回时调用 `loop.show()`，内存紧张时调用 `loop.pressure()`，卸载时调用 `loop.dispose()`。完整的传感器和内存管理见 [Ink 示例](index.ink.in)。

## 网格对照

在本目录运行以下命令。`check` 校验三份 WASM 与实测文件一致。最后一条命令生成独立对照工程，放在一个新目录。

```sh
npm ci --ignore-scripts
npm run check
node build.mjs --compare ../mesh-ab
```

使用 AIUI 工具部署生成的工程。比较顺序及 7 秒取样窗口见 [RG 真机报告](../../../reports/rg-live-mesh.md)。用 `adb logcat -s Ink:I` 查看 `MISA_MESH` 的 START、BLOCK 和 COST 标记。COST 依次记录分段索引、计时绘制次数、变形投影总毫秒、光栅化总毫秒、画面复制总毫秒、相邻重复采样数、整段绘制数和提交数。用 `adb shell "dumpsys SurfaceFlinger --latency '#0'"` 持续取样并按标记对齐。确认只有一个同名图层，出现 FAIL 时舍弃本轮。

## 模型与许可

[构建脚本](model.mjs)在 [4,062 面原模](../misa-4062/)上为眼镜、手和衣服标志保留更多细节。角色有 1,765 个三角形，扶栏另有 48 个。始终同步运动的顶点变换到同一个关节的静止坐标系。每帧重新计算表情、关节、投影、光照和深度。内核占用 26 个固定的 WASM 内存页。双缓冲只保留相邻帧，不跨动作循环复用画面。修改模型后用 `npm run build` 重建，基准用的动作数据不进入热身包。

角色和代码采用 [MIT 许可](../../../LICENSE)。分发含 Canvas Boost 的示例时请保留[原许可](../../../vendor/canvas-boost/LICENSE)。
