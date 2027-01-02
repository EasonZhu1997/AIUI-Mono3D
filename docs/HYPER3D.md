# 把 Hyper3D 或本地 GLB 做成单绿预览

**简体中文** · [English](HYPER3D.en.md) · [日本語](HYPER3D.ja.md) · [Français](HYPER3D.fr.md)

已有 GLB，直接从第一步开始。Hyper3D 网页、官方 CLI、MCP 和其他工具导出的文件共用一个入口。只有开发机上明确启用的 API 命令会联网。Mono3D 的默认安装、示例、测试和眼镜端均无需 Hyper3D 账户、SDK 或密钥。

离线导入可加 `--renderer auto --pack`。检查 `mesh.json` 的 `ink`、`aiui.readback` 及选片时的 `motion-aiui.readback`。不透明模型使用原生转台和所选骨骼动作。遮罩材质请指定 `--renderer wasm`。 [迁移矩阵](NATIVE-INK.md)

**Honey · MASK**  `npm run hyper3d -- import examples/characters/monkey-v3/Honey.glb ../honey-compat --preset character --renderer wasm --clip 0`

## 1. 在本机看模型

使用包含 `tools/glb/hyper3d/` 的完整源码，在根目录运行 Node.js 22 或 24。旧版 v0.21.0 下载包未包含这个工具。只需准备仓库已有的 GLB 工具依赖。npm 缓存齐全时可在安装命令后加 `--offline`。

直接指定本地普通文件，避免使用符号链接。请将私有模型和预览保存在仓库外。创建和续查任务时，回执都必须在 Git 工作树外。

```sh
npm ci --ignore-scripts --prefix tools/glb
npm run hyper3d -- --help
npm run hyper3d -- sample surveyor.glb
npm run hyper3d -- import surveyor.glb robot --preset prop
```

双击 `robot/preview.html`。模型每 10 秒转一圈，可暂停或拖动滑块。系统开启减少动态效果时，点击 Play 开始。下图由 Mono3D 直接渲染。机械探测员由[本机几何生成器](../tools/glb/hyper3d/sample.mjs)制作，采用仓库 MIT 许可，共 268 个三角面、504 个顶点，无云端素材。

![单绿探测机器人，侧转 22.5 度](images/hyper3d-surveyor.png)

换成自己的模型时，只需把输入换成本地 GLB，并指定新目录。工具只读原件，已有目标不会被覆盖。`mesh.json` 记录源文件和网格的大小与 SHA-256、原始包围盒、缩放、实际面数、亮度范围、16 个角度的发光像素数和警告。`poster.png` 取其中发光像素最多的视角。

| `--preset` | 本地预算 | Rodin `quality_override` | PolyGen 默认 `face_count` |
| --- | ---: | ---: | ---: |
| `prop` 道具，默认 | 300 | 500 | 300 |
| `character` 轻量角色 | 750 | 750 | 750 |
| `coach` 教练 | 1200 | 1200 | 1200 |

预算只表示目标。按场景中各节点实例的三角形总数验收，退化三角形也计入。超预算默认停止并报实际值。可用建模工具减面、另行选择 PolyGen，或加 `--allow-over` 保留全部面做预览。不会自动简化、上传或计费。硬上限为 10,000 面和 65,536 个顶点。

## 2. 导入动作，单独检查骨架

```sh
npm run bake:glb -- examples/characters/monkey-v3/Honey.glb --list
npm run hyper3d -- import examples/characters/monkey-v3/Honey.glb honey --preset character --clip 0
npm run hyper3d -- import examples/characters/misa-360/Misa.glb misa --preset coach --clip 0
```

