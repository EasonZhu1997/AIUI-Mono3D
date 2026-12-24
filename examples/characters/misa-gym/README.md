# Misa 运动馆 · Misa Gym · Misa スポーツジム · Salle de sport Misa

[打开离线页](../../../index.html) · [角色加载](../../../lib/character.js) · [摄像机](../../../lib/camera.js) · [动作和自制拳套](source.mjs) · [松风素材范围](../misa-taichi/ASSETS.md)

双击根目录的 `index.html`。选择太极、拳击、慢跑或跳绳，再换装。拖动旋转，空格暂停，左右键转 45°，上下键切换项目。模拟头动用拖动控制偏航、俯仰，滑杆控制侧倾。经典演示保留松风 24 式的逐式跳转、Misa 360 和 eye-v3。旧演示关闭后，运动馆从原进度继续。

- English · Choose a sport, then an outfit. Drag to orbit, press Space to pause. The web head controls simulate rotation. Open Classic demos for the full 24-form viewer, Misa 360 and eye-v3.
- 日本語 · 種目と衣装を選び、ドラッグで視点を回転します。スペースキーで一時停止します。ブラウザーでは頭の動きを手動で再現できます。従来のデモから松風の各型、Misa 360、eye-v3 を開けます。
- Français · Choisissez un sport et une tenue. Faites glisser pour tourner. La barre d’espace suspend la lecture. Le navigateur simule les rotations de tête. Le menu Autres démos donne accès aux 24 formes, à Misa 360 et à eye-v3.

## 生成

在仓库根目录用 Node.js 22 或 24 运行。目录或文件须为新路径。完整打包需要官方 @yodaos-pkg/aix-cli 1.0.0，可用 AIX_CLI 指向其可执行文件。

```sh
npm run demo
npm run preview:gym -- ../Misa-Gym.html zh
npm run demo:gym -- ../Misa-Gym-ja ja
npm run dist:local -- ../gym-016 gym
npm run test:gym
npm ci --ignore-scripts --prefix examples/characters/misa-live
npm run build:gym -- --check
```

选择 zh、en、ja、fr。单页默认跟随浏览器语言。dist:local 会生成四个工程、AIX、同名解包目录、CLI 预览及 AIX.json。直接打开 web 下的 HTML 即可离线使用。CLI 预览页另需 Ink SDK。省略 gym 可同时生成原六种配置。每个工程有独立身份，每次重新打包都会生成新的 VERSION。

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
