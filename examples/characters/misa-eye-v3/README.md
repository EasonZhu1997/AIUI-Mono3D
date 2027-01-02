# Misa eye-v3 · Mono3D v0.15.2 可选示例

[渲染选项、对照与回退 / Rendering profiles](../RENDERING.md)

[R2 双光、细描边和脚底微光 · Optional lighting](../RENDERING.md#misa-light) 可用 `r2 --light=enhanced` 开启。需要本地编译器，默认构建保持原画。

[定稿网格](remake1000.json) · [可动 GLB](Misa-eye-v3.glb) · [渲染模块](misa-eye-v3.wasm) · [SHA-256](SHA256SUMS) · [MIT 许可](../../../LICENSE)

**1,000 个三角面，869 个分组顶点，86 个材质与关节分组。** 正面看，角色自己的右手在画面左侧。右食指有一枚深色细戒，双腕无表。双眼各有 23 面，眼白、瞳孔、高光和上缘分别占 6、10、4 和 3 面。

本例延续 [v0.15.1](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/v0.15.1) 的可选补充。原版 Misa 360 有 931 个顶点，左前臂有深色带。原命令和资源路径继续生成该版本。两款使用相同的八段公开动作。eye-v3 按眼窝、掌宽和指长调整了关节位置与屈指幅度。

## 离线查看

从[主例](../../../index.html)切换至 Misa eye-v3，或解压历史版 [模型包 v0.15.1](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.1/Misa-360-v0.15.1.zip)，双击根目录的 `Misa-eye-v3.html`。网页内嵌 Wasm、模型、动作和许可，可断网使用。点选动作，拖动画面旋转，按空格暂停，用左右方向键逐帧检查。建议先在「挥手」第 41 帧查看正面和左右 45°。转到侧面时，镜框可能遮住远侧眼睛。小画幅下，高光或戒圈也会受到采样影响。

从源码生成时使用 Node.js 22 或 24。在仓库根目录或模型包的 `source/` 下运行。请指定尚不存在的输出位置。

```sh
npm run preview:misa-eye-v3 -- ../my-eye-v3.html
npm run demo:misa-eye-v3 -- ../eye-v3-zh zh
```

第二条命令生成独立 AIUI 工程。可选语言为 `zh`、`en`、`ja`、`fr`。用 AIX CLI 打包、预览。

```sh
aix pack ../eye-v3-zh -o ../eye-v3-zh.aix
aix preview ../eye-v3-zh.aix
```

运行 `npm run demo:misa-eye-v3 -- ../eye-r2 zh r2` 可生成直接呈现页。默认读取预生成的 `r2-turn.wasm`，始终绘制全行，画面、调度和帧率上限不变。加 `--stock-kernel` 可恢复 `r2.wasm`，不能与 `--smooth-turn` 或 `--turn-kernel` 同用。

可选的[流畅转向](TURN.md)默认关闭。安装 `examples/characters/misa-live` 的构建依赖后，运行 `npm run demo:misa-eye-v3 -- ../eye-smooth zh r2 --smooth-turn`。全行和半行都不额外限帧，CPU 占用可能上升。加 `--turn-hz=30` 可恢复原来的转向上限。持续慢帧时会隔行绘制，细线可能断续或变粗。半行绘制耗时持续低于恢复门槛（默认 15.6 ms）后可在转向中恢复全行，停转或暂停立即恢复。加 `--no-half-rows` 可保持全行。

## 接入已有工程

- **glTF 2.0**　导入 `Misa-eye-v3.glb`，启用顶点色、灯光和双面材质。文件包含蒙皮、骨架和 Hello、March、Target、Knee、Curl、Open、Jog、Easy 八段循环动画。每个顶点只绑定一个关节。
- **Canvas**　复用 [Misa360](../misa-360/misa.js)，加载本目录的 `misa-eye-v3.wasm`。AIUI 示例把所选模块封装到新工程的 `assets/misa360.wasm`，页面按资源模块导入。每个角色独占一个实例。以下函数接收 Wasm 字节和现有 480 × 352 画布的二维上下文，返回可接入绘制循环的函数。角度使用弧度，时间使用秒。需要提交画布的宿主在完成所有绘制后统一调用 `ctx.flush()`。

```js
import { Misa360 } from '../misa-360/misa.js'

export async function createActor(bytes, ctx) {
  const { instance } = await WebAssembly.instantiate(bytes, {})
  const actor = new Misa360(instance.exports)
  return (seconds, yaw = 0) => actor.paint(ctx, 0, seconds, yaw, 0, 1)
}
```

## 原件、绑定和构建

`remake1000.json` 是构建输入。每组为 `[槽号, 亮度, 交错顶点, 组内三角索引]`。顶点顺序为 `x,nx,y,ny,z,nz`，位置除以 16,000，法线除以 16,384。+X 向画面右，+Y 向上，+Z 朝向正面相机。原件 SHA-256 为 `4514873f31a98d7587ab199b49eb28778fa77c5644b958c86f3ceabca68c8ae1`。

[转换代码](model.mjs) 将 28 个源槽中的 27 个活动槽映射到 Misa 360 的紧凑骨架。Wasm 和 GLB 共用索引、亮度和动作采样。槽号与数组索引都从零开始。

| 源槽 | 部位 | Wasm 与 GLB 关节 |
| --- | --- | --- |
| 0、1、2 | 右眼、左眼、头 | 原号 |
| 3–6、7–9 | 右手食指至小指、掌、前臂、上臂 | 原号 |
| 10–13、14–16 | 左手同序 | 原号 |
| 17 | 空置 | 跳过 |
| 18、19–21、22–24、25 | 躯干、右鞋至大腿、左鞋至大腿、髋 | 原号 |
| 26、27 | 右、左拇指 | 17、26 |

网格基于本仓库的 [Misa 4,062](https://github.com/EasonZhu1997/AIUI-Mono3D/tree/v0.15.1/examples/characters/misa-4062) 重制。八段动作来自该目录的 [poses.bin](../misa-4062/poses.bin)，由 [pose.mjs](../misa-360/pose.mjs) 读取。颈部和腿部有开放边界，GLB 材质和示例内核均采用双面绘制，保持原有三角面数。模型适合实时显示，不适合直接实体打印。

从定稿网格重建 GLB 与 Wasm，依赖使用仓库已有的锁文件。首次安装依赖需要联网或本地 npm 缓存。去掉 `-- --check` 可写入生成物。`--check` 只做字节比对。

```sh
npm ci --ignore-scripts --prefix tools/glb
npm ci --ignore-scripts --prefix examples/characters/misa-live
npm run build:misa-eye-v3 -- --check
npm run test:misa-eye-v3
```

测试覆盖有效面数、重复面、眼部和戒圈像素、1,350 个姿态的戒圈间隙，以及 16 个视角共 21,600 幅 480 × 352 画面的边界和骨架连线。完整仓库另可运行 `npm run test:glb`，用 Three.js 逐帧对照 Wasm 顶点。每秒 60 个动画采样点仅描述动作时间轴。本次发布尚未在眼镜上测量帧率。

**English** · Optional v0.15.2 example. Open `Misa-eye-v3.html` offline, drag to orbit, press Space to pause and use the arrow keys to step. The 869-vertex mesh uses 27 of its 28 source slots. The ring is on the right index finger. Both wrists are bare. Rebuild from the included JSON with the commands above.

**日本語** · v0.15.2 の追加サンプルです。`Misa-eye-v3.html` を開き、ドラッグで回転、スペースキーで一時停止、左右キーでコマ送りします。

**Français** · Complément facultatif pour la v0.15.2. Ouvrez `Misa-eye-v3.html` hors ligne. Faites glisser pour tourner, appuyez sur Espace pour suspendre la lecture et utilisez les flèches pour avancer image par image.

© 2026 AIUI Mono3D contributors · MIT
