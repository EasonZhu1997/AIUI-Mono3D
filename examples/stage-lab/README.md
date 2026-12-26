# 双人训练场

[双人分屏](training.js)和[单人菜单](menu.js)都使用独立的 [Stage 入口](../../lib/stage.js)。原有 `lib/scene.js` 的单层约束、播放器、默认 AIX 入口和库存演示保持原样。可直接打开交付目录中的 `index.html`，也可以在仓库根目录生成新文件。

```sh
mkdir -p .gym-local/stage-review
npm run preview:stage -- .gym-local/stage-review/index.html
node tools/stage-browser.mjs .gym-local/stage-review/index.html .gym-local/stage-review/screens
node tools/offline-smoke.mjs .gym-local/stage-review/index.html
npm run test:stage
node --expose-gc tools/stage-bench.mjs --samples > .gym-local/stage-review/paired.json
```

浏览器检查需要本机已有 Chrome 或 Chromium，可设置 `CHROME_BIN`。生成器只写新文件，截图目录也需使用新路径。首帧回放入口为 `index.html#replay`，使用确定的模拟时间。普通页面使用浏览器计时，无需服务端。测试范围和实测数据见[测量记录](MEASUREMENTS.md)。

## 接入

页面原有的 480 × 352 画布提供 `ctx`。沿用 Gym 的 `meta` 和 `read(id)`，只传可信的包内 ABI 1 模型和动作。普通舞台支持 1×。需要 2× Gym 或预热时请使用[可选画质档位](QUALITY.md)。清单、读取函数、插件和调度策略与纯数据场景分开传入。

```js
import {createStage,defineStage} from 'aiui-mono3d/stage'
import {trainingStage} from './training.js'

const scene=defineStage(JSON.parse(JSON.stringify(trainingStage)))
const stage=createStage(ctx,{
  scene,meta,read,playback:{hz:40},
  onError(error,info){console.error(info.phase,error.message)}
})
await stage.show()
stage.select('left','rope')
stage.setPaused(true)
stage.setPaused(false)
stage.hide()
await stage.show()
await stage.dispose()
```

- 将初次 `show()` 接到已就绪且可见的页面。后续按页面生命周期调用 `show()`、`hide()`、`dispose()`。调用 `onKeyUp(e)` 交给 Stage 处理已有的宿主按键。只有处理成功才调用 `preventDefault()`。不接管无绑定的返回键、重复键或 GlobalHook。
- 传入 `host` 可复用项目现有时钟。省略时由 `probeTiming` 选择计时器和可选显示回调。可选 `events` 遵循 `bindHostEvents` 的应用适配器约定，接可见性、内存警告和低功耗。它们也可以直接映射到上述生命周期、`pressure()` 和 `setLowPower(bool)`。
- 首次显示串行准备所有声明过的模型和动作，全部成功后才提交。加载中隐藏或收到内存压力会取消这一轮，即使读取迟到也不会提交。已激活场景保留必需资源，压力通知释放动作读取器的可回收缓存。连续三次提交失败时，修复宿主后用 `hide()` 和 `show()` 恢复。用 `stats().submissions` 检查实际提交次数，`show()` 返回值只表示场景是否启用。
- `select(id,clip)` 会从第零行重启指定层，其他层的时间继续。可选动作来自层或触发器已声明的集合。动作采用直接切换。默认只绘制角色，衣柜和混合转场由原 Gym 页面负责。
- 复用[动作编辑器](../scene-editor/README.md)导出的单层 JSON 时，可将 [studioLines()](../characters/misa-gym/studio.js) 的结果作为 `backgroundLines` 传给 `createStage`，与编辑器使用相同的场馆线框。该选项只支持单层，线框数据独立于 JSON。参见[逐帧与截止时间对照](../../tools/stage-editor.test.mjs)。

## 数据和画布

`defineStage` 复制并冻结 JSON。仅在这个可选入口内，`defineScene` 和 `createMono3DPlayer` 分别是 `defineStage` 和 `createStage` 的别名。

| 字段 | 语义 |
| --- | --- |
| `camera` | 允许 `fixed`、`head`、`simulate` 三种 mode。yaw 为角色环绕角度，单位为度。所有层共用一次原始眼点旋转采样。 |
| `viewport` | 外层 480 × 352 画布内的整数矩形 `{x,y,width,height}`。整屏默认 `ownsSurface:true`，局部默认且只允许 `false`。共享整屏未给局部矩形时拒绝启动。 |
| `layers[]` | 必填 `asset`、`clip`。字符串 `id` 默认取数组下标的字符串，必须唯一。整数 `z` 越大越靠前，同值按声明顺序覆盖。 |
| `transform`、`anchor` | `transform.x/y` 是锚点相对视口左上角的像素坐标，默认居中。`scale` 为正数，默认 1。`yaw` 只改变该层的朝向。归一化锚点 `{x,y}` 默认 `{x:0.5,y:0.5}`。 |
| `crop` | 视口本地整数裁剪框，默认整个视口。位置、缩放和裁剪在角色栅格完成后进行。各层独立深度，按透明或不透明像素覆盖，不跨层比较深度。 |
| `hotspots` | 未转头时的 480 × 352 屏幕参考区域，使用原 GazeController 的投影和停留规则，必须位于视口内。点击坐标也使用外层画布坐标。 |

