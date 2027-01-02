# 把 Mono3D 接入 Canvas 或 Ink

**简体中文** · [English](INTEGRATION.en.md) · [日本語](INTEGRATION.ja.md) · [Français](INTEGRATION.fr.md)

先决定谁负责绘制。已有循环、背景和 HUD 时，嵌入绘制函数。需要独立的教练或菜单时，交给一个播放器管理时钟和提交。只有[技能目录](../skills/aiui-mono3d/SKILL.md)也能生成四种画风的示例。下列命令在完整仓库根目录使用 Node.js 22 或 24。

在 Ink 中用 `createPlaybackCheckpoint` 保存一次性播放位置，在 `createPlayback` 的 `play` 调用中传入 `startMs`。通过 `SceneCamera.setFocused(false)` 处理失焦。需要定位停顿时才启用 `createPlaybackTrace`。见[恢复、时刻追踪和验收方法](PLAYBACK-RECOVERY.md)。

有自己的模型？用[可选的 Hyper3D / GLB 工具](HYPER3D.md)把本地 GLB 转成单绿网格，直接看旋转效果，或从蒙皮动作生成独立 Ink 工程。离线导入无需密钥。

## 原生起步

在当前完整源码根目录，先用 `npm run build:ink -- ../eye eye` 生成 Ink 0.22 原生工程。上下换动作，确认暂停或继续。精确时钟、头动与逐角控制用原兼容页。每包只带一套渲染实现，运行中失败须手动打开另建的兼容包。 [迁移矩阵](NATIVE-INK.md)

```sh
node tools/create-starters.mjs ./native zh --projects --renderer=auto
node tools/check-starter-projects.mjs ./native/projects
```

`--renderer=auto` 为静态角色、拖动立方体和运动馆选片生成原生页。下面的旧命令保留 Canvas、3DoF 和原菜单。

## 旧版 Canvas 和完整交互

以下命令使用 `v0.21.0` 的完整源码。单独安装技能只包含技能目录，运行仓库工具前请解压源码包。生成和检查文件无需预装 npm 包、AIX CLI 或浏览器。发布版 `v0.16.1` 没有 `check-page.mjs`、这三个模板、[画质档位](../examples/stage-lab/QUALITY.md)和[独立调试面板](../examples/debug-panel/README.md)。

```sh
node tools/create-starters.mjs ./starters zh --projects
node tools/check-starter-projects.mjs ./starters/projects
node skills/aiui-mono3d/scripts/check-page.mjs ./starters/projects/cube/pages/index/index.ink stage
```

输出目录必须是新路径。可省略 `--projects`，此时只有三个可独立打开的 HTML 和随附声明，跳过后两条检查。`zh|en|ja|fr` 只选运动馆语言。静态页没有菜单，Cube 网页沿用中文。工程检查针对未经修改的三个示例。

| 选择 | 网页和 Ink 工程 | 接入点 |
| --- | --- | --- |
| 静态角色 | `static.html` · `projects/static` | [createRunner](../skills/aiui-mono3d/references/pages.md#static) 只绘制，秒数和偏航角弧度由宿主给出。 |
| 3DoF 空间导览 | `cube.html` · `projects/cube` | [bindCube](../skills/aiui-mono3d/references/pages.md#cube) 覆盖整帧。网页可模拟选面，Ink 用 Enter 暂停、R 重校准，返回键留给宿主。 |
| 运动馆 | `gym.html` · `projects/gym` | [createGym](../skills/aiui-mono3d/references/pages.md#gym) 读取同一份目录和包内模型、动作，保留默认 stock。 |

## 现有页面

1. 用上面的 `check-page.mjs` 改查自己的 HTML 或 Ink，单画布可省略 id。静态检查只识别字面量标签，动态尺寸看运行时。画布 480 × 352，Gym 网页像素为 960 × 704，交互坐标换算回 480 × 352。
2. Canvas 复用原循环，清屏一次，在背景和 HUD 之间绘制角色，最后按需提交一次。Ink 可合并[专用画布回调](../skills/aiui-mono3d/references/pages.md#ink)。整页移入时，把生成的 `pages/index/index.ink` 复制为 `pages/coach/index.ink`，把所需素材复制到 `assets/`，先处理重名并修正导入，在原 `app.json` 的 `pages` 追加 `pages/coach/index`。保留原 `agent.json`、`.aix/agent-id`、路由和许可证。
3. 只在页面就绪且可见时启动。隐藏时停止自己的回调或调用 `hide()`，卸载时 `dispose()`，异步返回后重查页面是否还有效。使用[可复制代码](../skills/aiui-mono3d/references/engine.md)核对输入和错误处理。

## 架构、API 与宿主

- [公开入口](../package.json)的 `aiui-mono3d/scene` 提供 `defineScene` 与 `createMono3DPlayer`，仅接受一个角色层，`mount` 提供绘制适配器。`aiui-mono3d/misa-gym` 提供 `createGym`。加载资源时让 JS、Wasm、`AssetLoader` 清单与动作来自同一套构建。
- `aiui-mono3d/stage` 的 `defineStage`、`createStage` 支持图层和触发器。复用 [双人训练](../examples/stage-lab/training.js) 或 [菜单](../examples/stage-lab/menu.js) 的数据和[接线](../skills/aiui-mono3d/references/pages.md#stage)。传给适配器的函数独立于场景数据。
- [宿主矩阵](HOST-COMPATIBILITY.md)说明浏览器的自动呈现、Ink 可选的 `flush` 和可取消的时钟。`SceneCamera` 默认 `fixed`，桌面可用 `simulate`，获得授权后才启用 `head`。3DoF 只测原地旋转。`GazeController` 依据头向停留，不测眼动或位置。漂移时调用 `recenter()`，失去有效姿态时保留固定视角、手动输入。

## 迁移与回退

已有 `bindCube` 和 `createGym` 调用仍可使用。只需多层或触发器时再切 Stage。核对[兼容边界](COMPATIBILITY.md)，跟随实际源码的 `characterABI`、清单 `format` 和精确的资产 `version`。保留整套上一版文件供回退。0.x 弃用期限仍属提案，未作发布承诺。见[构建、检查与回退](RELEASE.md)。
