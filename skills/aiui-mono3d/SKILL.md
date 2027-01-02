---
name: aiui-mono3d
description: 为 Rokid AIUI 单绿眼镜接入 Mono3D 角色和 Canvas 三维场景。适用于 480×352 角色画风选择、运动教练与吉祥物动画、.ink 开发、离线预览、线段或 Wasm 网格选型和录屏帧率核验。Use for Rokid AIUI Mono3D character integration and rendering.
license: MIT
---

# AIUI Mono3D

**简体中文** · [English](SKILL.en.md) · [日本語](SKILL.ja.md) · [Français](SKILL.fr.md)

原生项目需完整仓库，独立技能继续生成原有 Canvas 页。 `node tools/create-starters.mjs ./native zh --projects --renderer=auto` · [迁移矩阵](../../docs/NATIVE-INK.md)

## 选择入口

- 只有技能目录时，用下方 `scripts/create.mjs`。界面支持 `--lang zh`（默认）或 `--lang fr`。已有页面先用 [check-page.mjs](scripts/check-page.mjs) 核对画布，再看[静态角色](references/pages.md#static)和 [Ink 生命周期](references/pages.md#ink)。
- 有完整仓库时，从根目录运行 `node tools/create-starters.mjs ./starters zh --projects`，再运行 `node tools/check-starter-projects.mjs ./starters/projects`。可复制 [Cube 空间导览](references/pages.md#cube)、[Gym 教练](references/pages.md#gym)和 [Stage 训练或菜单](references/pages.md#stage)。见[引擎说明](references/engine.md)和[项目接入](../../docs/INTEGRATION.md)。
- 用[三个交互模板](references/interaction-lab.md)试做教练、空间导览和菜单。示例在本地模拟头部朝向，导出的纯 JSON 只含配置，不含素材。

先分清用户想看画风、把角色接进已有页面，还是接入其他三维场景。只看效果就交付离线预览。接入工程时先找现有画布、页面生命周期、帧回调和构建命令，沿用已有入口和交互。不要为预览改应用身份、部署服务或操作眼镜。

仓库[首页](../../index.html)是运动馆。独立太极页用 `npm run preview:taichi -- ../Misa-TaiChi.html zh`，Ink 工程用 `npm run demo:taichi -- ../Misa-TaiChi-zh zh`。另见[资源使用范围](../../examples/characters/misa-taichi/ASSETS.md)。

需要旋转看背面、俯仰观察、逐帧对照或导出可动 GLB 时，请用 [Misa 360](../../examples/characters/misa-360/README.md)。在当前仓库根目录执行 `npm run preview:misa-360 -- ../Misa-360.html` 或 `npm run demo:misa-360 -- ../misa-360-zh zh`。这套 1,000 面模型有 27 个关节，性能需要单独实测。

## 角色与预览

| 角色 | 参数 | 适合的场景 |
| --- | --- | --- |
| Misa | `misa` | 眼镜和短须，正面带练、抬膝示范 |
| 小猴子 | `monkey` | 突出的圆耳和浅色脸盘，趣味陪练 |
| 太空伙伴 | `space` | 亮色头盔和深色面罩，科幻引导 |
| 天翼 | `tianyi` | 偏分头发和短线表情，剧情提示 |

用户没指定角色时默认 Misa。四款共享 17 个三维关节点和原地跑动作。若要求深蹲、拉伸等新动作，修改生成副本的 `pose`，按时间驱动关节，检查支撑脚和重心。切换画风只改造型。

把 `<skill>` 替换为本文件的所在目录，路径相对当前项目解析。使用 Node.js 22 或 24，不用安装依赖。选择一个父目录已存在、目标尚不存在的临时路径。生成器拒绝覆盖已有目录。

```sh
node "<skill>/scripts/create.mjs" ./mono3d-demo --style misa
node "<skill>/scripts/check-page.mjs" ./mono3d-demo/app/pages/index/index.ink stage
```

- 打开 `mono3d-demo/preview.html`。可离线切换角色、暂停定格、调整视角和复制接入代码。交付时给出可直接打开的文件链接。
- `mono3d-demo/app` 是单独的 AIUI 示例工程，轻点或按 Enter 切换造型。新生成的调试 ID 仅供此示例使用。
- `mono3d-demo/mono3d-runner.js` 是独立 ES 模块。复用时附上 `LICENSE`，不用打包预览页或整个技能。

## 接入现有页面

将模块复制到项目合适的位置，调整下方相对路径。初始化一次，每帧在背景之后、HUD 之前调用。沿用项目的单一动画循环。

```js
import { createRunner } from './mono3d-runner.js'

const runner = createRunner(ctx, 'misa')
function drawActor(elapsedMs) {
  runner.draw(elapsedMs / 1000)
}
function changeActor(style) {
  runner.setStyle(style)
}
```

- `draw(seconds, yawRadians = 0)` 接收经过的秒数，第二个参数是叠加在自然转身上的水平视角偏移。建议先在 ±18° 内观察。角色采用近似前后遮挡，适合正面和小角度侧视。
- 模块不清屏、不提交画布、不启动计时器。由宿主每帧清一次，完成所有图层后按需调用一次 `ctx.flush()`。尺寸不同时保持 480 × 352 的宽高比。需要挪动角色时在调用外成对使用 `save/restore` 和变换。
- 接入时主动告诉用户：“示例默认目标为 40 FPS，可以直接告诉我改成 30、60 或其他帧率。实际帧率取决于设备和负载。”用户指定时给创建命令追加 `--fps 60`（用目标值替换 60，支持 1–240 的整数）。生成后可修改 `app/pages/index/index.ink` 和 `preview.html` 的 `TARGET_FPS`。
- 独立页面每次显示只保留一个回调，隐藏和卸载时取消，恢复时重设上一帧时间。仅嵌入角色时复用宿主调度器，向用户说明实际配置。测自然帧率时绕过示例的目标帧率判断，直接在每次显示回调绘制。
- 需要轨道、空间圆环、实体遮挡、3DoF 或性能核对时，按需读取 [引擎接入与测量](references/engine.md)。

## 验收

确认四款能切换、动作持续推进，暂停后姿势固定，返回重进不会加速。至少查看一次抬膝、手臂过胸与侧身。已有项目同时检查背景、文字和原操作。

有本地 AIX CLI 时可用 `aix check ./mono3d-demo/app` 检查工程。需要封装时见[本地指南](../../docs/RELEASE.md)。接入已有项目时改用其构建与验证路径。

说明实际验证的环境、文件与未覆盖项。浏览器预览、模拟器和 RG 实机分别记录。历史成绩只适用于当时的单人测试页，不能承诺接入后稳定 60 FPS。
