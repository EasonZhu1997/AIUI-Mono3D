# Mono3D 单角色离线场景编辑器

在仓库根目录用 Node 22 或 24 生成一个新文件。双击 HTML 即可使用，全程无需服务器。默认暂停在源行 0，CPU 画布为 480 × 352。

```sh
node examples/scene-editor/build.mjs ./scene-editor.html
node --test --test-concurrency=1 tools/authoring/*.test.mjs examples/scene-editor/editor.test.mjs
```

- 从原装、松风、训练拳套中选择角色造型。动作可选慢跑、拳击、跳绳和二十四式太极拳。拖动固定视角滑杆旋转，方向键可按 1° 调整。换角色和换档保留源行，切换动作从第一行开始。
- 播放时两幅图共用运动馆提交的世界姿态和旋转角。拖动时间轴暂停定位，方向键逐帧移动。“下一标记”跳到下一处，末尾回到第一处。金色刻度按源行定位。拳击、脚步和跳绳是示例作者标注，太极取自仓内每式起点。显示最近一个标记，无音频。播放游标见 [动作标记](../../tools/authoring/README.md)。
- CPU 用 `createMono3DPlayer` 挂载原 `createGym`，包含实际场馆和绳索。标准与高清档分别加载 1× 与 2× 的原装 Wasm，高清实际栅格为 960 × 704。页面按可用宽度缩放显示。帧率数字是源 fps。移动端上下排列。
- **预览与运行时 CPU 光栅存在差异**。旧 `examples/characters/preview.js` 是只接受 misa-v4 和 monkey-v3 的自执行包，没有开放 Gym 的角色或场景接口。此例直接复用该包的 [Three.js 描边源码](../characters/monkey-v3/comic.js)，读取 ABI 1 真实网格，按运动馆同一帧显示角色。桌面侧固定 480 × 352 正交投影，省略场馆和绳索，验收以 CPU 画布为准。
- 构建器只读取项目已有的 Three.js 0.164.1 本机依赖或 npm 本地内容缓存。缓存路径遵循 `npm_config_cache`，默认 `~/.npm`，以 `tools/glb/package-lock.json` 做 SHA-512 校验，再用本机 tar 只读提取 three.cjs 并检查 SHA-256。无本地副本、指定 `--cpu-only` 或浏览器无 WebGL 2 时，CPU 画布、编辑与导出可独立使用。无 CDN、在线加载或宿主传感器。HTML 含项目、Three.js 许可和[松风演示素材限制](../characters/misa-taichi/ASSETS.md)，仅作本项目本地演示。

## JSON 和接线

“导出 JSON”保存下列结构。旧 `defineScene` 只支持单层角色与动作、相机和热点。档位是独立装载参数，未塞入 JSON。导入保留当前 CPU 档位并从第一行暂停。此编辑器只接受本地目录中已知的角色与动作、固定视角和空热点，文件上限 16 KiB。未知字段、外部资源、脚本、多层及头动模式都会拒绝，保留上一次有效画面。

```json
{"camera":{"mode":"fixed","yaw":45},"layers":[{"asset":"boxing","clip":"boxing"}],"hotspots":[]}
```

原有应用可直接按 [运动馆示例](../misa-gym/README.md) 配置本地 `meta`、`read` 与对应尺寸画布，再使用下列代码。

```js
import {createMono3DPlayer,defineScene} from './lib/scene.js'
import {createGym} from './examples/characters/misa-gym/gym.js'

const scene=defineScene(JSON.parse(text))
const player=createMono3DPlayer(ctx,{scene,
  mount:(surface,options)=>createGym(surface,{...options,meta,read})})
await player.show()
// 离开时 await player.dispose()
```

接入无需更改 `lib`、默认示例、AIX 或公共入口。主集成若需要，可把首段的生成和测试命令挂到独立开发脚本。依赖前置烘焙提交中的 `markers.js`，不会向浏览器打包 IK。回退编辑器提交即可移除页面，保留烘焙和事件。若只撤销烘焙算法而保留页面，保留 `markers.js` 及其测试即可。

## 手工复测

1. 浏览器断网双击打开。切换到拳套、拳击，跳到 F18，再从 0° 转到 45°，两幅画面应同步变化。
2. 选择高清 2×，确认 CPU 尺寸变为 960 × 704，姿态保持。导出后改成原装、跳绳，播放再暂停。
3. 导入保存的文件，检查拳套、拳击、45°、F0 和当前档位。重新导出应得到相同 JSON。
4. 尝试未知动作、第二层、顶层 `scale` 或损坏的 JSON，确认错误提示，画面和再导出内容保持。禁用 WebGL 2 后重新打开，验证 CPU 回退和导出。
