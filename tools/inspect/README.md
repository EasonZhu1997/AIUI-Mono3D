# 离线动作检查

使用 Node.js 22 或 24，从仓库根目录运行。无需安装依赖。每次指定一个新目录。

```sh
node tools/inspect/run.mjs ../inspect-rig
node tools/inspect/run.mjs ../inspect-misa --misa
node tools/inspect/run.mjs ../inspect-local ../session.json
node --test tools/inspect/*.test.mjs
```

第一条命令生成原创探头摆动样例。原版探头在 F18 穿过目标，候选版增加了支架间距，两者正视投影仍重叠。第二条按需读取本仓库的 Misa 360 和 eye-v3，比较 8 个动作的手部、脸和镜框。第三条只读取显式传入的本地 JSON。检测仅在构建报告时执行，播放器与实时内核保持原样。

双击输出的 `index.html`。可切换中、英、日、法四语，用左右键逐帧、空格播放，选部位对和事件类别，用上下箭头按钮定位匹配帧。点选记录切到建议视角，勾选局部放大查看交线。橙色和青色表示两侧部件，黄线透过物体显示交线或位移。两列使用相同构图和时刻，跨版本的部件高亮按名称匹配。默认只列错误和警告，切到全部记录可查看正常遮挡。播放按时间取帧，机器繁忙时画面可能跳帧，检测仍逐帧执行。

## 从应用接入

```js
import {inspectMotion, inspectionCSV} from './lib/inspection.js'
import {transform} from './lib/matrix.js'
import {writeReview} from './tools/inspect/review.mjs'

const parts = [
  {name:'panel', slot:0, points:[[-1,-1,0],[1,-1,0],[0,1,0]], indices:[0,1,2]},
  {name:'probe', slot:1, points:[[0,0,-1],[0,0,1],[0,2,-1]], indices:[0,1,2]}
]
const pose = z => [...transform(), ...transform(0,0,z)]
const frames = [pose(2), pose(0), pose(2)]
const options = {
  groups:{tool:['probe']}, pairs:[{a:'tool',b:'panel'}],
  views:[0,45,-45,90], maxStep:2.1, bounds:[[-3,-3,-3],[3,3,3]]
}
const report = inspectMotion({action:'Press', fps:24, frames, parts}, options)
console.log(report.counts, inspectionCSV(report))

const session = {
  models:[{name:'A',parts},{name:'B',parts}],
  clips:[{action:'Press',fps:24,tracks:[frames,[pose(2),pose(1.5),pose(2)]]}],
  options, focus:{action:'Press',frame:1,view:45}
}
writeReview('../inspect-press', session)
```

把上例的 `JSON.stringify(session)` 保存到本机即可作为命令行输入。构建工具还导出 `analyzeReview(session)` 和 `reviewHTML(session)`，分别返回报告数组和完整 HTML。可将生成页放在本地应用目录中，以链接或 iframe 打开。例如：

```html
<iframe src="./inspect-press/index.html?lang=fr&amp;action=Press&amp;frame=1&amp;view=45&amp;second=0&amp;zoom=1&amp;pair=0&amp;kind=intersection"
        title="Mono3D" width="100%" height="820"></iframe>
```

- `parts` 用唯一名称、局部坐标和组内三角形索引。每个部件绑定一个槽。亮度 `tone` 可省略。用 `unpackGroups(groups, {names, slots})` 读取现有的 `[槽号,亮度,交错顶点,组内索引]`，位置取 `x,nx,y,ny,z,nz` 的偶数项除以 16000。可选的 `slots[源槽]` 指定轨道槽，`names[组号]` 默认是 g0、g1 等。
- 每帧是一维数值数组或 TypedArray，按槽依次排放行主序 3 × 4 世界矩阵。按 `start + frame / fps` 计算秒数，默认从 0 起。帧、面、部件索引与规则编号从 0 起。`loop:true` 才比较尾帧和首帧。
- 每组场景支持一或两个模型。每个动作提供一条共享轨道或两条同频同长度轨道。不会自动重采样。拓扑不同的模型可用各自的 `models[i].groups` 覆盖通用的 `options.groups`，让同一对规则对应不同部件。动作名、模型名各自唯一。
- `options.pairs` 用部件名或分组名指定两侧，同名可查组内或单部件自交。只检查列出的组合。省略时仍检查数值和动作连续性。组成员为部件名。可用 `occlusion:false` 跳过投影诊断。
- 查询参数与 URL 片段均支持 `lang`、`action`、`frame`、`view`、`second`、`zoom`、`pair` 和 `kind`。视角是绕 Y 轴旋转的角度，默认 0、45、−45、90，正面相机在 +Z 方向。

## 结果口径

`report.json` 按动作、版本排列，含规则、实际覆盖、跳过的帧、事件和各类帧数。`report.csv` 每行一条事件。页面可直接导出两者。按动作、版本和帧号去重统计受影响帧数，同帧可命中多条规则。程序发现问题仍会生成报告，自动化应检查 `events`、`skipped` 和实际规则范围。

| 事件 | 依据 |
| --- | --- |
| `intersection` | 世界坐标包围盒粗筛后求两三角形与对方平面的截线。双方都严格跨面，重叠线段长于 `minLength`（默认 0.00002）才计入。每帧每个具体部件对的同类事件保留最长交线、面号和命中对数 `count`。建议视角取投影线段最长者。 |
| `suspect` | 短交线或共面面积重叠，留给人工复核。平面距离容差 `epsilon` 默认 1e-8。距离和长度使用模型单位。 |
| `touch`、`allowed`、`adjacent` | 点或边接触。规则中 `allowContact:true` 只豁免接触。共享顶点索引的邻面单列。跨组接缝需显式声明同名 `weld`，并满足同槽且存在相同位置的顶点。 |
| `occlusion` | 该规则本帧无空间接触或相交时，逐视角裁剪真实投影三角形。在重叠区域采样，比较两个部件各自最前方表面深度，每视角保留一个样本。只说明该对部件的前后关系，其他部件仍可能遮挡它们。 |
| `invalid`、`degenerate`、`bounds` | 帧矩阵长度错误、非有限数值或世界坐标溢出会跳过此帧并断开连续性。指定部件对中的退化面单列，其余面继续检测。`bounds` 是可选的世界坐标上下限，每部件每帧记录首个越界顶点。模型的非法索引、坏顶点或不存在的组会在检查前报错。 |
| `repeat`、`jump`、`seam` | 比较所有可见或被挡住的顶点，取最大空间位移。连续帧不超过 `repeatTolerance`（默认 0）记重复，超过 `maxStep`（默认 0.25）记跳变。循环端点超过 `maxSeam`（默认等于 `maxStep`）记接缝。按模型尺度和帧率设定阈值，停顿和有意切换需人工判断。 |

本工具检查离散帧的三角形表面。完全套在内部且表面不相交的封闭体、帧间扫掠、衣缝像素漏底和设备实际可见性均未覆盖。视图用双面正交深度缓冲，便于定位，设备透视、背面剔除及实际帧率另测。

程序按仓库 [MIT 许可](../../LICENSE) 提供。离线页内嵌输入几何和姿态，报告包含部件名及空间信息。私有输入、输出和截图应留在本机。外发前分别确认角色、动作和品牌使用权。停用时移除调用及页面链接即可。
