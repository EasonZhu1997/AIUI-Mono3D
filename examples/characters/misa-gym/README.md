# Misa 运动馆 · Misa Gym · Misa スポーツジム · Salle de sport Misa

[打开离线页](../../../index.html) · [角色加载](../../../lib/character.js) · [摄像机](../../../lib/camera.js) · [动作和自制拳套](source.mjs) · [松风素材范围](../misa-taichi/ASSETS.md)

保留同目录的五个 `gym-*.js` 及 `gym-engine.js.map`，双击根目录的 `index.html`。单独携带时用 `npm run preview:gym -- ../Misa-Gym.html`。选择太极、拳击、慢跑或跳绳，再换装。拖动旋转，空格暂停，左右键转 45°，上下键切换项目。模拟头动用拖动控制偏航、俯仰，滑杆控制侧倾。经典演示保留松风 24 式的逐式跳转、Misa 360 和 eye-v3。旧演示关闭后，运动馆从原进度继续。

- English · Choose a sport, then an outfit. Drag to orbit, press Space to pause. The web head controls simulate rotation. Open Classic demos for the full 24-form viewer, Misa 360 and eye-v3.
- 日本語 · 種目と衣装を選び、ドラッグで視点を回転します。スペースキーで一時停止します。ブラウザーでは頭の動きを手動で再現できます。従来のデモから松風の各型、Misa 360、eye-v3 を開けます。
- Français · Choisissez un sport et une tenue. Faites glisser pour tourner. La barre d’espace suspend la lecture. Le navigateur simule les rotations de tête. Le menu Autres démos donne accès aux 24 formes, à Misa 360 et à eye-v3.

## 生成

