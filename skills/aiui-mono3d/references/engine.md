# Mono3D 其他场景与测量

**简体中文** · [English](engine.en.md) · [日本語](engine.ja.md) · [Français](engine.fr.md) · [技能](../SKILL.md)

角色模块随技能提供。Cube、Gym 和 Stage 需要本地完整仓库。按[当前导出与迁移边界](../../../docs/INTEGRATION.md)核对版本，保留相对路径、MIT 许可和素材说明。

## 复用页面

- 用 `node "<skill>/scripts/check-page.mjs" ./page.html` 只读检查 HTML 或 Ink。多画布时追加目标 id。只检查静态标签，`scale: null` 表示要在运行时核对像素尺寸。不会执行页面或确认生命周期。
- [静态角色](pages.md#static)与 `mono3d-runner.js` 放在同一目录。初始化 `const draw = mountStill(ctx)`，在宿主背景之后调 `draw()`。[Ink 示例](pages.md#ink)使用专用画布，把模块复制到工程的 `lib/`，合并已有回调。共用画布时由宿主统一清屏和提交。
- 以下 ESM 片段从仓库根解析路径。[立方体](pages.md#cube)用 `const cube = mountCube(ctx, bytes, 'simulate')`，`bytes` 来自本地 `assets/mono3d.wasm`。保留对象，处理 `await cube.ready` 的失败并释放。可见时调 `cube.show()`，再试 `cube.simulate([0,0,0,1])`。在原循环调 `cube.draw(elapsedMs)`，全屏写入后绘制 HUD。隐藏用 `hide()`，卸载用 `dispose()`，包含加载未结束时。
- [运动馆](pages.md#gym)用 `const player = mountCoach(ctx, {meta, read, onChange, onError})`。生成的 Gym Ink 页面已有 `meta: catalog` 和 `read: id => assets[id].arrayBuffer()`。在原有启动点选用此适配器，保留原菜单时继续使用 `createGym`。播放器自带时钟，依次接入 `await player.show()`、`await player.hide()` 和 `await player.dispose()`。处理加载失败、拒绝及 `onChange` 的错误状态。
- `SceneCamera` 默认为 `fixed`。授权后才选 `head`，桌面用 `simulate`。只支持原地转头，漂移时 `recenter()`。无有效朝向时保留固定视角和按键。`GazeController` 只用头向，用 `mode: 'simulate'` 启动教练后可调 `player.simulate([0,0,0,1])` 测试中心停留暂停。固定视角用 `player.dispatch('tap', {x:240,y:176})`，`player.setPaused(false)` 恢复。轻量菜单和双人教练改用 [Stage](pages.md#stage)，例如 `mountStage(ctx, {meta, read, menu: false})`。

## 轨道、线框、空间圆环

少量窄线段优先用 Canvas。复用四环示例只需 `examples/tubes.js`、`examples/orbit.js`、`lib/tubes.js`、`lib/matrix.js` 和 `lib/mono3d.js`。此路径无需加载 Wasm 二进制。

```js
import { tubeOrbit } from './examples/tubes.js'
const paintRings = tubeOrbit(ctx, 24)
function drawScene(seconds) {
  paintRings(seconds, 0, false)
  runner.draw(seconds)
  if (ctx.flush) ctx.flush()
}
```

`paintRings` 会先清空画布，叠加角色时放在最前。自定义轨迹调用 `createTubes(capacity)`，每帧执行 `begin()`、一次或多次 `path(xyz, matrix, width, light, closed)`、`draw(ctx, shine)`。容量以线段数计，闭环多一段。矩阵为行主序 3 × 4，线宽使用世界单位。线段按中点深度排序，厚表面相交可能穿插。

Canvas 默认按排序名次调光，增减线段可能改变其他线段的亮度。四环用 `createTubes(capacity, focal, {lightRange: [4, 4.9]})` 固定近远范围（米），使每段的亮度只随自身中点深度和 `light` 变化。

## 实体与转头

精确遮挡使用同一版本的 `assets/mono3d.wasm`、`lib/mono3d.js`、`lib/matrix.js` 和 `examples/cube.js`。AIUI 工程中的示范路径以 `pages/index/index.ink` 为基准。

```js
import mono from '../../assets/mono3d.wasm'
import { bindCube } from '../../examples/cube.js'
async function initCube(ctx) {
  return bindCube(ctx, await mono.arrayBuffer(), 1)
}
```

存下异步初始化结果，每帧调用 `paint(seconds, camera)`。无相机矩阵时传 `null`。它更新整张画布，HUD 后画。模型顶点经投影后会被覆盖，直接使用渲染器时每帧从只读原件重填工作区。先试 1× 采样，按同屏实例总三角形数和投影面积评估成本。

需要跟随转头时查看 `lib/orientation.js`。固定眼点的 `Headset` 依次执行 `start()`、待稳定后 `lock()`、逐帧 `view()`，按需 `recenter()`，离开时 `stop()`。视角无效时回退固定视图。传感器需求由业务决定，示例的预览滑杆仅模拟水平偏移。

## 帧率与录屏

- 使用同一设备和动作，分别测不录屏、普通录屏、带相机的 AR 混录。写清时长、分辨率、应用是否限帧及冷热机。没有设备时保留待测项。
- `lib/pacing.js` 的 `new FramePacer()` 默认从 40 Hz 起步，可用 `new FramePacer({rates:[60,40,30,20,15,10]})` 自定义档位。成对使用 `ready(nowMs)` 与 `submit(costMs)`。Skill 生成的示例独立按目标帧率绘制，不自动降档。测自然上限时使用显示回调直接绘制。
- 区分应用绘制提交、前台图层呈现、视频帧率。对已去重的呈现时间戳用 `(帧数 - 1) / 首末帧相隔秒数`，同时看最低一秒、P95 间隔和超过 25 ms 的次数。CPU 标明单核 100% 口径，区分宿主与录屏进程。
- 若已安装 ffprobe，可在引擎根目录运行 `node tools/video.mjs local.mp4 4 12` 查看视频第 4 到 12 秒。额外观察相邻画面的关节变化，排除重复帧。
- [RG 画风实测与限制](https://github.com/EasonZhu1997/AIUI-Mono3D/blob/main/reports/rg-style-guide.md) 记录原单人轻量骨架短测。该数据不涵盖叠加轨道、多人、实体网格、长课或 AR 混录。
