# Misa 360 · AIUI Mono3D v0.15.2

[渲染选项、对照与回退 / Rendering profiles](../RENDERING.md)

[当前四语演示](../../../index.html) · 历史版 v0.15.1 资源 [下载模型包](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.1/Misa-360-v0.15.1.zip) · [GLB](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.1/Misa.glb) · [离线旋转预览](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.1/Misa-360.html) · [中文眼镜示例](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.1/Misa-360-zh.aix)

![Misa 的正面、侧面、背面、俯视、仰视和动作](Misa.png)

**1,000 个三角面，931 个顶点，27 个关节，8 组循环动作。** 头发、后背、镜框、镜腿、手脚和鞋底都可以从背后或斜下方看。两只手各有五根可动手指，拇指有独立关节。角色没有披风。眼睛、鼻子、表情、短须和胸前的 R 使用表面细节，适合实时显示。模型由多个可动部件组成，不适合直接用于实体打印。

## 先看效果

打开下载好的 `Misa-360.html`，拖动角色改变方向，点动作名切换动作。空格暂停，左右键逐帧看动作。页面自带 WebAssembly 和动作数据，可以断网使用。四语 AIX 每 6 秒切换示范动作，滑动按 45° 换角度，轻点切换自动旋转。

**English** · Open `Misa-360.html` offline. Drag to orbit, pick a clip, press Space to pause and use the arrow keys to step. `Misa.glb` contains one skinned mesh with vertex colors and all eight loops. The Wasm demo uses its own monochrome lighting.

**日本語** · `Misa-360.html` を開き、ドラッグで視点を移動します。スペースで一時停止し、左右キーでコマ送りできます。GLB には 8 種類の動作が入っています。

**Français** · Ouvrez `Misa-360.html` hors ligne. Faites glisser le personnage pour changer de vue. La barre d’espace met en pause et les flèches permettent d’avancer ou de reculer d’une image. Le GLB contient les huit animations.

| 序号 | GLB 动作 | 示范 | 时长 |
| --- | --- | --- | --- |
| 0 | Hello | 挥手 | 2.5 秒 |
| 1 | March | 踏步 | 2.5 秒 |
| 2 | Target | 向前点地 | 2.5 秒 |
| 3 | Knee | 交替提膝 | 2.5 秒 |
| 4 | Curl | 后勾腿 | 2.5 秒 |
| 5 | Open | 开合步 | 2.5 秒 |
| 6 | Jog | 慢跑 | 2.5 秒 |
| 7 | Easy | 放松踏步 | 5 秒 |

## 接入

在支持 glTF 2.0 的工具中直接打开 `Misa.glb`。网格、绿色顶点色、法线、骨架和动画都在一个文件内。启用灯光和顶点色。不同查看器的灯光与色调映射会影响亮度。要复现上图的单绿光照，请用 `misa.js` 和 `misa360.wasm`。

以下代码在浏览器的 ES 模块中运行，两个文件放在同目录，通过本机 HTTP 服务打开。已有画布时传入自己的二维上下文。AIUI 工程中用打包的 Wasm 资源读取字节，完整用法见仓库的 `index.ink.in`。

```js
import { Misa360 } from './misa.js'

const bytes = await (await fetch('./misa360.wasm')).arrayBuffer()
const { instance } = await WebAssembly.instantiate(bytes, {})
const actor = new Misa360(instance.exports)
const canvas = document.createElement('canvas')
canvas.width = 480
canvas.height = 352
document.body.append(canvas)
const ctx = canvas.getContext('2d')
function draw(ms) {
  const seconds = ms / 1000
  actor.paint(ctx, 6, seconds, seconds * 0.4, 0, 1)
  requestAnimationFrame(draw)
}
requestAnimationFrame(draw)
```

`paint(ctx, index, seconds, yaw, pitch, zoom, x, y)` 的两个角度都用弧度，缩放默认 1。每个角色使用一个 Wasm 实例。`frame(index, seconds, yaw, pitch, zoom)` 返回可复用的 RGBA 视图，保留历史帧时请自行复制。`putImageData` 会覆盖指定矩形，叠加到场景时可先画到独立画布。宿主需要显式提交时，每帧完成后统一调用一次 `flush()`。

## 从仓库生成

在 v0.15.2 源码根目录使用 Node.js 22 或 24，指定尚不存在的输出路径。语言参数可选 `zh`、`en`、`ja`、`fr`。npm 0.14.0 的旧版热身命令仍用原来的模型。

```sh
npm run preview:misa-360 -- ../Misa-360.html
npm run demo:misa-360 -- ../misa-zh zh
aix check ../misa-zh
aix pack ../misa-zh -o ../Misa-360-zh.aix
aix preview ../Misa-360-zh.aix
```

## 复验

`geometry.mjs` 定义几何和顶点色。`pose.mjs` 复用本仓库 `misa-4062/poses.bin` 的动作并统一关节变换。`kernel.ts` 复用 `misa-live` 的光照与深度缓冲。两个导出格式使用同一套关节采样。需要校验可复现构建时运行下列命令，去掉 `--check` 可重新生成 GLB 和 Wasm。

```sh
npm ci --ignore-scripts --prefix tools/glb
npm ci --ignore-scripts --prefix examples/characters/misa-live
node examples/characters/misa-360/build.mjs --check
npm run test:glb
npm run test:misa-360
```

在 480 × 352、缩放 1 下，检查 1,350 个动作采样帧的 16 个视角，共 21,600 幅。检查项包括触边裁切、14 段关节连线的连续性和实体部件的边配对。GLB 对照测试通过 Three.js 逐帧比较蒙皮后的顶点位置。每秒 60 个动作采样点只描述动画时间轴，眼镜实际显示帧率需在设备上测量。

MIT · AIUI Mono3D contributors
