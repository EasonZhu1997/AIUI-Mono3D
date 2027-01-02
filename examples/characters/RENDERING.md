# Misa 360 与 eye-v3 的渲染选项 · 0.15.2

[太极与全部四语示例](misa-taichi/README.md) · [历史示例包 v0.15.1](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.1/Misa-360-v0.15.1.zip) · [原版 Misa 360](misa-360/README.md) · [Misa eye-v3](misa-eye-v3/README.md) · [MIT](../../LICENSE)

解压后双击 `Misa-360.html` 或 `Misa-eye-v3.html`。两份网页都用原版 Wasm，可以断网拖动、切换八组动作、按空格暂停、用左右键逐帧查看。要试双缓冲或原画缓存，请在 AIUI 模拟器里打开对应语言的 AIX。两款角色均有 1,000 个三角面，Misa 360 有 931 个顶点，eye-v3 有 869 个分组顶点。模型、动作、光照、分辨率和原始下载文件中的 GLB、Wasm 均保留。

## 选用与回退

使用 Node.js 22 或 24，从仓库根目录运行。每次指定新目录。原来的命令省略最后一个参数时仍选择 `stock`。生成器支持 `zh`、`en`、`ja`、`fr`。生成示例无需安装依赖。以下打包和实播命令使用 AIX CLI 1.0.0。

```sh
npm run demo:misa-360 -- ../original zh
npm run demo:misa-360 -- ../reuse zh reuse
npm run demo:misa-360 -- ../double zh buffered
npm run demo:misa-eye-v3 -- ../eye-original zh stock
npm run demo:misa-eye-v3 -- ../eye-r2 zh r2
aix check ../eye-r2
aix pack ../eye-r2 -o ../eye-r2-zh.aix
aix preview ../eye-r2-zh.aix
```

| 选项 | 适用画面 | 行为与回退 |
| --- | --- | --- |
| `stock` | 两款模型 | 原版 Wasm，单画布。滑动切换 45°，轻点切换自动旋转，每 6 秒切换动作。 |
| `reuse` | 两款模型 | 仅当动作采样行、相机、缩放、绘制位置、尺寸和上下文相同时复用上一幅原画。画布被清空后仍会重新提交。用 `stock` 关闭。 |
| `buffered` | 两款模型 | Canvas Boost 双缓冲。Misa 360 选用 P40 内核，eye-v3 保持原始双面内核。离屏画布或复制失败时回到直接绘制。双缓冲可能增加等待和内存占用。 |
| `r2` | eye-v3 原画优化的常规入口 | 480 × 352，0.95 倍，保留自转。固定机位重复动作时缓存原画矩形。转动时默认使用预生成的精确全行核，画面和调度不变。加 `--stock-kernel` 可恢复原 R2 核。 |
| `r2 --smooth-turn` | [流畅转向](misa-eye-v3/TURN.md)，默认关闭 | 直接呈现，可自动切换半行。全行和半行都不额外限帧，CPU 占用可能上升。加 `--turn-hz=30` 可恢复原来的转向上限。持续慢帧时会隔行绘制，细线可能断续或变粗。耗时持续回落后可在转向中恢复全行，停转或暂停立即恢复。加 `--no-half-rows` 可保持全行。 |
| `r2-zoom`、`b` | 仅 eye-v3，成对比较 | 都从正面挥手开始，1.025 倍，初始机位固定。B 默认关闭，只有明确选择 `b` 才加载 B 表。退回 `r2-zoom` 后机位与调度不变。 |
| `timed`、`adaptive`、`performance` | 仅 eye-v3，R2 调度示例 | `timed` 沿用 44 Hz，`adaptive` 启用 40 Hz 自适应和原复用规则，`performance` 按同步工作量分档并启用长期保护、8 MiB 缓存和低命中处理。 |

