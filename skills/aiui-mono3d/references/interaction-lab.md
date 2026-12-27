# 复制三个 3DoF 场景

在完整仓库中使用 [离线入口](../../../examples/interaction-lab/README.md)。以下 JSON 可以分别保存。它们只包含场景数据，模型、时钟、回调和权限由宿主提供。已有项目可沿用 [Canvas 和 Ink 接线](pages.md)。

| 场景 | 读入 JSON | 使用已有素材 |
| --- | --- | --- |
| `coach` | `defineStage` → `createStage` | Gym 的 `original` 和 `motion` |
| `tour` | `defineScene` → `openCube` | `assets/mono3d.wasm` |
| `menu` | `defineStage` → `openMenu` → `createMono3DPlayer` | 离线入口使用两段固定视角 Gym 序列 |

## 角色教练

```json
{
  "camera":{"mode":"simulate"},
  "layers":[{"id":"coach","asset":"original","clip":"jog"}],
  "triggers":[
    {"key":"Enter","layer":"coach","clip":"jog"},
    {"key":"ArrowUp","layer":"coach","clip":"rope"},
    {"key":"ArrowDown","layer":"coach","clip":"boxing"},
    {"axis":"yaw","degrees":3,"dwellMs":450,"layer":"coach","clip":"rope"},
    {"axis":"yaw","degrees":-3,"dwellMs":450,"layer":"coach","clip":"boxing"}
  ]
}
```

用 `stage.dispatch("key","ArrowDown")` 选拳击。正偏航看左，负偏航看右。停留 450 毫秒只切一次，退出阈值再进入才能重新触发。动作源行 0、半程行在示例的 `markers` 选项里声明，观察 `onEvent` 中的 `select` 和 `marker`。这两个时间点只表示动作进度。

## 空间导览

```json
{
  "camera":{"mode":"simulate"},
  "layers":[{"asset":"cube","clip":"turn"}],
  "hotspots":[
    {"id":"+Z","x":0,"y":0,"width":480,"height":352,"dwellMs":650},
    {"id":"-Z","x":0,"y":0,"width":480,"height":352,"dwellMs":650},
    {"id":"+X","x":0,"y":0,"width":480,"height":352,"dwellMs":650},
    {"id":"-X","x":0,"y":0,"width":480,"height":352,"dwellMs":650},
    {"id":"+Y","x":0,"y":0,"width":480,"height":352,"dwellMs":650},
    {"id":"-Y","x":0,"y":0,"width":480,"height":352,"dwellMs":650}
  ]
}
```

交给 `openCube(ctx, bytes, {scene,onConfirm})`。六个矩形覆盖同一画布，由已有 `pickFace` 依据最近提交的可见像素选面，边缘混色和空白不命中。指针用 `player.dispatch("tap",{x:240,y:176})`，模拟朝向使用画面中心准星。请保留选面器。

## 轻量菜单

```json
{
  "camera":{"mode":"simulate"},
  "layers":[{"id":"coach","asset":"original","clip":"jog"}],
  "hotspots":[
    {"id":"run","x":140,"y":150,"width":90,"height":52,"dwellMs":450},
    {"id":"box","x":250,"y":150,"width":90,"height":52,"dwellMs":450}
  ],
  "triggers":[
    {"hotspot":"run","layer":"coach","clip":"jog"},
    {"hotspot":"box","layer":"coach","clip":"boxing"},
    {"key":"ArrowDown","layer":"coach","clip":"boxing"},
    {"axis":"yaw","degrees":8,"dwellMs":300,"layer":"coach","clip":"jog"}
  ]
}
```

沿用 [trainingMenu](../../../examples/stage-lab/menu.js)。给已有相机接 `createStageInput(scene,camera,{select})`，在画面更新时调用 `input.update(now,camera.view())`。`select(layer,clip,source)` 可以按 ID 切到 [Dynamic 多帧回放](../../../examples/interaction-lab/menu.js)。调用 `input.dispatch("focus","box")` 和 `input.dispatch("confirm")` 也可选中拳击。回到模拟指向前调用 `input.setPointing(true)`。菜单按钮由宿主按热点位置显示。

## 在同一个画布上切换

在仓库根目录的模块中使用下例。`ctx` 为独占的 480 × 352 画布，`meta` 取自 `gymAssets()`，`read(id)` 返回可信的本地 `Uint8Array`。打包时参考 [build.mjs](../../../examples/interaction-lab/build.mjs) 准备 `original`、`motion`、`cube`、`jog`、`boxing`。后两项由 `menuSequence` 离线生成，菜单需要同步读取。

```js
import {templateDeck} from './examples/interaction-lab/templates.js'

export async function mountTemplates(ctx,meta,read,onEvent){
  const deck=templateDeck(ctx,{meta,read,onEvent,mode:'simulate'})
  try{
    await deck.select('coach')
    return deck
  }catch(error){await deck.dispose();throw error}
}
```

用 `await deck.load(json)` 回读上述配置。要验证半程自动换片，可导入 [relayMenu](../../../examples/interaction-lab/menu.js) 并调用 `await deck.load(JSON.stringify(relayMenu))`。12 fps 的慢跑预览在第 15 行切到拳击，拳击在第 9 行切回慢跑。完整 Gym 使用各自的源行，详见[标记时间与回退](../../../docs/INTERACTION.md)。

用 `await deck.select("tour")` 或 `await deck.select("menu")` 换场景。切换后重新取 `deck.player`。页面隐藏时 `deck.hide()`，再次显示用 `await deck.show()`，卸载用 `await deck.dispose()`。暂停和回正分别调用当前播放器的 `setPaused(true)` 和 `recenter()`。

模拟左转 3° 可传 `const a=3*Math.PI/360` 和 `deck.player.simulate([0,Math.sin(a),0,Math.cos(a)])`。页面不读取真实传感器。真机单独接入时，宿主须先获授权，再提供 `mode:"head"` 和合法的 `sensor` 工厂。仅支持原地转头，无位置、眼动或语音识别。跟踪中断达到 720 毫秒时沿用相机降级路径，保留按键和指针。模拟结果无法验证佩戴误触率、漂移或显示刷新率。
