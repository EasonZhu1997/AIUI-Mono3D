# 双骨骼烘焙与动作标记

在仓库根目录使用 Node 22 或 24。给示例一个新目录，双击其中的 `index.html` 可用原有同帧审阅器查看抬手前后，初始定位到 F37。目录内有标准 `motion.wasm`、单轨索引及标记 `motion.json` 和原检查器的几何报告。示例只读仓内 eye-v3 的 Hello 动作。

```sh
node --test --test-concurrency=1 tools/authoring/*.test.mjs
node tools/authoring/wave.mjs ./hello-check
node tools/authoring/compare.mjs
```

`compare.mjs` 对同一角色、同一行、同一视角交替先画原版与烘焙版。每组预热 20 对后取 150 对样本，只计角色 CPU 画帧耗时。输出毫秒、变化帧数、F37 变化像素和原始动作字节摘要。视角为 0°、45°、90°、180°，1× 和 2× 各对自己的原版。桌面耗时受并发负载影响。

## 接入自己的构建

```js
import {bakeMotion} from './tools/authoring/bake.mjs'
import {packMotions} from './tools/character.mjs'
import {eventsBetween} from './tools/authoring/markers.js'

const track=bakeMotion({id:'reach',count:frames.length,fps:60,poseKey:i=>frames[i],
  constraints:(row,ms)=>[{chain:'arm.R',target:[-.55,1.54,.12],
    weight:Math.max(0,1-Math.abs(row-37)/15)}],
  events:[{row:37,id:'wave.R'}]})
const {bytes,records}=packMotions([track])
const hits=[...eventsBetween(track.markers,null,620)]
```

- `poseKey(row,timeMs)` 每源行只取样一次，行号从 0 开始。可返回按 `misaSlots` 排的 27 个行主序 3×4 世界矩阵，或完整的 28 槽扁平数组。前者展开时给 17 号空槽补单位阵，后者保留原槽。输出每帧 1,344 字节小端 Float32，沿用角色 ABI 1，原数组不变。无约束或权重 0 的原生帧逐字节保留。
- `constraints(row,timeMs)` 返回数组，每条链每帧至多出现一次。角色自身的 `arm.R`、`arm.L`、`leg.R`、`leg.L` 分别控制腕和踝。目标 `target`、可选弯曲提示点 `pole` 都是米制世界坐标，权重 0 到 1 在求解前插值。目标超出两骨可达球壳时取最近边界。连续约束选择与上帧弯曲方向最接近的一侧，避免提示点穿过轴线引起肘膝翻转。需要主动换侧时，留一行零权重或不加约束以重置。零长骨、无效矩阵、非有限数值会中止构建。按每帧原骨长求解，手掌和手指随前臂、脚随小腿刚性转动。关节生理限位、避碰、跨片段融合均需另审。
- `packMotions` 只打包姿态。标记单独保存为 `track.markers`，反序列化后用 `markClip(data,data.events)` 重建和校验，以源行计算时间。播放端如需静默反馈，按同一动作**未取模**的源时间调用 `eventsBetween(markers,previousMs,currentMs)`。首次传 `null` 包含零帧，此后左开右闭，暂停保持游标，跳转自行重设游标，换片重建。每个命中含 `id,row,timeMs,cycle,atMs`，其中 `atMs` 是跨圈绝对源时间。事件来自作者标注，非传感器识别。
- 读取示例可用 `new WebAssembly.Module(bytes)` 和 `new WebAssembly.Instance(module).exports.memory.buffer` 打开本地受信构建。用 `new Float32Array(buffer,records[0].offset+1344*row,336)` 即可传给 `loadCharacter(...)` 返回的 `actor.frame`。加载外部数据时不要执行外部 Wasm。对原版已有动作的替换需用现有构建链重建清单、版本与摘要。
- 无需修改公共入口、CI、AIX 或加载器。只在需要时把上面的测试加入开发检查。移除本目录或回退本特性提交即可撤销，依赖标记模块的独立示例一并移除。
