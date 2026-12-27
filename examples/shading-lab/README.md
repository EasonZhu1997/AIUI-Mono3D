# 光照与遮挡对照

从仓库根目录运行 `node examples/shading-lab/build.mjs`，双击 `.gym-local/shading/index.html`。单文件内含本库的马匹场景、MIT 许可与原版 `assets/mono3d.wasm`，无需服务器。马匹底模为 Mint 的 Black Stallion Horse（CC0），沿用根目录 README 的素材范围。

A 始终执行 `preparePasture().frame`。B 用同一姿态、相机、焦距和采样率，能调光向、开关两盏灯、描边、线段和圆管。拖动时间会暂停。播放时逐帧实画，暂停后点「重绘同帧」可看缓存命中和记账字节数。指向 B 图可读到输出像素的绿色值和指针所在样本的视轴深度。2× 时一个输出像素含四个样本。

拖动深度滑杆，线段端点固定在两条相机射线上。线段遮挡率只比较马匹和线段。分母为单独绘制线段覆盖的样本数，分子为其中马匹先写入相等或更近深度的样本数。圆管另行参与 B 图的真实遮挡。画面差异按最终 RGBA 像素计。关闭五个选项可检查两幅图像是否一致。

## 在同一深度面绘制

完整可执行接线见 [depth-scene.js](depth-scene.js)。下面从仓库根目录导入。应用已持有 `renderer`、可写的 `mesh`、用于重新生成未投影 XYZG 的 `pose`、模型及世界到眼空间矩阵、焦距 `focal`，还在共享内存里留出一段 4 字节对齐的 `reserved`，至少有 `tubeBytes` 字节。

```js
import {createDepthPass,tubeBytes} from './lib/depth-pass.js'
import {createTubes} from './lib/tubes.js'
import {RasterCache} from './lib/raster-cache.js'

const pass=createDepthPass(renderer,{capacity:mesh.count})
const pipes=createTubes(8,focal,{depth:pass,vertices:reserved})
const cache=new RasterCache({limit:4*1024*1024})
const state={camera:eye,geometry:1,material:1,lighting:1,depthState:1,generation:1}
const lighting={ambient:.47,space:'model',lights:[[.85,.33,-.38,1.02],[-.82,-.1,-.58,.84]]}

function render(frame,scale){
  state.camera=eye
  return pass.renderPose(cache,frame,state,p=>{
    mesh.vertices=pose(frame)
    p.draw(mesh,modelToEye,focal)
    p.segment({vertices:reserved,from:[-1,1,-2],to:[1,1,-4],width:.02},eye)
    pipes.begin()
    pipes.path([-.6,0,-2,.1,0,-3,.7,.2,-3],eye,.05,170)
    pipes.draw()
  },{scale,focal,lighting,outline:{green:245,jump:.025}})
}

function dispose(){
  cache.dispose()
  pass.dispose()
}
```

- `render` 返回原 `renderPose` 的命中信息。提交画布时读取 `renderer.pixels`，从同一内存的 `renderer.scratch` 起有 `480 × 352 × scale²` 个 Float32 逆深度。输出固定 480 × 352，只接受 1× 或 2×。应用负责提交、原动作用时和采样。同步回调内按原顺序画完全部对象，由渲染器独占清屏与降采样。描边只执行一次。
- `pass.capacity` 是单次 `draw` 可照明的顶点上限。未使用照明可省略容量。未合批网格或共享模型矩阵的静态批次都可通过 `p.draw` 提交。焦距相同，各自保留模型到眼空间变换。已有不需要重照明的批次可在回调内直接调用原 `batch.draw(matrix,focal)`。只产出像素的独立角色层仍走 Stage 合成，无法从颜色恢复深度。
- 原 `createTubes(capacity,lens)` 保留 Canvas 中点排序。第三参传入深度模式才改用网格路径。`path` 接受世界坐标三元组、矩阵、以米计的眼空间直径、整数亮度 0–255 和可选闭合标记。以段数计容量，每段队列占 32 字节。换姿或转向后重新提交路径。`pipes.begin()` 只清空队列，`pipes.draw()` 不接管画布。也可直接调用 `p.tube({vertices,from,to,width,green},matrix)`。
- 每段圆管使用 12 边截面和 30° 分段半球端帽，侧面与端帽共 144 个三角形。先裁剪穿过 0.14 米近面的管面，再交原三角光栅器。共享 7,520 字节工作区逐段复用。零长段缩为球体。圆管和线段采用指定亮度，网格按当前姿态受光。亮度 0 仍写深度，同深度保留先写者。轮廓以实际覆盖为准，2× 整帧可按每行两端连续四个全零样本跳过空白，仍逐一检查横纵各两个相邻样本的透明度与深度。
- `frame.serial` 为非负整数段号，`frame.poseKey` 是完整姿态字节视图。相机、材质、几何、光照、深度版本和资源代次沿用原 `RasterCache` 约定。回调内模型矩阵、场景线、路径、宽度、亮度、顺序等变化必须反映在姿态键、相机或相应版本中。命中时不会调用绘制函数。额外的光向、光强、光源顺序、照明空间、焦距、倍率、描边阈值与裁剪框由 `pass` 按值比较。改变原数组也会失效。为每个独立场景分配专用缓存。一次性变化的画面可传 `null` 跳过保存。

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

