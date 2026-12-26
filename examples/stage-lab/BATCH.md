# 可选静态网格合批

`staticMeshes` 只适用于通用 CPU 内核 `assets/mono3d.wasm` 的静态部件。所有部件有同一个投影矩阵、焦距、单绿调色板、近裁面和深度缓冲。顶点是 XYZ 和亮度的 Float32Array，索引是局部 Uint16Array。offset 是模型空间的固定摆放，按 f32 预置一次。开关两侧使用完全相同的预置位置，并保持部件和三角形次序。

```js
import {loadMono3D, pixelBytes, workBytes, focalFor} from '../../lib/mono3d.js'
import {transform} from '../../lib/matrix.js'
import {staticMeshes} from './static-batch.js'
import {hurdle} from './hurdle.js'

// bytes 是项目随附的 mono3d.wasm。ctx 是应用持有的 480 × 352 画布。
const scratch=65536,out=scratch+workBytes(1)
const pages=Math.ceil((out+pixelBytes)/65536)
const core=await loadMono3D(bytes,new WebAssembly.Memory({initial:pages,maximum:pages}),scratch,out)
const gate=staticMeshes(core,hurdle(),{start:4096,end:8192,batch:true})
const image=ctx.createImageData(480,352)
function draw(matrix=transform(0,0,-3)){
  core.begin()
  gate.draw(matrix,focalFor())
  // 其他共用同一深度面的网格可继续调用 core.draw。
  core.finish()
  image.data.set(core.pixels)
  ctx.putImageData(image,0,0)
}
draw()
```

- 默认 `batch:false` 逐网格绘制。显式开启后按原顺序合并连续部件，遇到 16 位索引容量不足或双面片之后再接闭合前缀，会另起一次 draw。合批、逐个绘制都只调用一次 begin、finish 和画布上传。宿主提交继续由应用管理。
- 调用方独占字节范围 [start,end)，须在 scratch 前，起点 4 字节对齐，且与输出、其他数据及其他活动网格不重叠。每个摆放有独立工作顶点，投影前从静态快照统一恢复。帧间不重新变换模型源数据。释放时丢弃计划再重用范围，Wasm 内存变更后须重建。
- 仅接收 vertices、indices、solid、offset。solid 是需剔除背面的闭合前缀索引数，须由调用方保证几何封闭。拒绝非法索引、非有限坐标、无效亮度、越界分配和额外字段。不同材质、相机、变换、深度状态或动态蒙皮由原渲染器分开处理。不要把独立矩阵等价改写成顶点平移。测试中 z=0.1、平移 0.03 和相机 z=−3 得到的中心逆深度分别为 0.3484320342540741、0.3484320640563965。
- Gym ABI 1 在 `misa-gym/kernel.ts` 调用 `misa-live/live.ts` 的 draw，每次先清空色深。Stage 依赖每层独立结果、Z 顺序和透明合成。同模型异姿可省一个角色实例，依然需要两次绘制。同模型同姿才允许沿用上一层输出。此例没有更改这些规则，也不合并角色、动作、触发器或标记。
- 轻量验证用 `node tools/stage-batch.test.mjs`。训练栏 5 件、40 点、60 三角形，使用 1,000 B 几何工作区、640 B 顶点快照。1× 原始逐 draw、独立计划和合批计划比较 RGBA、深度位、非零像素数，检查不同相机重绘、等深覆盖顺序、错误回退和源数据隔离。5 次 draw 降至 1 次仅证明调用数减少。2× 等值、受控 p50/p95 和内存仍待单独测试。

该示例通过本目录相对路径显式导入，不修改 Stage、通用入口和默认包。关闭 batch 即退回逐网格，同一计划改配置时重新创建。移除本例可整体回退对应提交。