低端宿主建议从 `hz:30, warmMs:0` 开始，转向时保持实时绘制。具体频率、同步占用估算与预热策略见[每档同步工作预算](misa-eye-v3/PLAYBACK.md#每档同步工作预算)。用[负载重放](../../docs/PERFORMANCE.md)比较降档前后的提交数和换姿数。

模拟器支持对应按键时，P 暂停或恢复，方向键转动，Enter 切换自转。使用独立 Wasm 实例和独占画布。`Misa360.paint()` 的调用参数保持不变。直接使用 JS 时可通过 `actor.configure({reuse:true})` 开启复用，`actor.invalidate()` 清空状态，`actor.configure()` 恢复默认。`frame()` 返回可变视图。外部改写模型、光照或共享内存后应换回原版并重建实例。裁剪后的提交只适合渲染器独占的画布。

## Misa Light

[Gym](misa-gym/README.md) 和 [eye-v3 R2](misa-eye-v3/README.md) 可在生成时指定光影。先按[四语指南](README.md)准备 `misa-live` 锁定的 AssemblyScript 0.27.31。每次使用新目录，首次绘制即可看到所选效果。

```sh
npm run demo:gym -- ../gym-light zh --light=enhanced
npm run demo:misa-eye-v3 -- ../eye-light zh r2 --light=enhanced
npm run demo:misa-eye-v3 -- ../eye-left zh r2 --light=dual,left,outline=120,contact --smooth-turn
aix check ../eye-light
aix pack ../eye-light -o ../eye-light.aix
npm run test:shading
```

- `enhanced` 等于 `dual,outline,contact`。只写需要的项。单独用 `key` 更换主光，`fill` 给原光加弱补光，`dual` 同时启用，加 `left` 左右翻转。
- `outline=1` 到 `outline=255` 选择调色板亮度，简写 `outline` 为 160。仅描近侧约一像素，头部最高 84，避开眼部暗线。半行模式沿用隔行复制，细线可能变粗。
- `contact` 用公开 Misa 骨架的两只鞋估计地面接触，鞋底从 2 cm 抬到 4.7 cm 逐渐熄灭。只画在空白处，不改逆深度。场景线和跳绳仍按深度绘制。该效果不检测真实地面。
- 省略参数或用 `--light=original` 可恢复原有构建。R2 默认仍用 `r2-turn.wasm`。恢复更早的 `r2.wasm` 用 `--stock-kernel`，不与增强或流畅转向合用。光影不会自动开启半行或改变帧率策略，额外开销须在目标设备上复测。

### 运行时切换 · Runtime controls

仅带光影的构建支持切换。用播放器的接口清除旧画面和缓存。模式由应用持有，重建播放器后按需重设。下列调用分别对应各个入口。

```js
import {misaLight} from 'aiui-mono3d/misa-light'

const mode = misaLight('dual,outline=120,contact')
gym.setLighting(mode)                 // createGym
eye.setLighting(misaLight('original')) // createEyePlayback
actor.frame(pose, view, {lighting: mode}) // loadCharacter, one frame
```

生成的 Ink 中可直接传预先算好的整数，原画为 `0`，增强为 `2976`。Gym 调用 `this.gym.setLighting(0)`。R2 页面先调用 `this.actor.setLighting(0)`，再调用 `this.loop.invalidate()`。请勿绕过播放器直接写 Wasm 状态。R2 的原画混合器 `blendWasm` 不支持增强构建。

自定义构建可用 `await createLitPacker(mode, scale)`（从 `aiui-mono3d/character/build` 导入，Gym 的 `scale` 为 1 或 2）或 `await buildTurn('r2', {shortSpans:true, light:mode})`（见 [turn-build.mjs](misa-eye-v3/turn-build.mjs)）。构建时传 `0` 可得到初始原画、运行时可切换的模块。发行质量工具按名称校验预编译字节，R2 使用 `fastR2:true`，手写 `kernel:'r2'`、R2-zoom 和 timed 仍使用原核。增强包直接使用自己的模块。

## 复现 B 的遮挡筛选

```sh
npm run demo:misa-eye-v3 -- ../eye-control zh r2-zoom
npm run demo:misa-eye-v3 -- ../eye-b zh b
aix pack ../eye-control -o ../eye-control.aix
aix pack ../eye-b -o ../eye-b.aix
aix preview ../eye-control.aix
aix preview ../eye-b.aix
npm run check:occlusion -- --bench
```

分别打开两个 AIX 看正面挥手。向右切两次，到 90° 侧面，约第 36 秒进入第七个动作慢跑。命令行对照还覆盖连续转向。`--bench` 会在颜色、深度核验通过后，交替运行十对无缓存绘制，输出每对的平均微秒数。结果只含本地 Node Wasm 绘制，排除了画布提交和宿主调度。

- **观马和相同画面复用**来自第一轮观马与静止画面对照。`npm run demo` 把 [打包内核](../../assets/mono3d.wasm) 同步到 `demo.html`，避免旧内核初始化覆盖共享场景第 10000–10023 字节。相同画面复用适合静止机位和相同姿势，连续转动时不预期持续命中。
- **P40** 来自原版 Misa 360 双缓冲试验。保留前后面判定、逐像素深度和单精度运算顺序，按连续像素展开扫描。交替画布可共享上传缓冲，宿主拒绝跨画布数据时重新分配。展示模块沿用 [Canvas Boost](../../vendor/canvas-boost/LICENSE)。
- **R2** 来自 eye-v3 的原画试验。俯仰角不为零、倍率不受支持或画布尺寸改变时，跳过遮挡表。水平视角按预设机位或 32 个扇区筛选三角面，仍按原顺序双面绘制。缓存仅保留当前动作和相机下绘出的原尺寸像素，单实例像素预算 32 MiB，不含画布、Wasm 和宿主开销。长达 300 行的第八个动作始终实时绘制。隐藏、切换机位、动作或画布会清空复用状态。
- **B** 移植自 R6 的未命中绘制实验，沿用 R2 调度。把原实验的输入换成 R2 的保守扇区表，直接从公开网格与动作重建。固定视角依据每个像素通过深度测试的面编号，转向依据浮点区间和深度界限。每三行取并集，与 R2 候选面相交。只有 480 × 352、俯仰为零、1.025 倍的正面挥手、正侧慢跑和邻近侧面慢跑（正弦为正且余弦绝对值不超过 0.21）会额外筛选。其余视角沿用 R2。该实验未纳入 R6 调度修正。

## 从源码复验

下列完整构建在标签源码根目录运行。模型编译器和 GLB 依赖由仓库锁文件固定。常规使用直接读取随源码分发的表。重建表需 C++17、POSIX 线程和小端环境，可设置 `CXX`，默认使用 `clang++`，运行需要数分钟。`--check` 逐字节比对，去掉它可写入生成物。

```sh
npm ci --ignore-scripts --prefix tools/glb
npm ci --ignore-scripts --prefix examples/characters/misa-live
node examples/characters/misa-360/build.mjs --check
npm run build:misa-eye-v3 -- --check
npm run build:misa-masks -- --check
npm run build:misa-render -- --check
npm test
npm run test:glb
npm run test:misa-360
npm run test:misa-eye-v3
MONO3D_ALL=1 npm run test:misa-render
npm run check:occlusion
```

完整渲染对照按样本逐字节比较 RGBA 和深度。P40 覆盖 22,774 组，eye-v3 两个优化内核各覆盖 55,800 组。B 专项另有 55,100 组，包含转向边界与回退。不同集合有重合。模拟器与离线抽样无法证明任意连续角度的等价性。此次未操作眼镜，尚未验证设备帧率、CPU、功耗、佩戴或长帧表现。

**English** · Open either HTML file offline. Use `stock` to restore the original renderer, `reuse` for identical frames or `buffered` for double buffering. For eye-v3, `r2` uses a prebuilt full-row kernel at native resolution. Add `--stock-kernel` to restore the original R2 kernel. Compare `b` against `r2-zoom` at the same 1.025× zoom and timing. B is experimental and disabled by default. For smooth turns, add `--smooth-turn` to `r2`. This enables automatic alternate-row rendering and uses direct presentation without an extra frame cap, which may increase CPU use. Add `--turn-hz=30` to restore the previous cap. Sustained slow drawing can make thin lines look broken or thicker. Full detail returns after sustained recovery or immediately on stop or pause. Add `--no-half-rows` to retain full detail.

**日本語** · HTML はオフラインで開けます。`stock` で標準に戻り、`reuse` は同一フレームの再利用、`buffered` はダブルバッファを使います。eye-v3 の `r2` はビルド済みの全行描画カーネルと原寸キャッシュを使います。元の R2 カーネルに戻すには `--stock-kernel` を付けます。実験 `b` は標準で無効です。`r2-zoom` と同じ 1.025 倍で比較できます。`r2` に `--smooth-turn` を付けると1 行おきの描画に自動で切り替えられます。回転時に追加の上限を設けないため、CPU 使用率が上がることがあります。`--turn-hz=30` で従来の上限に戻せます。描画が遅い状態が続くと、細線が途切れたり太く見えたりします。描画時間が安定して短くなると回転中でも全行描画に戻り、停止や一時停止ではすぐに戻ります。常に全行を描くには `--no-half-rows` を追加します。

**Français** · Ouvrez le fichier HTML hors ligne. Revenez à `stock` pour retrouver le rendu d’origine. Utilisez `reuse` pour les images identiques, `buffered` pour le double tampon et `r2` pour le cache pleine résolution d’eye-v3. `r2` utilise un noyau précompilé qui dessine toutes les lignes. Ajoutez `--stock-kernel` pour revenir au noyau R2 d’origine. Comparez `b` à `r2-zoom` au même grossissement de 1,025×. B est désactivé par défaut. Ajoutez `--smooth-turn` à `r2` pour activer le rendu automatique d’une ligne sur deux sans plafond supplémentaire, ce qui peut augmenter la charge CPU. Ajoutez `--turn-hz=30` pour rétablir la limite précédente. Si le rendu reste lent, les traits fins peuvent paraître discontinus ou plus épais. Le rendu intégral reprend après une amélioration durable ou dès l’arrêt ou la mise en pause. Ajoutez `--no-half-rows` pour conserver toutes les lignes.