1. 原 `renderer.draw(mesh,matrix,focal)` 可加第四参 `{shader:light,...lighting}`，代替手写 `light.apply`，二者只用一次。默认模型空间。选 `space:'eye'` 时由矩阵线性部分的余子式矩阵变换法线，支持旋转、非等比缩放和镜面绕序。使用已有 CPU 着色器与原 Wasm，无需替换内核。
2. 原 `renderer.renderPose` 默认 1× 保存整幅 RGBA 和逆深度，2× 清空实画。固定姿态可显式传 `{scale:2,cacheSamples:true}`，或继续使用原 `renderSamplePose2x`。2× 将完整样本区分成两个等长字块，保存逆深度与亮度全部位，命中后仍由原 Wasm 降采样。1× 和 2× 各项记账分别为 1,351,680 和 3,379,200 字节，另加姿态键字节数和 256 字节。2× 不支持预热或裁剪缓存。预算不足或压力阻断时实画，混合帧清空。直接调用 `renderer.renderPose` 时所有外部输入都由调用者更新版本。
3. `pass.renderPose` 传入缓存时默认启用两档复用，可用 `cacheSamples:false` 恢复旧的 2× 策略。回退全部效果时销毁缓存和 pass，改回 `room.frame` 与原 Canvas 入口。引擎或录屏模板切换版本后由集成构建同步录屏产物。

## 复核

```sh
node --test --test-concurrency=1 tools/shading/*.test.mjs
node tools/demo.mjs --check --manifest
npm test
node --expose-gc tools/shading/bench.mjs
node tools/shading/cache-bench.mjs
```

对照同一份可信基线的独立源码导出，记录每一正式帧。各命令独立执行，基线目录须同时包含原模型、原光照示例与内核。

```sh
for mode in defaults motion features cache reuse oracle
do
  node --expose-gc tools/shading/depth-bench.mjs "$BASE" "$mode" > "$mode.json"
done
node --expose-gc tools/shading/depth-gc.mjs
```

`defaults` 与 `motion` 分别核对原默认、原双光加线段和描边。后者另测加圆管后的完整路径。`features` 单项测量，`cache` 对比旧新静态命中，`reuse` 比较全开固定姿态的实画、冷存、命中。`oracle` 一轮遍历四视角各 84 个不重复时刻和两个倍率，分开算光照、水平圆管、线带、轮廓和降采样，复用原姿态、投影和网格光栅。核对每个输出颜色、逆深度位、样本亮度和可见数。性能组按每轮 72 帧最近秩后取三轮中位，未剔除慢帧。

`bench.mjs` 可追加可信基线导出目录，默认用当前库存实现。基线导出需包含 `package.json`、`examples/horse.js`、`lib/matrix.js`、`lib/mono3d.js`、`assets/mono3d.wasm`。沿用根基准四视图、12 帧预热、72 帧计时、1×/2× 交替，轮换基线、默认与全部效果的六种次序。记录各轮数据及三轮中位数，计时外校验默认颜色与深度。静态 2× 命中另测，不合入运动耗时。以上都是本地 CPU 结果，未覆盖设备出光、功耗、宿主传输或原生 MoonBit 扩展。
