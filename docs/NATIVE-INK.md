# Ink 0.22 原生优先接入

[简体中文](NATIVE-INK.md) · [English](NATIVE-INK.en.md) · [日本語](NATIVE-INK.ja.md) · [Français](NATIVE-INK.fr.md)

在完整源码中先运行 `npm run build:ink -- ../eye eye`。用上下键换片，确认键暂停或继续。原入口省略选核参数时沿用既有交互约定。显式传 `--renderer=auto` 或目标 `--host=0.22.1` 可让简单输入使用原生选片页。需要完整菜单、逐角转动、时钟或恢复位置时，请保留原配置。

生产首选按需生成。运行 `npm run dist:ink -- ../jog gym --model=original --actions=jog --lang=zh` 即可打包一套原装、慢跑和预设转向。仅在需要随时换装时保留三装。Ink Web 0.22.1 实测每次提交三装全套 4 次绘制、10,704 索引，三装仅慢跑 3 次、9,456 索引，单装全动作 2 次、4,248 索引，单装慢跑 1 次、3,000 索引。不选跳绳就不带绳体。隐藏的衣服仍会提交绘制，包体大小不能说明 GPU 速度。

使用 Node 22 或 24，在仓库根目录运行。每个输出目录须为新路径。打包用 AIX CLI 1.0.0，可用 `AIX_CLI` 指向可执行文件。`dist:ink` 生成项目、同名 .aix 和 .readback 读回目录。`dist:native` 支持 all、zh、en、fr、ja，每种语言六个独立项目。

```sh
npm run setup:tests
npm run build:ink -- ../eye eye --lang=zh
node tools/create-starters.mjs ../start zh --projects --renderer=auto
node tools/check-starter-projects.mjs ../start/projects --pack ../proof
npm run demo:gym -- ../gym zh --renderer=auto --pack
npm run demo:misa-eye-v3 -- ../timed zh timed --renderer=auto --pack
npm run dist:ink -- ../stage gym --descriptor=examples/ink/stage.json --stage
npm run dist:ink -- ../hurdle geometry --hurdle
npm run dist:ink -- ../bench eye --bench
npm run dist:ink -- ../control eye --bench --renderer=wasm
npm run dist:ink -- ../old dynamic --host=0.21.1
npm run dist:local -- ../batch all --renderer=auto --no-preview
npm run dist:local -- ../batch all --renderer=auto --no-preview --check
```

## 从原有路径迁移

| 场景或阶段 | 原生交给宿主 | 保留的兼容能力与限制 |
|---|---|---|
| geometry | 原生几何体轮播，`--hurdle` 或构建参数 layers 将静态网格合成 GLB，宿主处理深度和材质 | 动态 Stage、线条、拾取及不支持的材质继续用原 Stage 或 Canvas，转换失败显式拒绝 |
| model、dynamic | `model --glb=FILE` 仅供本地自备整份 GLB，dynamic 复用仓库 4062 角色与命名动作 | 自备模型不允许用 actions 假装裁剪。模型、几何没有通用替代包 |
| eye、360 | Hello、March、Target、Knee、Curl、Open、Jog、Easy 和 Turn 共用骨架与采样。`--actions=Jog` 只生成指定动作与转向 | 普通 JogTurn 每 2.5 秒一圈，短于 2.5 秒的动作小幅往返。`eye --bench` 从 90° 开始，`--paused` 只决定初始暂停状态。保持 5 秒、24°/秒转 15 秒、保持 5 秒。加 `--renderer=wasm` 做同轨全行对照 |
| gym | original、songfeng、boxing 三装，各有 taichi、boxing、jog、rope 及转向。绳子随手掌近似，跳绳父节点缩放 0.88 留出上方空间 | 单个 actor.glb 内复用动作采样和绳子，切换父节点可见性，换装不换 src。三套骨架仍会产生绘制开销。只需部分动作时用 `--model=original --actions=jog,boxing` |
| taichi | 默认连续全套循环，`--forms` 分成 q01 到 q24 及转向，按式播放到末帧，点重播或按 R 会从头播放，解除暂停。描述符页重播保留暂停状态，同帧同片多次触发合并一次。重播复用采样数据 | 长轨按源时间简化关键帧。精确对位继续用原播放器 |
| 光照 | 单绿使用场景灯与模型材质，`--light=dual` 用主光和环境补光近似。自备模型可要求 `--strict-green` | `--exact-light` 或增强描边走可用的原画质路径。原生无等效逐像素细描边。固定黑底 Misa 可在 `npm ci --ignore-scripts --prefix tools/glb` 后选 `--native-contact`，鞋底投影微光每帧增加两次绘制，不适用自由视角或空间 |
| 视角与空间 | `--orbit` 开启宿主拖动，会改变初始相机。`--spatial` 提供按需进入空间的按钮 | 依赖宿主 XR，会话退出与页面隐藏关联。头动回正、逐角步进、P 键和 6 秒轮播继续用旧入口 |
| 帧与资源 | 离线构建网格、逆绑定和动作，复用访问器。原生只在状态或资源变化时提交绑定，宿主负责蒙皮、裁剪、深度和绘制 | 软件扫描线、半行、逐帧图像搬运留在旧核。旧命令保留原控制。用 `--renderer=wasm` 明确指定兼容构建 |

