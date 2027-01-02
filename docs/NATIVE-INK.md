# Ink 0.22 原生优先接入

使用 Node 22 或 24，在仓库根目录运行。每个输出目录须为新路径。打包用 AIX CLI 1.0.0，可用 `AIX_CLI` 指向可执行文件。`dist:ink` 生成项目、同名 .aix 和 .readback 读回目录。`dist:native` 支持 all、zh、en、fr、ja，每种语言六个独立项目。

```sh
npm run setup:tests
npm run build:ink -- ../eye eye
npm run dist:ink -- ../gym gym --model=original --actions=jog,boxing
npm run dist:native -- ../native zh
npm run dist:ink -- ../fallback eye --renderer=wasm
npm run build:ink -- ../old gym --host=0.21.1
npm run build:ink -- ../exact eye --light=enhanced
npm run build:ink -- ../forms taichi --forms
npm run build:ink -- ../stage geometry --hurdle
```

## 从原有路径迁移

| 场景或阶段 | 原生交给宿主 | 保留的兼容能力与限制 |
|---|---|---|
| geometry | 原生几何体轮播，`--hurdle` 或构建参数 layers 将静态网格合成 GLB，宿主处理深度和材质 | 动态 Stage、线条、拾取及不支持的材质继续用原 Stage 或 Canvas，转换失败显式拒绝 |
| model、dynamic | `model --glb=FILE` 仅供本地自备整份 GLB，dynamic 复用仓库 4062 角色与命名动作 | 自备模型不允许用 actions 假装裁剪。模型、几何没有通用替代包 |
| eye、360 | Hello、March、Target、Knee、Curl、Open、Jog、Easy 和 Turn 共用骨架与采样。`--actions=Jog` 只生成指定动作与转向 | 普通 JogTurn 每 2.5 秒一圈，短于 2.5 秒的动作小幅往返。只有 `eye --bench --paused` 从 90° 开始，保持 5 秒、24°/秒转 15 秒、保持 5 秒。加 `--renderer=wasm` 做同轨全行对照 |
| gym | original、songfeng、boxing 三装，各有 taichi、boxing、jog、rope 及转向。绳子随手掌近似，跳绳父节点缩放 0.88 留出上方空间 | 换 GLB 可能短暂空白。三装重复部分轨道，完整示例约 1.76 MB。建议指定 model 和 actions，按实际成品检查 2 MB 预算 |
| taichi | 默认连续全套循环，`--forms` 分成 q01 到 q24 及转向，按式播放到末帧，点重播或按 R。重播复用采样数据 | 长轨按源时间简化关键帧。精确对位继续用原播放器 |
| 光照 | 单绿使用场景灯与模型材质，`--light=dual` 用主光和环境补光近似。自备模型可要求 `--strict-green` | `--exact-light` 或增强描边走可用的原画质路径。原生无等效逐像素细描边。固定黑底 Misa 可在 `npm ci --ignore-scripts --prefix tools/glb` 后选 `--native-contact`，鞋底投影微光每帧增加两次绘制，不适用自由视角或空间 |
| 视角与空间 | `--orbit` 开启宿主拖动，会改变初始相机。`--spatial` 提供按需进入空间的按钮 | 依赖宿主 XR，会话退出与页面隐藏关联。头动回正、逐角步进、P 键和 6 秒轮播继续用旧入口 |
| 帧与资源 | 离线构建网格、逆绑定和动作，复用访问器。原生只在状态或资源变化时提交绑定，宿主负责蒙皮、裁剪、深度和绘制 | 软件扫描线、半行、逐帧图像搬运留在旧核。`demo:*`、原场景脚本和 `dist:local` 32 份兼容包保留原控制 |

## 应用接线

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

`aiui-mono3d/ink/build` 的 `buildInkProject(directory, options)` 与命令共用选择器。构建默认目标 0.22.0，最低原生候选 0.22.0-rc.20261226144220。运行时使用宿主 Ink 版本与显式否决，忽略 UA 和 navigator.gpu。`available:false`、`assetReady:false`、旧宿主或 `--no-native` 选可用兼容实现。禁用渲染则停止。`--renderer=native` 禁止降级。缺匹配项目时报错。自备 Gym 须显式传 `--local-gym=DIR`，不要分发本地包。

`decision.reason` 和 MONO 日志只记录请求。组件没有可靠的加载回执、寻帧或当前姿态接口。缺 GPU 或加载出错时子节点最多提示文字，请退出并打开另建的 Mono3D Wasm 同场景包。需要同步时从开始就用 `requirements: {seek:true, courseClock:true}` 和已有的计时或恢复适配器。独立包拒绝这类自定义需求。不能保证跨核续播。

参考 [AIUI model](https://open.rokid.com/aiui/components/media-components/model?lang=zh-CN&version=latest) 和 [WXSS 属性](https://open.rokid.com/aiui/framework/wxss/property?lang=zh-CN&version=latest)。
