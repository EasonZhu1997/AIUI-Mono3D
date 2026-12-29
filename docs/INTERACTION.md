# 交互场景与动作标记

## 先试离线示例

在仓库根目录用 Node 22 或 24 生成本地页面，目标文件须尚不存在。

```sh
mkdir -p .gym-local
node examples/interaction-lab/build.mjs .gym-local/interaction.html
```

双击 HTML。点「轻量菜单」里的「试试半程自动换片」，慢跑到第 15 行时切成拳击，拳击到第 9 行时回到慢跑。这里行号从 0 开始，两个动作的预览均为 12 fps。按「下载场景 JSON」，换到「空间导览」，再用「读取场景 JSON」选刚才的文件，页面应恢复菜单并继续按标记切换。文件只保存设置，重新打开时从初始动作开始。

[三个模板](../examples/interaction-lab/README.md)共用一个画布。页面只读取本机内置素材和手选的场景文件，不启动服务，不申请传感器权限。

## 从单层场景接到 Gym

`defineScene` 保留单层限制。旧的 `camera`、`layers`、`hotspots` 可以原样读回。新场景允许可选图层 `id`、`triggers` 和 `markers`。单层触发器可省略 `layer`，图层没有名称时使用字符串 `"0"`。需要变换、裁剪或多层的场景仍使用 `defineStage`。固定视角的动作编辑器会拒绝无法预览的交互配置。

下例使用宿主提供的 `ctx`、`host`、Gym 的 `meta` 和 `read`。注视中心或按回车开始拳击，在拳击源动作第 36 行转回慢跑。也能用 `simulate` 转头选择跳绳。

```js
import {defineScene,createMono3DPlayer} from 'aiui-mono3d/scene'
import {createGym} from 'aiui-mono3d/misa-gym'

const scene=defineScene({
  camera:{mode:'simulate'},
  layers:[{asset:'original',clip:'jog'}],
  hotspots:[{id:0,x:210,y:150,width:60,height:52,dwellMs:650}],
  markers:[{clip:'boxing',id:'middle',row:36}],
  triggers:[
    {hotspot:0,clip:'boxing'},
    {key:'Enter',clip:'boxing'},
    {axis:'yaw',degrees:5,dwellMs:450,clip:'rope'},
    {from:'boxing',marker:'middle',clip:'jog'}
  ]
})
const player=createMono3DPlayer(ctx,{
  scene:JSON.parse(JSON.stringify(scene)),host,
  mount:(ctx,options)=>createGym(ctx,{...options,meta,read}),
  onEvent(e){console.log(e.type,e.clip,e.source)}
})
await player.show()
```

挂载函数在本地解析素材和动作 ID，场景数据不执行脚本。自定义适配器保留 `show/hide/pause/dispose`，使用传入的相机与时钟。声明动作切换时需提供 `selectClip(clip,source)`，使用标记时需提供 `tracks` 数组，每项含 `id`、`count` 或 `frames` 以及 `fps`。先解析并检查素材，再开始显示。应用可用 `onEvent` 观察确认、动作选择请求和标记，选片请求不保证加载成功。用播放器实际状态或提交回调确认换片结果。

## 输入约定

Gym 和 Dynamic 默认构建时把原有 Ink 按键动作表保留为 `applyKey`。页面的 `onKeyUp` 和应用调用的 `dispatch(type,value)` 共用[语义输入](../lib/stage-keys.js)。浏览器沿用各自的快捷键和控件焦点。旧宿主仍能直接调用 `createGym`、`createDynamicPlayer` 和原来的选片方法。

| 输入 | 传值与行为 |
| --- | --- |
| `tap` | 场景接收 480 × 352 画布坐标 `{x,y}`。热点按声明顺序匹配，含左上边界，排除右下边界。导览还要命中已提交图像中的可见面。Ink 页面可传 `{id}`，有效画布点激活当前控件。 |
| `swipe` | 只接受数值 `-1` 或 `1`。有热点时移动焦点。Ink 中 Gym 切换菜单项，Dynamic 选择相邻片段。 |
| `focus` | 用热点 ID 移动焦点，保留数字 0。Gym 用 0–4 或 `sport/model/view/rotate/pause`。Dynamic 用片段 ID 或索引选片。 |
| `confirm` | 确认焦点。宿主已识别的 `dispatch('gesture','nod')` 同样有效。 |
| `back` | 应用提供 `onBack` 才接管场景或页面返回。返回 `false` 可交回宿主。没有处理器时不阻止 Backspace 的默认行为。 |
| `voice` | 宿主传已解析的热点、控件或片段 ID，也可传 `{type:'swipe',value:1}`、`{type:'confirm'}` 或 `{type:'back'}`。不处理原始音频、唤醒词或自然语言。 |

`dispatch('key',code)` 先查已声明的 Enter、ArrowUp、ArrowDown，再走默认语义。Ink 还保留 Gym 的转向、回正、暂停和启动重试，以及 Dynamic 的左右方向、空格和小键盘确认。忽略重复键、隐藏页面、未知键和 GlobalHook。不要把同一次物理输入再转成另一条点击或确认指令。键盘接管后调用 `setPointing(true)` 可重新开始停留。