## 入口和验收

| 入口 | 可迁移部分 | 保留或拒绝 |
|---|---|---|
| starter | `--projects --renderer=auto` 生成静态角色、拖动立方体和 Gym 选片页。分别核对 projects 和打包读回 | 离线 HTML 独立保留。原 `--projects` 保留 Canvas、3DoF、菜单和恢复 |
| demo | `misa-eye-v3`、`misa-360`、`gym`、`taichi`、`dynamic`、四语 `motion` 的简单预览可加 `--renderer=auto`。单个兼容工程请指明语言再加 `--pack` | 原 profile、追踪、头动、六秒轮播、轨迹、实时网格、showcase 继续用原命令。强制原生与要求冲突时报错 |
| Scene、Stage | 单层固定机位、默认全屏布局、命名片段和按键。样例中下键转身、上键回到 jog。去掉 `--stage` 使用 Scene 格式 | 多层动态合成、裁剪、插件、标记、热点、寻帧、回正走应用原适配器。缺适配器返回 unavailable，独立构建拒绝 |
| dist | `dist:local all --renderer=auto` 在 0.22 为四语各生成 geometry、eye、360、gym、taichi、dynamic。可只选 gym 或 taichi。指定单语用 `npm run dist:native -- ../native zh` | 原命令产出八型四语 32 包。历史身份只在原兼容批次用 `--identity-from`。预览包使用新 ID，不能原位升级旧包 |
| Hyper3D | 本地 `import` 加 `--renderer auto` 生成十秒转台，`--clip` 输出另一份带所选原动作的工程。HTML、M3S 和海报留在包外 | 旧命令使用原投影。只有不透明、可表达的内容走原生。原生导入为本地预览，BIN 可能含未引用的纹理和动作，禁止外发。默认 prop 300 面，character 750 面，coach 1200 面。原动作时长和投影预算仍生效 |

```sh
npm ci --ignore-scripts --prefix tools/glb
npm run hyper3d -- sample ../robot.glb
npm run hyper3d -- import ../robot.glb ../orbit --renderer auto --pack
npm run hyper3d -- import examples/characters/misa-360/Misa.glb ../rig --preset coach --clip 6 --renderer native --pack
npm run hyper3d -- import examples/characters/monkey-v3/Honey.glb ../honey-compat --preset character --renderer wasm --clip 0
```

`model --glb=FILE`、Scene/Stage 的模型构建和正式打包会拒绝 MASK 与 BLEND。Honey 的 KneeLift 即使显示 playing 也可能没有绘制，不能凭日志认定画面成功。上述 Honey 命令可直接构建兼容项目，追加 `--pack` 可再做 AIX 封装。不要覆盖旧目录或把私有导入物用于分发。核对 `mesh.json` 中的 ink、aiui 和 motion-aiui 工程。原生包不含 Wasm，兼容包不夹带原生 GLB。

