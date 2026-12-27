# Mono3D 兼容边界与迁移

适用源码快照 **0.19.0**。以下记录本地实现和验证范围。项目版本、角色 ABI、动作清单、序列格式和宿主版本需要分别核对。已发布的同名版本可能没有这些本地增量，接入前请固定提交和文件摘要。

## 从 0.18.0 迁移

[交互场景](INTERACTION.md)支持声明式动作和停留，保留固定视角。自定义 Gym 挂载请转交 `onView` 与 `onHold` 及其来源信息。关闭新版输入后可重建旧入口。

## 从 0.17.0 迁移

按需导入 [深度通道](../examples/shading-lab/README.md) 与[网格舞台](../examples/stage-mesh/README.md)。使用 `aiui-mono3d/depth-pass`、`aiui-mono3d/stage/mesh` 或 `aiui-mono3d/stage/variants`。多角色合批需要原始网格、姿态和同一渲染器，ABI 1 像素层仍由原 Stage 合成。画布只有在声明独占且能保留内容时才可缩小上传范围，外部写入后先调用 `invalidate()`。移除这些选项即可恢复旧路径。

## 从 0.16.1 迁移

原接口继续使用现有调度和采样。按需启用 [负载分档](PERFORMANCE.md) 或[资源预算](resource-budget.md)。`performance`、`adaptiveCache` 和 `reuse.adaptive` 均缺省关闭。运动馆默认整帧复制。显式选择 `#mono3d-surface`、`#mono3d-performance` 或 Ink 工程的 `--retained` 后，画面完全一致时可省略上传。自定义宿主只有在画布独占且可保留内容时才传 `surface:{exclusive:true,retained:true}`，清屏或恢复后需调用 `gym.invalidate()`。省略 `surface` 可恢复逐次上传和复制。诊断信息中 `unchanged` 只计已确认画面，未增加提交或显示次数。

## 现有接口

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
2. 根目录 [index.html](../index.html) 与 `npm run preview:gym` 是可独立复制的内联网页。[下载页](../DOWNLOADS.md)的单页名为 `Misa-Gym.html`。开发时显式 `--split`，整目录带走 `index.html`、`engine.js`、`engine.js.map`、`index.js`。只复制开发版壳会缺少代码和素材。保留原来的 `file://` 用法，加载失败不得自动访问 CDN。
3. 现有发行工程的 `engine` 声明为 `>=0.20.0`，Reader 对 0.19.0 返回不支持，对 0.20.0、0.21.1、0.22.0 返回支持。该结果仅验证声明与解包，仍须按宿主分别测试启动、传感器、暂停、恢复及内存压力。AIX 的 `agent.version` 应与 `app.nativeVersion` 一致，重打包后标识及包摘要可能改变。

```sh
out=$(mktemp -d)
unset MONO3D_LOCAL_GYM
node tools/gym.mjs --html "$out/Misa-Gym.html"
node tools/demo.mjs --split "$out/dev" --manifest
node tools/check-gym-entry.mjs "$out/Misa-Gym.html" "$out/dev"
node tools/offline-smoke.mjs "$out/Misa-Gym.html" "$out/dev/index.html"
npm run test:assets
npm run test:tooling
```

[检查工具](../tools/check-gym-entry.mjs)先按当前源码复核两种产物，再仅复制单文件到空目录，在断网 Chrome 内比较固定视角、暂停、横滚、还原和重新显示的像素与事件。分片检查和完整封装见[本地指南](RELEASE.md)。

## 0.x 维护提案（尚未批准）

建议将兼容修复放在补丁版本，公开接口的破坏性调整放在次版本并附迁移用例。拟弃用接口先在变更记录中给出替代用法，至少保留一个完整次版本再评估移除。角色内存布局、槽位映射或入口约定不兼容时建议升级 `characterABI`，资产字段或字节语义不兼容时建议升级清单 `format`。先提供新旧读端测试与离线回退，再切写端。当前读端会拒绝未知版本，项目尚未承诺弃用期限或跨版本自动迁移。