## 朝向与连续性

- 使用 `SceneCamera` 已提交的旋转矩阵和相同的投影焦距。只处理固定眼点上的原地旋转，不估计头部平移、眼动或真实世界距离。相机的模型偏航 `camera.yaw` 不触发转头规则。
- 裸相机可调用 `camera.createTurnTriggers([{axis:'yaw',degrees:3,dwellMs:450}])`，再用返回对象的 `update(nowMs,view)` 获取首个命中的索引，未命中返回 `-1`。支持 `yaw/pitch/roll`，正偏航向左，正俯仰向上，绝对阈值大于 0 且不超过 90°。
- 角度触发后，回到阈值以内超过 `min(1°, |阈值| / 4)` 才重新计时。已命中的区域或角度连续保持时只触发一次。同一采样同时达到条件时热点优先，已覆盖的角度要退出后才能重触发。
- 模拟输入使用四元数。真实朝向使用 `Headset` 稳定校准。默认停留 650 毫秒，采样间隔超过 250 毫秒或计时回退会打断未完成的停留。旧读数不能靠重复刷新积满停留。满 720 毫秒未更新即降级，回正可重新校准。长时漂移仍可能改变命中位置，保留手动回正、按键与点选。
- 需要手动确认时，在 `new GazeController(options)` 或 `createStageInput(scene, camera, options)` 的 `options` 中传入 `dwellConfirm:false`。瞄准后用 `dispatch('confirm')` 确认。默认值为 `true`。真实跟踪下，刷新同一条传感器读数不会增加停留时间，也不会让已确认的目标因短暂缺帧而重复触发。
- 生命周期使用 `show()`、`hide()`、`setPaused(bool)`、`recenter()`、`dispose()`。隐藏、暂停或重新定位会清除累计停留。回调里切换所有者或销毁实例后，原动作不能继续执行。

## 动作时间和画面提交

图层、热点、角度与键都可指定目标 `clip`。标记用 `{clip,id,row}` 绑定实际播放的源行。通过 `{from,marker,clip}` 让该动作遇到指定标记时切换。同一行可有不同标记。允许观察第 0 行，但拒绝以第 0 行作为自动切换条件，防止同步启动时递归换片。已有 Stage 标记文件继续受支持，同一场景只选内嵌标记或外置标记中的一种。

适配器在可见帧确认后调用 `onView(view,frame,source)`。其中 `frame.elapsedMs` 为未取模的源时间，`source` 可以提供 `clip`、本次选片的 `visit`、`offsetMs` 和 `seek`。选片或跳转要更新 `visit`，隐藏重显和缓存重建沿用原值。首次运行包含第 0 行，之后按左开右闭的源时间区间逐一派发。跳转时设置 `seek:true` 和新偏移，跳过中间标记。

- Gym 选片保留角色并沿用原有姿态混合。复用已提交画面时，`draw` 的 `unchanged` 结果仍走一次 `onView`。播放时钟直接跳过相同姿态时，单层场景通过可选的同步 `onHold` 继续采样。两条路径互斥，不新增提交。上传失败时等成功恢复后再处理源行。
- 菜单用 Dynamic 的 `MotionTransition` 控制显示采样，用 `SequencePlayer.seek` 取帧，换片重新从第 0 行开始。其 12 fps 标记只属于缩略序列。完整 Gym 的拳击源为 48 fps，半程行号为 36，菜单的半程行号为 9。不能互换两份行号。
- Stage 在实际提交后处理标记，按触发器指定的层切片，其他层保持原有时间线。所有场景都只使用原播放器的调度器。

## 复验与回退

```sh
node --test --test-concurrency=1 tools/quality-input.test.mjs tools/quality-page-entry.test.mjs tools/quality-scene-input.test.mjs tools/quality-scene-holds.test.mjs tools/interaction-lab.test.mjs examples/interaction-lab/compat.test.mjs
node tools/check-dynamic.mjs
npm test
```

普通构建只自动转交已有按键。宿主可显式调用 `dispatch`，或在生成 Ink 时选择 `MONO3D_STAGE_INPUT=1` 加入 `onHeadGesture`，仅接收已解析的离散手势。将 `MONO3D_STAGE_INPUT=0` 传给 Gym 或 Dynamic 构建命令，即可恢复旧页面按键处理。旧版场景只带 `camera`、单个 `{asset,clip}` 和 `hotspots`，去掉新配置后可交给旧挂载函数。换播放器前先销毁当前播放器。回退不改变素材、源帧率、采样方式或错误统计。

本机测试覆盖模拟朝向、生成页面和离线渲染。佩戴误触率、长时漂移、实际传感器权限和物理返回键仍需另行实测。取得授权后再把真机记录写入 `reports/`，注明版本、固件、校准时长、动作与采样时刻、误触次数及返回结果。