- 有骨架或动画时必须选择 `--rest`（只看默认姿势）或 `--clip N`（从 0 开始）。绑定本身不产生动作。`preview.html` 和 `aiui/` 始终展示默认姿势的旋转。
- `--clip` 另生成 `motion.html`、`motion.png`、`motion.m3s` 和 `motion-aiui/`。现有 [GLB 烘焙器](../tools/glb/scene.mjs)求值节点位移、旋转、缩放及四权重蒙皮，再用 Mono3D 渲染固定机位，按 24 fps 编码，限 2 帧以上、30 秒以内。无可见变化的片段会被拒绝。眼镜回放序列，不能实时换骨架或调整动作视角。没有自动映射到 Misa 的 `misa28` 骨架。
- 输入须为单场景 GLB 2.0，内嵌单个 BIN，文件不超过 64 MiB，JSON 不超过 8 MiB。仅支持三角形，索引可省略或使用无符号 8/16/32 位。先解压 Draco、meshopt、KTX2，嵌入外部资源，展开实例并三角化。当前入口拒绝稀疏访问器和变形目标。需要变形目标可另试 `bake:glb`。
- `mesh.bin` 按 glTF 右手系、Y 向上，合并节点世界变换，修正镜像绕序，按引用顶点居中，最长边归一为 1。前 `vertices × 16` 字节是小端 Float32 的 XYZ 和单绿亮度，随后为 `faces × 3` 个小端 Uint16 索引。可直接复用[旋转绘制函数](../examples/glb-preview/turntable.js)。基础颜色与顶点色按亮度折算，实时光照使用引擎的面积法线。
- 网格只保留不透明顶点亮度。含基础色贴图或透明裁剪时，旋转页自动使用 `orbit.m3s`（16 fps），保留烘焙器的贴图和透明裁剪。支持至多 8 张内嵌 PNG/JPEG、每张至多 16 MP，基础色用 UV0。半透明按阈值裁剪，不重建完整 PBR、纹理平铺或混合。每条序列限 16 MiB。

## 3. 复建 Ink 工程

`robot/aiui/` 是包含 `app.json` 的工程根。保持隐藏的 `.aix/agent-id` 与 `agent.json` 一致。每次导入为新工程生成独立身份。可将下列路径换成动作工程。最后两行需要本机官方 AIX CLI 1.0.0 和全新输出文件名。

```sh
npm run test:hyper3d
node tools/offline-smoke.mjs robot/preview.html honey/motion.html
node skills/aiui-mono3d/scripts/check-page.mjs robot/aiui/pages/index/index.ink stage
aix check robot/aiui --format json
aix pack robot/aiui -o robot.aix
```

Chrome 离线检查、Ink 模拟画布和 AIX 静态回读只能证明本机结果。工程声明 Ink `>=0.20.0`，真镜显示、帧率与功耗需另测。测试使用模拟 API 响应，未验证真实云端任务。

## 4. 可选的 Rodin API v2

这些命令默认只显示脱敏请求计划，无需密钥，也不会读取待上传文件。使用 `--silent` 可避免 npm 回显原始参数。不要在命令行输入密钥、订阅键或签名地址。终端历史仍可能保留提示词和文件名。

```sh
npm --silent run hyper3d -- generate --prompt "small survey robot" --preset prop
npm --silent run hyper3d -- generate --image front.png --image side.jpg --preset character --tier Gen-2.5-Low
npm --silent run hyper3d -- polygen --model surveyor.glb --faces 300
npm --silent run hyper3d -- rig --model person.glb --preset coach --animation human_000017
```