[可选双光、细描边和脚底微光 · Optional lighting](../RENDERING.md#misa-light) 支持在下方 `demo:gym`、`preview:gym` 命令末尾加 `--light=enhanced`。需要下方锁定的本地编译器。默认构建和 `dist:local` 保持原画。

在仓库根目录用 Node.js 22 或 24 运行。目录或文件须为新路径。完整打包需要官方 @yodaos-pkg/aix-cli 1.0.0，可用 AIX_CLI 指向其可执行文件。

```sh
npm run demo
npm run preview:gym -- ../Misa-Gym.html zh
npm run demo:gym -- ../Misa-Gym-ja ja
npm run dist:local -- ../gym-020 gym --no-preview
npm run dist:local -- ../gym-020 gym --no-preview --check
npm run test:gym
npm ci --ignore-scripts --prefix examples/characters/misa-live
npm run build:gym -- --check
```

选择 zh、en、ja、fr。单页默认跟随浏览器语言。dist:local 会生成四个工程、AIX、同名解包目录及 AIX.json。直接打开 web 下的 HTML 即可离线使用。命令末尾加 `--check` 可只读复验。若需要 CLI 预览，生成与复验时均去掉 `--no-preview`，生成时会查询 SDK 版本。省略 gym 可同时生成全部八种配置共 32 个工程，并在 motions 写出可选的内容寻址分片。每个工程有独立身份，每次重新打包都会生成新的 VERSION。

眼镜版使用 480 × 352 原生画布，上下移动焦点，确认键依次切换当前项。菜单包括项目、服装、视角、旋转和播放。左右键转向，模拟器可用 P 暂停、R 回正。返回操作留给宿主。默认固定视角不订阅传感器。头动模式只使用 AbsoluteOrientationSensor 的 [x,y,z,w]，静止校准后对教练和场馆应用同一个眼点旋转。缺失、授权失败、数据中断或校准超时均回退固定视角。暂停和隐藏会停止监听，恢复后重新校准。实机视场、方向和帧率仍需单独验证。

## 复用

```js
import {packCharacter} from 'aiui-mono3d/character/build'
import {CharacterRack, SceneCamera} from 'aiui-mono3d'

// 在 Node 构建阶段打包。应用端只需 descriptor 和对应的 Wasm。
const {descriptor,bytes} = packCharacter('coach',groups)
const camera = new SceneCamera()
const rack = new CharacterRack([descriptor], () => bytes, {capacity: 2})
camera.show()
await rack.select('coach', actor => { actor.frame(pose, camera.view()) })
const pixels = rack.current.frame(pose, camera.view(), {scene})
image.data.set(pixels)
ctx.putImageData(image, 0, 0)
ctx.flush?.()
camera.dispose()
rack.dispose()
```

- 每组为 `[slot,tone,vertices,indices]`。顶点交错存为 `[x,nx,y,ny,z,nz]`，坐标除以 16000，法线除以 16384。索引从每组的 0 开始。上限为 512 组、4062 顶点、4110 面。输入为 28 个行主序 3 × 4 世界矩阵，槽 17 留空，26 和 27 是左右拇指。生成器为每套造型独立构建表和模块。
- `loadCharacter(descriptor,bytes)` 校验尺寸、绑定、模块及嵌入网格。运行时短校验值只适合发现受信包内错配。构建和分发另存 SHA-256。输出像素由实例复用，保留历史画面要复制。场景是不可变浮点线段，每条为两端的三维坐标和亮度，最多 380 条。
- `CharacterRack.select(id,prepare,commit)` 支持异步装载，prepare 同步试绘，成功后再替换当前角色并调用 commit。重复请求合并，最近一次选择生效。隐藏时 cancel，退出时 dispose。每个实例的内存、相机和最近使用的角色缓存独立。
- `createGym(ctx,{meta,read})` 见 [应用模块](gym.js)。read 接收资源 ID。运动和模型分别用 0 起始索引选择。比如 `gym.select(2,1)` 让松风服装执行慢跑，换装保持动作时刻。页面使用 show、hide、dispose。

## 调度、可选分片与检测

网页、Ink 页面和应用库共用 `createGym`。启动时只读松风与太极模块。首次切到其他项目时，离线包读取内置动作模块，按所选动作验证和缓存数据。支持 Web Crypto 的宿主通过 `AssetLoader` 和 `AssetSlot.select` 再校验分片和整轨 SHA-256。缺少此能力的旧宿主仍可使用包内数据。新动作和角色试绘成功后才换画面。缺片、错片或访问失败会保留原画，并允许重试。

```js
// 在 Node 构建端生成一套受信资源，页面端从本地包读取 files 和 meta。
import {gymAssets} from 'aiui-mono3d/misa-gym/build'
import {createGym} from 'aiui-mono3d/misa-gym'
const {files,meta} = gymAssets()
const gym = createGym(ctx, {meta, read:id => files[id]})
await gym.show()
await gym.select(2, 1)
gym.pause(true)
gym.rotate(45)
console.log(gym.report())
gym.dispose()
```

可选联网应用在构造时传入 `assets:{base}` 使用 `webReader`，或传入 `assets:{base,wx}` 使用 `inkReader`。base 指向 `motions` 中的分片目录，可另传 `store:opfsStore(navigator.storage)`。只允许读取清单固定的原始姿态，模型、Wasm 与太极始终来自受信包。外部输入必须通过摘要验证。开启联网前应按宿主要求声明权限。默认生成的网页和 AIX 仅含离线引擎。详见[分片与缓存](../../assets/README.md)。

[播放调度](../misa-eye-v3/PLAYBACK.md)按经过时间选行，切换时默认用 100 ms 刚体过渡。暂停后切换直接显示目标姿态。44 Hz 是回调目标，`gym.report().playback` 区分提交、换姿和独立图层数据。显示脉冲可接替丢失的定时器。两种回调都停止时需要宿主 `pulse()` 或重新显示页面。休眠时调用 hide，恢复时调用 show。R2 仍为对照，B 为实验配置。用以下命令生成独立的 R2 调度示例和离线报告。

```sh
npm run demo:misa-eye-v3 -- ../Misa-eye-v3-timed-zh zh timed
npm run inspect -- ../inspect-probe
npm run inspect -- ../inspect-actors --misa
npm run bench:playback -- ../playback-report
```

网页菜单的「Misa 同帧对照」展示两套公开模型的 Hello 片段，「相交与遮挡」展示原创探头。用左右键逐帧核对，切换视角并导出事件。完整命令覆盖 Misa 的八个动作。[检测](../../../tools/inspect/README.md)只在生成报告时执行，使用 `aiui-mono3d/inspection` 与 `aiui-mono3d/inspection/review` 独立入口。结果限于设定的部位对和离散时刻，不能证明所有交叉情况均已排除。

## 素材和导入

代码按 [MIT](../../../LICENSE) 提供。默认原装取自仓库 eye-v3，松风及 30 Hz 的 24 式使用 v0.15.2 的项目演示资源。慢跑取自公开 Jog 的 150 帧，60 Hz。训练拳套、48 Hz 的拳击与 60 Hz 的跳绳由本例代码生成。动作演示未经过教练审定。原角色、动作和品牌的使用范围见 [ASSETS.md](../misa-taichi/ASSETS.md)。

可选本地试装只接收有权使用的内容。将下列文件放入已忽略的 `.gym-local/input`。仅在本地构建命令上设置环境变量。不要提交或分发受限输入、工程、预览、输出或检查报告。

1. `boxing.json` 为上述分组网格。
2. `boxing.f32` 为小端 Float32 世界矩阵，每帧 28 × 12 × 4 字节。
3. `boxing.meta.json` 包含 `rig`（misa28）、`frames`、`fps`、`meshSha256` 和 `trackSha256`，摘要为两份输入的 SHA-256 小写十六进制。导入器逐项校验。

```sh
MONO3D_LOCAL_GYM="$PWD/.gym-local/input" npm run dist:local -- .gym-local/try-on gym
```

默认构建不会自动扫描本地目录。去掉环境变量并重新生成即回到内置资源。需要完全回退可继续使用 v0.15.2 的单页及对应 AIX。

## 单角色场景和输入

可选的 [场景适配器](../../../lib/scene.js) 使用相同的 `createGym`、一台相机和一条播放时钟。旧工程继续直接调用 `createGym`。以下代码沿用已有的画布 `ctx`、包内清单 `meta` 和读取函数 `read`。场景只允许一个角色、动作和原地旋转，资源标识由挂载函数解析。

```js
import {defineScene,createMono3DPlayer} from 'aiui-mono3d/scene'
import {createGym} from 'aiui-mono3d/misa-gym'

const scene=defineScene({
  camera:{mode:'simulate',yaw:0},
  layers:[{asset:'songfeng',clip:'taichi'}],
  hotspots:[{id:'pause',x:208,y:148,width:64,height:56,dwellMs:650}]
})
const player=createMono3DPlayer(ctx,{
  scene,
  mount:(canvas,options)=>createGym(canvas,{...options,meta,read}),
  onConfirm:id=>{if(id==='pause')player.setPaused(true)}
})
await player.show()
player.simulate([0,0,0,1])
// 宿主离开时调用 player.hide()，卸载时 await player.dispose()
```

`fixed` 为默认机位，`simulate` 使用模拟四元数。真实朝向需显式选择 `head` 并获得宿主权限，使用稳定校准，漂移时调用 `recenter()`。停留命中只使用头部旋转，不能识别眼球或位置。热点坐标基于 480 × 352 参考画面。暂停、失去追踪、重校准和大间隔中断停留。无传感器时可通过 `dispatch('tap',{x,y})`、`swipe`（±1）、`focus`（标识）、`confirm`、`back` 或 `voice`（宿主解析的标识）操作。

`createGym` 可传 `onError`，`stats()` 提供播放状态，`report()` 另含资源和角色数。调用 `await gym.pressure()` 取消待切换动作、释放非当前角色和自有缓存，保留当前帧。共享存储由调用方释放。带 `#mono3d-stats` 打开首页可看低频诊断读数。参见 [宿主兼容性](../../../docs/HOST-COMPATIBILITY.md) 与 [离线构建及复验](../../../tools/BUILD-CHECKS.md)。