每帧只向 `putImageData(image,x,y)` 传视口大小的图像，并在有 `flush` 时调用一次。视口内的透明区域也会被写回，父页面若需背景请放到下层。视口外内容不会被清除。没有 `ctx.createImageData` 时可使用已有的 `new ImageData(width,height)`。缺少像素写入能力或图像尺寸不符时在绘制前报错。没有使用 DirectMisa、离屏 Canvas、脏矩形重载或新的宿主窗口接口。

## 交互与观察

`triggers` 每项含 `layer`、`clip`，再选一种条件。相同条件只绑定一次。

- `{axis:'yaw',degrees:3,dwellMs:450}` 支持 yaw、pitch、roll，正偏航看向左，正俯仰向上。绝对值在 0 到 90 度之间，不含 0。持续达到阈值才触发一次。间隔超过 250 毫秒重计未完成的停留，已触发时需退出阈值，回差为阈值的四分之一且最多 1 度。只支持原地旋转，模型环绕角与头动分开。漂移时调用 `recenter()`。沿用现有稳定校准、720 毫秒超时和固定视角回退。
- `{hotspot:'run'}` 接注视、`tap`、`voice` 或确认。`dispatch('voice','run')` 接宿主已解析的标识，`dispatch('gesture','nod')` 确认当前焦点。没有识别器。`swipe`、`focus` 交给手动焦点后，用 `setPointing(true)` 回到注视。读取 `focus` 和 `dwellProgress` 可显示提示。
- `{key:'Enter'}` 支持 Enter、ArrowUp、ArrowDown。未绑定时默认作确认或切换焦点。Backspace 仅在提供 `onBack` 且未返回 false 时消费。

已有 Gym 或 Dynamic 的接入可以只创建 `createStageInput(trainingMenu,camera,{select})`。用 `input.update(frame.elapsedMs,view)` 传已提交的同帧视图，`input.onKeyUp(e)` 接按键，`select(layer,clip,source)` 映射到原播放器。卸载时调用 `input.dispose()`。示例测试用同一菜单联动真实 Gym 和基于 SequencePlayer 的 Dynamic，见 [stage-input.test.mjs](../../tools/stage-input.test.mjs)。

插件通过 `plugins:[plugin]` 注册。同步的 `install({scene,stats,metrics})` 提供只读场景和两个快照函数。成功提交后 `onFrame({elapsedMs,camera,layers})` 收到冻结的相机、角色和动作行，`onEvent(e)` 可处理 show、hide、pause、pressure、recenter、focus、confirm、select、marker，卸载时逆序 `dispose()`。出错或返回 Promise 的插件会移除并上报。回调重入改变场景时停止分发旧通知，嵌套通知不递归。插件须来自可信代码，只读对象不会隔离任意 JavaScript。禁用时不创建指标环形缓冲、帧快照和组合姿态键。

可选 `markers:{tracks:{jog:track},eventsBetween}` 接受独立动作标记数据和同步迭代函数。轨道的 count、fps 必须与动作相同。首次采样从 null 开始，之后按未取模源时间的左开右闭区间调用 `eventsBetween(track,afterMs,throughMs)`。事件含 layer、clip、id、row、timeMs、cycle 和 atMs。运行时不导入编辑器。

## 主集成与回退

1. `package.json` 已导出 `./stage`。保留 `lib/index.js` 和 `./scene`。打包需带上现有 `examples/characters/misa-gym/tracks.js`，无需引入生成工具。
2. `npm test` 已包含 Stage 测试，离线浏览器验证见上方命令。默认 Gym、Dynamic 页面和共享生成器保持原先接线。需要输入迁移的页面可采用菜单适配器。
3. 回退时先卸载 Stage，再改回原入口。移除可选 exports 项和可选测试即可停止接入。无需替换任何现有模型或 Wasm。

演示只用项目自带原装角色、自制拳套及动作。项目代码见 [MIT](../../LICENSE)。素材范围见[角色说明](../characters/misa-gym/README.md)及[使用边界](../characters/misa-taichi/ASSETS.md)。仅用于本地演示，动作未经过教练审定。
