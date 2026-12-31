# 原生三维组件对照（AIUI 0.22）

示例：`node examples/native-3d/build.mjs <新目录> [zh|en]`，`engine >=0.22.0`。页面用 `<box>` 重做立方体，用 `<model>` 加载 `examples/characters/misa-360/Misa.glb`，滑动或点按切换。

## Misa 资源合规检查

命令：`node tools/glb-audit.mjs <文件.glb>`。规则来自 [三维模型](https://open.rokid.com/aiui/components/media-components/model?version=latest&lang=zh-CN)：自包含 glTF 2.0、常用不透明材质、节点平移/旋转/缩放动画与蒙皮、STEP 或 LINEAR、无变形目标、无三次样条。

| 文件 | 大小 | 三角形 | 蒙皮 | 变形目标 | 三次样条 | 外部 URI | 材质/贴图 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| misa-360/Misa.glb | 1.22 MB | 1000 | 27 关节 | 无 | 无（444 条 LINEAR） | 无 | 1 材质，0 贴图 | 通过 |
| misa-4062/Misa.glb | 2.34 MB | 4062 | 无（26 网格，节点动画） | 无 | 无 | 无 | 1 材质 | 通过 |
| misa-eye-v3/Misa-eye-v3.glb | 1.22 MB | 1000 | 27 关节 | 无 | 无 | 无 | 1 材质 | 通过 |
| misa-taichi/Misa-TaiChi.glb | 5.14 MB | 1000 | 27 关节 | 无 | 无 | 无 | 1 材质 | 通过，体积大 |
| misa-v4/Misa_Green.glb | 0.37 MB | 3660 | 无（63 网格） | 无 | 无 | 无 | 63 材质，7 贴图（116 KB） | 通过 |
| misa-v4/Misa_Retro.glb | 0.43 MB | 3660 | 无 | 无 | 无 | 无 | 63 材质，7 贴图 | 通过 |

没有不满足文档的地方。逐项说明：

- **变形目标**：无。**三次样条**：无，所有动画采样器都是 LINEAR。
- **未被文档确认的点（桌面 SDK 已看到的，真机仍待查）**：
  - Misa-360 的顶点色 `COLOR_0`（绿色强度）和材质 `Rokid Green`（只有 roughness 0.82、metallic 0，无 baseColor）。文档未提顶点色。0.22.1 桌面 Web 运行时渲染出了顶点色（见截图），真机未验证。
  - 1.22 MB 的 Misa-360 和 5.14 MB 的太极包，文档没有给模型大小或面数上限，需要看真机载入时间和内存。
  - 8 个剪辑名是 `Hello`、`March`、…，`animation-name` 大小写敏感。页面用 `Hello`。
- **不是本仓库规则的部分**：这些 GLB 是为 Mono3D 的 1000 面烘焙流程导出的。原生组件没有 Mono3D 的 40 Hz 序列和 `COLOR_0` 单绿量化，外观由运行时灯光决定。

## 画面对比（0.22.1 桌面 Web 运行时，非真机）

截图：[Mono3D 立方体](aiui022/mono3d-cube-web022.png)、[原生 box](aiui022/native-box-web022.png)、[原生 model](aiui022/native-model-misa-web022.png)。桌面是彩色屏，真机是单绿显示，只能比较明暗和形状。

| 项 | Mono3D 立方体 | 原生 `<box>` |
| --- | --- | --- |
| 色彩 | 每个面一个固定绿度（222、132、155、101、255、80），与光无关 | 一个底色，面的明暗来自 `-ink-scene-light-*`，我设了 0.5 环境光和 1.2 平行光 |
| 投影 | 针孔透视，30° 对角视场，立方体靠近镜头时透视明显 | 截图中没有透视收敛，近似正交。真机是否一样未知 |
| 轮廓 | 默认无描边，面间靠亮度区分 | 无描边，面间靠明暗 |
| 深度 | 软件深度测试，480×352、2× 采样（抗锯齿） | 运行时深度缓冲。边缘锯齿程度桌面可见，真机待看 |
| 底色/灯光默认 | 不依赖灯光 | 未设灯光时我的首次渲染是饱和的浅薄荷色，需要调灯光 |
| 动画 | 页面脚本每帧重画 | `@keyframes` 作用于 `-ink-mesh-transform`，桌面可旋转，脚本不唤醒 |

原生 Misa（`<model>`）在桌面运行时显示了顶点色的绿色渐变、眼镜、胸前 R，和 Mono3D 的 Misa 绿色外观接近，但未做像素比较。

## 哪些交给原生，哪些留在 Mono3D

| 场景 | 建议 | 理由 |
| --- | --- | --- |
| 简单几何、静态展品、仪表式图元 | 原生 | 不占脚本和 Wasm 光栅，空间模式下由系统处理深度和遮挡 |
| 自包含 GLB 的循环播放 | 原生 | 同上，前提是真机载入和帧率达标 |
| 需要 Mono3D 的固定单绿外观、同一画面逐像素一致 | Mono3D | 原生灯光与着色不同 |
| 1000/4062 面角色的 Eye 缓存、LOD、动作序列 | Mono3D | 依赖 `SequencePlayer`、栅格缓存、动作文件，原生组件没有对应物 |
| 点选、停留确认、像素拾取（`pickFace`） | Mono3D | 原生组件只给点按命中，没有读回像素或对象 ID 的接口 |
| 软件抗锯齿、480×352 逐像素控制 | Mono3D | 同上 |
| 顶点色单绿量化、实时变形（Live Mesh） | Mono3D | 原生不支持变形目标 |

## 混合方案接口

目标：同一个页面里，原生元素和 Mono3D 画布各管各的，一个开关选路径，旧宿主退回 Mono3D。

1. **工程拆分**：`pages/native` 的 `engine` 固定 `>=0.22.0`，`pages/mono` 保持 `>=0.20.0`。`app.json` 只有一份 `engine`，所以一个包要两种宿主时，发两个 AIX，或只发 0.22 的混合包。未验证：同一包内按页面设不同 engine 是否被打包器接受。
2. **页面内选择**：模板里 `<box ink:if="{{native}}">` 与 `<canvas ink:else>`。`native` 由页面 `onCreate` 的能力探测决定：`await spaceSupport()` 不能代表 `<box>` 可用。目前没有文档化的组件探测接口，所以以引擎版本为准，即 `wx` 系统信息里的版本（待查，未在本次文档里找到）。
3. **分层**：原生组件放在 Page 里，Mono3D 画布是另一个 `<canvas>`。进入空间模式后用 `inset-back` 给不同面板不同深度。两者的遮挡由系统处理，文档称点按命中可见内容。
4. **共享状态**：一个 `SceneState {clip, yaw, paused}` 驱动两边：原生侧写 `animation-name`、`-ink-mesh-transform`（通过 `setData`），Mono3D 侧读同一对象。输入只走 `createRingInput` 的语义动作（swipe、confirm、back），两边不各自解析手势。
5. **失败回退**：`<model>` 无法加载时显示子节点。子节点里放 Mono3D 的 `<canvas>` 作为备用画面，这样 GLB 出错时自动落到 Mono3D（未验证，文档只说显示子节点）。

这套设计没有代码实现，只实现了单页原生示例。