- [权限和流程](https://docs.hyper3d.ai/zh/get-started/quick-start) · [Rodin Gen-2.5](https://docs.hyper3d.ai/zh/api-specification/rodin-gen2-5)。显式传 `tier`，默认 `Gen-2.5-Extreme-Low`。Basic 还支持 `Gen-2.5-Low`，其余档位需 Full。文字最多 1024 字符，图片可重复传入 1–5 张 PNG/JPEG/WebP。几何请求使用 `Raw` 三角面和 `glb`，不生成新材质。道具档在 Rodin 请求 500 面，本地仍按 300 面验收。
- [PolyGen](https://docs.hyper3d.ai/zh/api-specification/polygen) 需要 Full，`--faces` 允许 200–10000。可选本地 `--model`、已完成 Gen-2/2.5 的顶层 `--asset UUID`、文本或图片。上传模型时关闭纹理转移。上传结果要再加工，请下载后用 `--model`。
- [绑定](https://docs.hyper3d.ai/zh/api-specification/rigging) 需要 Basic 或 Full。独立 `rig` 使用人形模板 `human` 和 `core` 蒙皮，只选 `--model` 或自己的 Rodin `--asset UUID`。可从官方目录选一个兼容的 `human_…` 预设，省略则仅绑定。其他骨架或自带动作可在官方工具完成后导入 GLB。自定义动作需自行匹配骨架。
- 只有确实同意上传、工作区权限和积分消耗时，才在开发机安全设置环境变量 `RODIN_API_KEY`，给选中的一条命令追加 `--online --confirm-charge --job "$HOME/one.rodin-job.json"`。每次提交都用 Git 仓库外的新文件，上传合计限 64 MiB。提交仅一次，私有回执含任务订阅键，按 0600 创建，禁止分享。若失败留下空回执，先到控制台确认是否已受理，避免重复计费。

以下两行针对已有任务。只有加 `--online` 才联网。也可以使用已有 v2 提交的顶层 `uuid` 和 `jobs.subscription_key`（若有请保留 `jobs.uuids`）组成同结构的私有 JSON，不要把密钥或链接放入文件。

```sh
npm --silent run hyper3d -- status --job "$HOME/one.rodin-job.json" --online
npm --silent run hyper3d -- download --job "$HOME/one.rodin-job.json" --online --out received --timeout 300
```

[状态](https://docs.hyper3d.ai/zh/api-specification/check-status)首次等待 5 秒。`status` 查询一次，`download` 退避轮询，按 `Retry-After` 处理限流，遇到失败、空列表、未知状态或[错误体](https://docs.hyper3d.ai/zh/api-specification/errors)就停止，包括 HTTP 201 的 `error`。只有全部 Done 才用顶层 UUID [取结果](https://docs.hyper3d.ai/zh/api-specification/download-results)。超时用同一回执续查。多份 GLB 用 `--file NAME.glb` 明确选取。

只接受 HTTPS 的 Hyper3D 域名和子域名。可信存储域名可显式指定 `--cdn-host`，只允许 `amazonaws.com`、`cloudfront.net` 或 `aliyuncs.com` 下的完整主机名。不跟随重定向，文件请求不带 Bearer。若来源不支持，请用官网取回文件后本地导入。`received/source.glb` 原样保留，通过同一流程生成 `received/preview/`。若超预算或需选择动作，直接对已保存文件重新执行 `import`。

## 5. 复用已有官方工具

- [官方 CLI](https://docs.hyper3d.ai/zh/get-started/use-cli) 用户可先用 `hyper3d auth status` 确认工作区。只有同意付费才运行 `hyper3d generate --prompt "a small robot" --format glb`。记下生成 ID，运行 `hyper3d poll "$ID" --timeout 300`，再用 `hyper3d result "$ID"` 取回文件。结果地址仅供私下下载。官方 CLI 的生成 ID 与本工具回执不可直接互换。
- [官方 MCP](https://docs.hyper3d.ai/zh/get-started/use-mcp) 使用远程 HTTP 和 OAuth。若已有授权，先让助手调用 `rodin_list_animation_presets` 查人形动作。确认付费后明确要求只提交一次、按同一 ID 查询并保存 GLB。Mono3D 不安装、授权或调用 MCP。
- 对网页、CLI 或 MCP 保存的文件运行 `npm run hyper3d -- import model.glb my-view --preset character`，按需补 `--rest` 或 `--clip 0`。上传和分发前先核实素材权利。
