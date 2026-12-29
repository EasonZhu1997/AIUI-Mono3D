# Mono3D 兼容边界与迁移

适用源码快照 **0.21.0**。项目版本、角色 ABI、动作清单、序列格式和宿主版本需要分别核对。接入前请固定提交和文件摘要。

## 0.x 版本和弃用约定

以下约定适用于本地源码系列。每版保留上一版本的完整可执行源码，供回退和同机比较。

修订版保留已记录的调用、默认时序、错误类别和文件读法。功能版可以增加显式选项。计划移除或改变现有用法时，先在更新记录列出替代入口、迁移示例和最早移除版，保留至少一个完整后续功能版的兼容路径。例如在 0.20 宣布弃用，0.21 仍接受原用法，最早可在 0.22 移除。当前没有安排移除 0.16.1 的公开导出。若继续接受输入会损坏数据或违反宿主权限限制，可立即拒绝此类输入，同时记录原因、影响和恢复办法。

项目版本、宿主最低版本、`characterABI` 与资产清单 `format` 各自独立。更改角色导出、内存布局、槽位语义或必需字段且无法按旧规则解读时，提升 ABI 并重建配套角色与动作。改变清单必需结构、偏移、哈希或编码语义且旧读取器无法解释时，提升 `format` 并更新读取器与迁移工具。只替换内容需更新资产版本与摘要。未知 ABI 或格式应在发布新实例前明确拒绝。保留旧文件和旧加载器直至新版本通过回读，回退时整套切换。

`npm run test:compatibility` 使用两份基线。同为 0.16.1 的后续提交 `d5ecd1c6` 提供[接口对照表](../tools/compatibility-016.json)，覆盖 44 个模块、12 个内置资产、原型成员、ABI 和清单格式。公开标签 `v0.16.1` 对应 `7ee9ed94`，提供[原版运动馆清单及姿态摘要](../tools/fixtures/gym-0161.json)。测试先核对 5 份 Wasm 与旧清单的 SHA-256，再加载 3 个角色，分别用整包和动作分片读取太极、拳击、慢跑和跳绳。每次都按原顺序核对共 9,702 帧姿态。接口时序、错误恢复、完整构建和宿主渲染另行测试。

## 从 0.20.0 迁移

普通 Ink 运动馆可在同一应用内[恢复一次进度](PLAYBACK-RECOVERY.md)，只读取版本和有序资源摘要均匹配的记录。0.20.0 没有可迁移的运动馆记录。正式封包的[应用标识](RELEASE.md)可按同名、同语种继承，安装后的状态仍需单独确认。网页及单动作调试页不自动读写这份记录。

[分片交接](asset-handoff.md)的 `shareVerified` 和[网格舞台](../examples/stage-mesh/MIXED.md)的 `prefixCache` 默认关闭。省略二者可恢复原来的读取和逐层绘制方式。双人分屏可传 `splitCopy: false` 使用原合成路径。切换时核对姿态、色深和耗时分布，频繁变化或存在异步写入的场景可能增加开销。

现有调用保留原用法。升级源码时将根目录的 `index.html`、五个 `gym-*.js` 和 `gym-engine.js.map` 一起更新。继续使用外部动作分片时保留对应版本的清单和字节。回退到 0.20.0 可恢复 `5c9950b9` 的源码和完整生成物，然后运行 `npm run setup:tests`、`npm run check:offline` 和 `npm test`。

## 从 0.19.0 迁移

源码首页默认读取同目录的普通脚本。双击根目录 `index.html` 即可离线使用。单独复制网页时用 `npm run preview:gym -- ../Misa-Gym.html`，或选取本地发行目录下的同名网页。运行 `npm run demo:standalone` 可在工作副本内生成旧式单页，配合 `node tools/demo.mjs --standalone --check` 验证。运行 `npm run demo` 可恢复开发布局。旧版 `--split` 的生成方式不变。

## 从 0.18.0 迁移

[交互场景](INTERACTION.md)支持声明式动作和停留，保留固定视角。自定义 Gym 挂载请转交 `onView` 与 `onHold` 及其来源信息。关闭新版输入后可重建旧入口。

## 从 0.17.0 迁移

按需导入 [深度通道](../examples/shading-lab/README.md) 与[网格舞台](../examples/stage-mesh/README.md)。使用 `aiui-mono3d/depth-pass`、`aiui-mono3d/stage/mesh` 或 `aiui-mono3d/stage/variants`。多角色合批需要原始网格、姿态和同一渲染器，ABI 1 像素层仍由原 Stage 合成。画布只有在声明独占且能保留内容时才可缩小上传范围，外部写入后先调用 `invalidate()`。移除这些选项即可恢复旧路径。

## 从 0.16.1 迁移

原接口继续使用现有调度和采样。按需启用 [负载分档](PERFORMANCE.md) 或[资源预算](resource-budget.md)。`performance`、`adaptiveCache` 和 `reuse.adaptive` 均缺省关闭。运动馆默认整帧复制。显式选择 `#mono3d-surface`、`#mono3d-performance` 或 Ink 工程的 `--retained` 后，画面完全一致时可省略上传。自定义宿主只有在画布独占且可保留内容时才传 `surface:{exclusive:true,retained:true}`，清屏或恢复后需调用 `gym.invalidate()`。省略 `surface` 可恢复逐次上传和复制。诊断信息中 `unchanged` 只计已确认画面，未增加提交或显示次数。

## 现有接口

