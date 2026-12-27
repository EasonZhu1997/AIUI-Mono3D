# 光照与遮挡对照

从仓库根目录运行 `node examples/shading-lab/build.mjs`，双击 `.gym-local/shading/index.html`。单文件内含本库的马匹场景、MIT 许可与原版 `assets/mono3d.wasm`，无需服务器。马匹底模为 Mint 的 Black Stallion Horse（CC0），沿用根目录 README 的素材范围。

A 始终执行 `preparePasture().frame`。B 用同一姿态、相机、焦距和采样率，可分别开关主光、补光、描边和线段。拖动时间会暂停。拖动深度滑杆时，线段端点固定在两条相机射线，改变的只有视轴深度。遮挡率的分母是单独绘制线段覆盖的样本数，分子是其中被马匹先写入相等或更近深度的样本数。画面差异按最终 RGBA 像素计。两个读数与第二块画布只用于页面诊断。

## 选择功能

参考 [scene.js](scene.js)。下例假定原有 `renderer`、`mesh`、矩阵与焦距有效，`pose()` 每帧重新提供可丢弃的顶点，`reserved` 是宿主划出的 76 字节空闲区。单独使用时可跳过任何一步，保留 `begin → draw → finish` 顺序。

```js
import {createLighting} from 'aiui-mono3d/lighting'
import {drawDepthSegment} from 'aiui-mono3d/lighting-lines'
import {depthOutline} from 'aiui-mono3d/outline'

const light=createLighting(mesh.count)
function frame(scale){
  renderer.begin(scale)
  mesh.vertices=pose()
  const b=renderer.memory.buffer
  light.apply(new Float32Array(b,mesh.vertices,4*mesh.count),
    new Uint16Array(b,mesh.indices,mesh.length),
    {ambient:.47,lights:[[.85,.33,-.38,1.02],[-.82,-.1,-.58,.84]]})
  renderer.draw(mesh,matrix,focal)
  drawDepthSegment(renderer,{vertices:reserved,from:[-1,1,.4],to:[1,1,-.4],
    width:.03,green:220},matrix,focal)
  depthOutline(renderer,{green:245,jump:.025,clip:[0,0,480,352],rasterOnly:true})
  return renderer.finish()
}
```

- 光照沿用 `tools/glb/scene.mjs` 的面积法线思路。按当前顶点、索引绕序累加叉积，归一化后计算 `原强度 × (环境增益 + Σ 光强 × max(0, N·L))`。光源为模型空间指向光源的 `[x,y,z,强度]`。零法线仅受环境光，双面片沿索引绕序受光。原强度可能已经烘焙，无法恢复作者法线和反照率。低于 1 的原值保留，其余限制在 1–255。每个实例复用 `24 × 顶点容量` 字节，输入必须是互不重叠的 XYZG Float32 与三角形 Uint16 视图。
- 每段用相机平面内的垂直偏移做两片平头三角形。宽度为眼空间米。正对视轴时取近端方形。先在 0.14 m 处裁剪中心线，再交原内核裁视口，极端投影越界会报错。线段和网格共享严格大于的 Float32 逆深度测试，同深度先写者保留。亮度 0 保留透明颜色并写深度，符合库存遮挡语义。原网格自身跨近面的三角形依然按内核规则丢弃。这里没有圆柱体体积、圆端帽或 Canvas 的整段排序。
- `vertices` 为 4 字节对齐的共享内存偏移，不能与任何仍需读取的内容、深度或输出重叠。示例在线段前已画完马匹，借用即将废弃的投影顶点。每次内存增长后均要重取顶点和索引视图。
- 描边读取原深度与亮度平面，沿四个方向查一输出像素内的所有样本。只改近侧非透明颜色。邻点透明，或其距离大于当前距离的 `1+jump` 倍时着色。可选裁剪框只限制写入，视口外不补虚假背景。1× 取 `moon/scene.mbt` 的原调色表，2× 写亮度后交原 `finish` 降采样。更换 Wasm 内存布局时须重新核对。
- 只有从 `begin` 开始完全由原 `Mono3D.draw` 写入颜色与深度时，才可传 `rasterOnly:true`。1× 每次重读原帧头，确认未写过透明色后，按行从两端跳过 RGBA 全零的四像素组。行内仍检查所有网格和空隙，复用左右深度，用最小邻居逆深度判定轮廓。裁剪只限制写入。该分支不缓存网格、帧或视图，新增缓冲区为 0 字节。透明写入或 2× 自动保留亮度检查。外部改色、自定义光栅或共享图层时请省略该选项。

## 动作与场景线

[可直接运行的混合动作](../../tools/shading/action.test.mjs) 使用现有 `createTimeline` 取样，过渡时用 `blendRigidPose` 混合模型矩阵。把光照、网格、场景线和末次描边放入同一个 `renderer.renderPose(null,frame,null,draw,{scale})` 同步回调。原方法已负责清屏和降采样，回调内只做绘制。每帧从当前缓冲区重新取视图，并恢复投影前的顶点。

示例逐条读取世界空间 `[ax,ay,az,bx,by,bz,green]`。网格传模型到眼空间矩阵，世界线只传世界到眼空间矩阵，二者使用相同焦距。线宽另给，亮度 0 用于透明遮挡。四顶点网格只有 64 字节，另为所有线共用一块 76 字节的空闲区。示例借用场景线数据格式，要求可获取网格与深度的 `Mono3D` 渲染器。只返回成品像素的角色接口无法由此恢复深度。

## 缓存与接线

1. 把上述三步放在一次完整的 `renderPose` 绘制回调中即可沿用原策略。1× 保存完整 RGBA 与逆深度，2× 原样清空并实画。在光源、描边、线段端点、焦距等变化时更新 `state.lighting`、`state.depthState` 及相机等版本信息。使用相同版本标记却修改其内容会误命中。
2. 固定机位、固定姿态可另选 `lib/lighting-cache.js` 的 `renderSamplePose2x(renderer, cache, frame, state, draw)`。使用现有 `RasterCache`，把 2× 完整工作区分为两个等长字块，仅做逐字节复制，命中后仍调用原降采样。每项记账 `3,379,200 + poseKey.byteLength + 256` 字节。只支持完整同步帧，不接受裁剪缓存或预热。预算不足时实画，混合帧清空。默认示例及运动基准不启用这个入口。
3. 通过 `aiui-mono3d/lighting`、`aiui-mono3d/lighting-lines`、`aiui-mono3d/outline` 和 `aiui-mono3d/lighting-cache` 子路径按需导入。`npm run test:shading` 单独检查这组功能，已纳入 `npm test`。现有公共入口、默认打包清单、MoonBit 与 R2/B/stock 均不需要修改。回退时撤掉相应调用、清空专用缓存，继续用原 `room.frame`。

## 复核

```sh
node --test --test-concurrency=1 tools/shading/*.test.mjs
node tools/demo.mjs --check --manifest
npm test
node --expose-gc tools/shading/bench.mjs
node tools/shading/cache-bench.mjs
```

`bench.mjs` 可追加可信基线导出目录，默认用当前库存实现。基线导出需包含 `package.json`、`examples/horse.js`、`lib/matrix.js`、`lib/mono3d.js`、`assets/mono3d.wasm`。沿用根基准四视图、12 帧预热、72 帧计时、1×/2× 交替，轮换基线、默认与全部效果的六种次序。记录各轮数据及三轮中位数，计时外校验默认颜色与深度。静态 2× 命中另测，不合入运动耗时。以上都是本地 CPU 结果，未覆盖设备出光、功耗、宿主传输或原生 MoonBit 扩展。