批量核查以 Reader 读回每个字节，核对项目 ID、VERSION、package_id、引擎区间、AIX.json 和 SHA256SUMS。用 `MONO3D_TEST_AIX=1 node --test tools/distribute-native.test.mjs` 实测身份替换和损坏包。仍需在目标宿主观察动作、首帧、暂停、隐藏再显示和换装。桌面结果不能推断真机帧率、耗电和 XR。

## 应用接线

使用上面生成的单装 Stage，构建时从实际打包的字节生成并保存目录。运行时以 `examples/ink/stage.json` 为 descriptor，传入该目录、页面和按需创建的旧适配器。也可以从 `aiui-mono3d/scene` 引入 `openInkScene`。既有 `createMono3DPlayer` 和 `createStage` 保留。

```js
// Node
import {readFileSync} from 'node:fs'
import {inkModel} from 'aiui-mono3d/ink/build'
const catalog = {original: {src: '/assets/actor.glb',
  ...inkModel(readFileSync('../stage/assets/actor.glb'))}}
```

```js
// Ink
import {openInkStage} from 'aiui-mono3d/stage'
const {decision, player} = openInkStage(descriptor, {
  assets: catalog, write: patch => page.setData(patch),
  wasm: () => mountExistingStage(descriptor)
}, navigator)
player?.show()
```

按键、`dispatch('gesture','nod')`、`dispatch('swipe',1)` 和按片段名的语音选择均使用已绑定的动作。选择回调 `onEvent` 给出 type、layer、clip、source，播放器状态用 `onState`。同一片段反复触发时，别名复用原动画采样，保持暂停意图。构建器为样例生成别名。自备 GLB 有按键重播要求时需提供同一 channels 和 samplers 的 `原名Replay` 动作，目录里保留全部 clips 和 replays。没有别名应选原适配器。

运行时只有 URL 时无法检查 GLB。应用须把已验证的 clips 与 materials 连同资源一并交付。缺乏验证时将 `assetReady` 设为 false。参考下方较低层的绑定接口。


```js
import {openInkPlayback} from 'aiui-mono3d/ink'
const {decision, player} = openInkPlayback({
  scene: 'eye',
  items: [{src: '/assets/actor.glb', clip: 'Jog'}],
  write: patch => page.setData(patch),
  wasm: decision => createExistingPlayer(decision)
}, navigator)
```

`page` 和 `createExistingPlayer` 由应用提供。参考 `examples/ink/player.ink.in` 绑定 src、animation-name、autoplay 和页面显隐。按 Enter 暂停或继续，上下换项。`show/hide` 保留挂载，`pause` 不重写资源，`select/step` 在新片段从头开始，`dispose` 回收。隐藏中只保留最后一次选择。不要同时启动两个播放器。确有外部失败证据时按 `player.status().generation` 调用 `reject(token, reason)`，过期请求被忽略。

`aiui-mono3d/ink/build` 的 `buildInkProject(directory, options)` 与命令共用选择器。构建默认目标 0.22.0，最低原生候选 0.22.0-rc.20261226144220。运行时使用宿主 Ink 版本与显式否决，忽略 UA 和 navigator.gpu。`available:false`、`assetReady:false`、旧宿主或 `--no-native` 选可用兼容实现。禁用渲染则停止。`--renderer=native` 禁止降级。旧 demo、starter、批量和 Hyper3D 兼容工程的引擎范围要求稳定版。对指定的预发布宿主，支持的场景用 `dist:ink` 独立构建。缺匹配项目时报错。自备 Gym 须显式传 `--local-gym=DIR`，不要分发本地包。

`decision.reason` 和 MONO 日志只记录请求。组件没有可靠的加载回执、寻帧或当前姿态接口。缺 GPU 或加载出错时子节点最多提示文字，请退出并打开另建的 Mono3D Wasm 同场景包。需要同步时从开始就用 `requirements: {seek:true, courseClock:true}` 和已有的计时或恢复适配器。独立包拒绝这类自定义需求。不能保证跨核续播。

参考 [AIUI model](https://open.rokid.com/aiui/components/media-components/model?lang=zh-CN&version=latest) 和 [WXSS 属性](https://open.rokid.com/aiui/framework/wxss/property?lang=zh-CN&version=latest)。