- [播放恢复和诊断](PLAYBACK-RECOVERY.md)新增两个可选入口 `aiui-mono3d/playback-checkpoint`、`aiui-mono3d/playback-trace`。已有 `play` 调用无需修改。`startMs` 只接受当前时间线内的有限非负值，不能同时使用 `preserveTime`。宿主缺少同步私有存储时按原方式从头播放。
- JS 调用保留原有入口。以 [package.json](../package.json) 的 `exports` 和[公开导出](../lib/index.js)为准。使用 [loadMono3D](../lib/mono3d.js) 时同时更新 `assets/mono3d.wasm` 和 JS 包装器。直接调核心 Wasm 时用 `begin(scratch, scale, out)`，输出地址与 `finish` 相同。核心 1× 与 2× 最终均为 480 × 352。下方的角色内核有独立布局。
- [defineScene](../lib/scene.js) 保留单层限制。原有 `camera`、`layers` 和 `hotspots` 可原样载入，现在还可设置图层 `id`、动作标记 `markers` 和触发器 `triggers`。多层、变换或裁剪仍用 `defineStage`。场景数据不执行脚本。见[交互与回退](INTERACTION.md)。
- `createMono3DPlayer` 仍由调用方提供 `mount`。适配器需实现 `show`、`hide`、`pause`、`dispose`，沿用同一个调度器。添加动作触发器时还要提供 `selectClip`，动作标记依赖相应的 `tracks`。已有独立播放器可继续使用。
- 保留默认 stock。R2 是可选对照，B 是实验配置。3DoF 保持固定眼点，失去有效姿态时须保留固定视角或手动控制。浏览器模拟输入、原生图层呈现和佩戴效果分别验收。见[宿主矩阵](HOST-COMPATIBILITY.md)。

## 角色与动作

| 边界 | 当前实现 |
| --- | --- |
| [角色描述符与运行时](../lib/character.js) | `characterABI = 1`。描述符的 `abi` 与模块的 `abi()` 必须都为 1，`rig` 必须为 `misa28`。校验 `init`、`render`、内存长度、绑定槽位、网格和标签。 |
| 容量 | 至多 512 组、4,062 顶点、4,110 面。模块上限 262,144 B。1× 使用 25 个 64 KiB 页，2× 使用 88 页。角色输出分别为 480 × 352 和 960 × 704。返回的像素视图会复用。 |
| 矩阵与槽位 | 输入为 28 个行主序 3 × 4 世界矩阵，共 336 个有限数值。紧凑布局只存 27 个关节，跳过源槽 17，紧凑槽 17、26 分别对应源槽 26、27。槽位表须递增且无重复。 |
| [动作封装](../tools/character.mjs) | 每帧 1,344 B，336 个小端 Float32。每段 2 至 10,000 帧，帧率大于 0 且不超过 120。Eye 紧凑动作的 648 B 行不能直接作为该格式使用。 |
| [固定视角回放](../lib/sequence.js) | 当前读 M3S1 与 M3S2。固定间隔可用 M3S1，非均匀关键帧需要 M3S2。旧读端只支持 M3S1 时显式指定固定关键帧间隔并回读。 |

`characterTag` 用于检测可信内置字节的误配。构建端另记 SHA-256。只实例化来源已核准的 Wasm。[运动馆](../examples/characters/misa-gym/tracks.js)的外部读取接口只接收动作数据。不得把远端模块当作动作分片加载。

## 资产版本和离线迁移

[AssetLoader](../lib/assets.js) 接受 `format = 1`。调用方须独立提供非空 `version`，与清单逐字相同。它不解析版本范围，通用资源版本也无需等于包版本。运动馆构建用自身的包版本。每个资产 ID 唯一，资源和分片都有正字节数与 64 位小写十六进制 SHA-256。分片长度之和须等于整份长度。范围读只验证涉及的完整分片，全量读另验拼接摘要。

[构建器](../tools/assets.mjs)默认 64 KiB 分片，可设 1–524,288 B。每段来源重新分片，短块也可能出现在中间。加载器默认最大分片 512 KiB，组装预算 8 MiB，业务可以另设预算。HTTP 旁件解压后必须还原对应原始块。没有可信摘要能力时，只使用已打包的可信内置回退。素材使用范围见 [ASSETS.md](../examples/characters/misa-taichi/ASSETS.md)。

1. 保存上一套可用的源码、JS、Wasm、清单、分片、许可证和离线文件。更新时在新目录整套生成，校验成功后再切换引用。发生版本、摘要、容量或 ABI 错误时保留上一套，避免只改版本字段或重命名旧块。
2. 保持源码入口与其五份 gym-*.js 及 gym-engine.js.map 在同一目录。发行副本 [Misa-Gym.html](../DOWNLOADS.md) 内联全部依赖。旧版开发副本需带上原有两个脚本及配套映射。
3. 现有发行工程的 `engine` 声明为 `>=0.20.0`，Reader 对 0.19.0 返回不支持，对 0.20.0、0.21.1、0.22.0 返回支持。该结果仅验证声明与解包，仍须按宿主分别测试启动、传感器、暂停、恢复及内存压力。AIX 的 `agent.version` 应与 `app.nativeVersion` 一致，重打包后标识及包摘要可能改变。

```sh
out=$(mktemp -d)
unset MONO3D_LOCAL_GYM
node tools/gym.mjs --html "$out/Misa-Gym.html"
node tools/demo.mjs --split "$out/dev" --manifest
node tools/check-gym-entry.mjs "$out/Misa-Gym.html" "$out/dev"
node tools/check-gym-entry.mjs "$out/Misa-Gym.html" . --development
node tools/offline-smoke.mjs "$out/Misa-Gym.html" "$out/dev/index.html"
npm run test:assets
npm run test:tooling
```

[检查工具](../tools/check-gym-entry.mjs)先按当前源码复核两种产物，再仅复制单文件到空目录，在断网 Chrome 内比较固定视角、暂停、横滚、还原和重新显示的像素与事件。分片检查和完整封装见[本地指南](RELEASE.md)。
