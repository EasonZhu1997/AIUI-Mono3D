# eye-v3 连续转向对照

## 直接呈现的 R2 默认画全行

`--eye-v3 … r2` 直接读取预生成的 `r2-turn.wasm`，无需编译工具。它为八个动作启用精确短跨度，转向时还会排除能证明被遮挡的面。页面脚本、调度、帧率上限和固定机位缓存策略不变。省略配置名仍生成 `stock` 页面。`timed`、`r2-zoom` 等配置保持原样。

```sh
node tools/misa-360.mjs --eye-v3 ../eye-r2 zh r2
node tools/misa-360.mjs --eye-v3 ../eye-original-r2 zh r2 --stock-kernel
```

`--stock-kernel` 仅供直接呈现的 `r2` 使用，改读原有的 `r2.wasm`。可搭配 `--trace`、`--turn-hz` 和 `--duty-limit`。与 `--smooth-turn` 或 `--turn-kernel` 同用会报错。半行相关选项仍要求 `--smooth-turn`。

此前 RG1 常速时只有 1 页原核和 2 页未触发半行的流畅转向可比。全行绘制中位耗时从约 19.1 ms 降到约 16.5 ms（16.6、16.3 ms）。这是少量样本，RG2 和整机变慢期间的收益未测。引擎能减少绘制工作量，无法消除整机变慢的原因。

### 重建与核对

从仓库根目录运行。以下命令在本地另存一份生成物，与仓库中的文件逐字节对比。

```sh
npm ci --ignore-scripts --prefix examples/characters/misa-live
mkdir -p .gym-local
node --input-type=module -e 'import {buildTurn} from "./examples/characters/misa-eye-v3/turn-build.mjs"; import {writeFileSync} from "node:fs"; writeFileSync(".gym-local/r2-turn.wasm",(await buildTurn("r2",{half:false,shortSpans:true})).bytes)'
cmp .gym-local/r2-turn.wasm examples/characters/misa-eye-v3/r2-turn.wasm
node tools/turn-compare.mjs examples/characters/misa-eye-v3/r2.wasm examples/characters/misa-eye-v3/r2-turn.wasm full
node tools/turn-interp.mjs --rounds=5 present=examples/characters/misa-eye-v3/r2.wasm present=examples/characters/misa-eye-v3/r2-turn.wasm
```

本机 wasm3 连续转向对照使用下文的 720 帧输入，交错运行五轮。单次调用的线程 CPU 时间 P50 从 1.424 降到 1.168 ms，P95 从 1.613 降到 1.377 ms。7,312 个姿态的像素和深度逐位一致。Wasm 从 1,049,582 增至 1,119,671 字节，四语常规页和跟踪页的 `.ink` 与原版逐字节相同，最大 89,172 字节。用 AIX CLI 1.0.0 打包，八个包分别增加 28,254 至 28,260 字节。每次构建会生成独立标识，包大小可能略有波动。

## 流畅转向（直接呈现，默认关闭）

先安装构建依赖，输出目录须尚不存在。把 `zh` 换成 `en`、`ja` 或 `fr` 可生成其他语言的页面。

```sh
npm ci --ignore-scripts --prefix examples/characters/misa-live
node tools/misa-360.mjs --eye-v3 ../eye-smooth zh r2 --smooth-turn
```

`--smooth-turn` 使用完整八动作模型。全行、半行都跟随直接呈现调度，不再额外限制转向帧率。**取消上限可能提高 CPU 占用。** 要恢复此前的调度节奏，可加 `--turn-hz=30`。也可指定 10 至 40 的其他整数，不能与 `--duty-limit` 合用。上限只影响调度，不保证实际显示帧率。新版在眼镜上的帧率和 CPU 占用仍需实测。

持续慢帧时，渲染器只计算偶数行，再将每一行复制到下一行。**细线可能断续或变粗。** 转向中也能恢复全行。停转、暂停或重新显示时立即恢复全行并重置计数。固定机位沿用原缓存策略，半行画面不入缓存。投影过宽或宿主缺少清屏能力时仍画全帧。

两种模式都只计成功的实时绘制和上传，不计调度、读数更新及 flush。切换时清空样本，从下一帧起生效。

- 进入半行需要最近 16 帧中至少 14 帧超过 26 ms。26 ms 介于常态约 19–22 ms 与慢状态约 34 ms 之间。允许两帧较快的绘制，孤立的 10 帧卡顿仍不足以触发。每 40 ms 启动一帧、每帧绘制 34 ms 时，从首帧开始到判定约 0.63 秒。手动设置较低帧率上限会延长采样时间。
- 恢复全行需要半行至少停留 1.5 秒，最近 32 帧中至少 28 帧低于 15.6 ms（进入门槛的 60%）。整机变慢时，半行绘制仍可能只需约 18 ms，而全行需要约 34 ms。旧门槛 22 ms 容易误判。调低门槛能减少误切换，不会让每帧更快，也无法消除整机变慢的原因。如果半行耗时始终未达标，停转时仍会立即恢复全行。
- 若恢复全行后不到 1.5 秒就再次触发半行，说明刚才的半行耗时不能代表全行已经恢复。此时除上述条件外，最近 32 帧中还要有至少 28 帧比上次恢复时的半行中位数快至少 1 ms，才会再次尝试恢复。1 ms 用于排除耗时相同或仅有微小变化的情况。若半行速度不再变化，30 秒后取消这项额外要求，给长时间转向保留重试机会。全行保持至少 1.5 秒后再变慢，不附加此要求。

### 调整门槛或保持全行

```sh
node tools/misa-360.mjs --eye-v3 ../eye-capped zh r2 --smooth-turn --turn-hz=30
node tools/misa-360.mjs --eye-v3 ../eye-threshold zh r2 --smooth-turn --turn-threshold-ms=28
node tools/misa-360.mjs --eye-v3 ../eye-full zh r2 --smooth-turn --no-half-rows
```

`--turn-threshold-ms=T` 接受正数，只能在自动半行开启时使用。进入时比较是否大于 T，恢复时比较是否小于 `0.6 × T` 毫秒。例如设为 28 ms 时，恢复门槛为 16.8 ms。

`--smooth-turn --no-half-rows` 只编译全行路径。在限帧设置相同时，它与默认 `r2` 生成相同的脚本和 Wasm。可追加 `--trace`。

### 精确短跨度（默认 R2 和流畅转向）

选择 `--smooth-turn` 后，全行和半行都使用精确短跨度，包括 `--no-half-rows` 的全行模式。默认 `r2` 使用同一全行路径。单独使用 `--turn-kernel` 时仍编译原来的对照核。每组仍展开四个像素，写完每个像素就判断是否到达右边界。短跨度不再单独进入尾部循环，深测、插值次序和调色板不变。

对照工具可调用 `buildTurn('r2',{half:true,shortSpans:true})` 复现预设，改为 `shortSpans:false` 可同时关闭精确短跨度和新遮挡表，改为 `half:false` 可只编译全行。使用下文的 `turn-interp.mjs` 对照完整模块。另用 `node tools/turn-compare.mjs REFERENCE.wasm TRIAL.wasm full` 比对全行，末尾改为 `half` 核对半行的上传像素和深度。两个命令都使用全行参考核，分别覆盖 7,312 个姿态。

### Jog 和 Easy 的整面遮挡排除

默认 `r2` 和 `--smooth-turn` 在 0.95 倍的 Jog 和 Easy 转向中使用更细的遮挡表，全行和半行共用。只在原核已经选择移动扇区时生效，投影和面顺序都不变，仍然只在新深度严格大于已存深度时写入。固定视角、1.025 倍、其他六个动作和非零俯仰都沿用原路径。对照时传 `buildTurn('r2',{half:true,shortSpans:true,occlusion:false})`，可只关闭新表。

[生成程序](turn-occlusion.mjs) 调用 [区间证明](miss-box.cpp)，对第 900–1349 行的每个姿态分别覆盖 32 个连续角区，使用 256 细分的区间界限。只有某个面在整个角区内都无样本，或它的每个可能样本都被严格更近的样本遮住时，才能清除该位。不能证明、可能等深或接近退化的面都会保留。半行取全行中的偶数行，因此全行中不可能获胜的面在半行中也不会获胜。

每 32 个源面为一组，按各姿态在 32 个扇区的掩码差异分组压缩。Jog 和 Easy 各用一套字典，共用表项的姿态取按位并集，只会多留面。运行时再与原扇区和已有的 Jog 掩码相交。新增的 14,400 字节组号位于 `[262912,277312)`，Jog 的 220 个表项位于颜色区与动作数据之间的 `[1635840,1664000)`，Easy 的 94 个表项位于首段扇区表与投影区之间的 `[141536,153568)`。共增加 54,592 字节只读数据，内存仍为 43 页。页面脚本不变。

在仓库根目录运行 `node examples/characters/misa-eye-v3/turn-occlusion.mjs`，用 C++17 离线重算完整角区，核对全部 460,800 次查表及文件摘要。此过程耗时较长。重新编译快速核时只读取并校验 `occlusion.bin`，默认 `r2` 页面构建直接使用预生成的 Wasm。运行 `MONO3D_ALL=1 node --test tools/eye-half-turn.test.mjs` 还会检查 450 行 × 32 个扇区的全行、半行、上传与缓存写入。

用下文的 `turn-interp.mjs` 交错比较新表开启和关闭的完整模块。两组各五轮，默认 720 帧含 Jog 和 Easy，0.95 倍。表中为各组的单次线程 CPU P50，单位 ms。

| 输入 | 全行 present | 半行 turn |
| --- | ---: | ---: |
| wasm3 第一组 | 1.285 → 1.158 | 0.782 → 0.708 |
| wasm3 第二组 | 1.287 → 1.160 | 0.782 → 0.710 |
| wasm3 另测纯 Jog，五轮 | 1.219 → 1.125 | 0.745 → 0.692 |

默认输入的两组半行降幅为 9.45% 和 9.27%，V8 默认和仅 Liftoff 的全行、半行 P50 也都下降。半行仍高于 0.54 ms 的离线目标。以上仅为本机内核结果，不能推算眼镜帧率。

### 半行亮度近似（默认关闭）

`--smooth-turn --span-light` 在已触发的半行快速扫描里，取两个边交点的中点亮度，一条跨度共用同一颜色。这个独立开关默认关闭，不能和 `--no-half-rows` 合用。**开启后会让脸、头发和衣服出现色块。** 全行、过宽回退、停转和写入缓存的帧仍使用逐像素光照。

用 `node tools/turn-compare.mjs REFERENCE.wasm TRIAL.wasm light` 比对全行参考核的偶数行和候选半行。覆盖与深度必须一致，亮度按上传区覆盖像素的绿色通道（0–255）计算绝对差。在上述 7,312 个姿态中，451 个过宽姿态逐位相同，其余 132,353,454 个覆盖像素的绝对差均值为 3.34，P95 为 12，最大值为 60。

运行 `node tools/turn-light.mjs NEW_DIRECTORY`，打开输出目录中的 `index.html` 查看正面、45°、侧面的同姿态 PNG。每张图从左到右为流畅转向的精确半行、加上 `--span-light` 的半行、放大的亮度差。

### 核与离线验证

启用 `half:true` 会在普通入口之外增加 `turn`，编译时分别生成全行和半行扫描循环。每帧在入口选择一次，保留 43 页，复用原色深区前 480 × 176 个像素和上传区。全行保持原面顺序和全画幅工作面。窄画布和按深度重排面组在部分本机编译模式下增加了线程 CPU 时间，未纳入预设。

本机初版半行绘制的线程 CPU 中位耗时下降 30.86%–33.54%，未达到最初估计的 35%。分开编译两套循环后，用两个倍率和两种编译模式各交错跑 9 轮，半行降幅为 32.91%–35.62%，未触发时全行变化为 0% 至 +0.43%。原核对原核的变化为 −1.17% 至 +1.64%。这些数据来自 Jog 切片与同步模拟画布，不含产品页的检测逻辑，不能推算眼镜表现。

运行 `npm run setup:tests` 后，用 `node --test tools/eye-half-turn.test.mjs tools/eye-direct-presentation.test.mjs` 验证触发、停转和显隐。比较两个构建目录时，在下文的 `tools/turn-bench.mjs` 命令前加 `TURN_CONTROL=../turn-wasm` 指定对照组。候选核有 `turn` 时默认测触发后的连续转向成本，加 `TURN_FULL_ROWS=1` 测未触发的全行路径。用同一原核目录做两臂且加 `TURN_REPEAT=1` 可检查测量波动。

## 多动作产品页的可选配置

安装下列构建依赖后，运行 `node tools/misa-360.mjs --eye-v3 ../eye-turn ja timed --turn-kernel --turn-hz=30`。可将 ja 换成 zh、en、fr，附加 `--trace` 生成测量版。直接呈现页可用 `node tools/misa-360.mjs --eye-v3 ../eye-turn-r2 zh r2 --turn-hz=30 --turn-kernel`。仅 timed 和 r2 支持 `--turn-kernel`，它把完整 R2 模型和所有动作写到 assets/misa360.wasm。独立 Jog 对照页的切片不能替代此文件。在相同限速下对比原核时，timed 去掉 `--turn-kernel`，r2 将它替换为 `--stock-kernel`。去掉限速参数即可恢复各自的默认调度（timed 为 44 Hz，r2 跟随显示回调）。30 Hz 是转向调度上限，实际显示帧率需设备测量。

## 构建

从仓库根目录运行，目标目录须尚未创建。

```sh
npm ci --ignore-scripts --no-audit --no-fund --prefix examples/characters/misa-live
npm ci --ignore-scripts --no-audit --no-fund --prefix tools/ink-scenes
node examples/characters/misa-eye-v3/turn-build.mjs ../turn-wasm
MONO3D_ALL=1 node --test --test-concurrency=1 tools/turn-kernel.test.mjs
node --test --test-concurrency=1 tools/turn-timed.test.mjs
node tools/turn-work.mjs ../turn-wasm
```

仅生成 stock 和 r2 各自的完整模块和 `-jog.wasm`。内存仍固定为 39 和 43 页，导出名称不变。仅 R2 增加 14,528 B 的遮挡表，位于已有内存的 [248384, 262912)。它不占用上载矩形、投影点、颜色、深度或姿态区域。R2 与 B 仍要求原始只读模型和动作。融合姿态继续使用独立的 stock 实例。

`await buildTurn('r2')` 返回 `bytes` 和 `replaceJog(kernel)`，后者只接受已有工具裁出的原版 Jog。传 `{mask:false}` 可单测扫描，传 `{scan:false}` 可单测 R2 遮挡表。stock 只使用扫描。B 在固定侧跑时有尾延时风险，保留原内核。本文的 B 数据来自前期对照。B 扫描只在内存回归测试中复算，构建及生成页面的命令均拒绝该变体。构建前校验固定输入摘要，实例初始化另查表内容。

## 同壳对照页

在干净的提交上运行。末位数字是本组起始序号，追加 `--trace` 生成带阶段时刻的单独一组。同组的 B 臂指对照页，与模型名称 B 无关。页过大时 `inspectPage` 会拒绝写出，原版继续可用。

```sh
node tools/turn-page.mjs ../turn-48 r2 48 21
node tools/turn-page.mjs ../turn-44 r2 44 25
node tools/turn-page.mjs ../turn-8s4 r2 both 21
node tools/turn-page.mjs ../stock-48 stock 48 29
node tools/turn-page.mjs ../stock-44 stock 44 33
```

同组 B、C、C、B 共用一个已压缩的脚本。只替换日志标签和包含 Wasm 指令的首个压缩数组。R2 把新增表放在这个数组内，原网格、动作、掩码和后续压缩块不变。独立页面可在构建时调用 `replaceTurn(spec, build)`，要求原包摘要、首段边界和后续全部字节匹配。

`both` 为 R2 或 stock 一次生成两档八页，先 48 Hz 再 44 Hz，第二组序号加四。以上例子从 21 到 28，与两条 R2 单档命令的页面及标签相同。实际采集时二选一，避免标签复用。

两臂均为 480 × 352、60 Hz 源姿态，先侧跑 42 秒再以每秒 24° 连续旋转 42 秒。44 Hz 对应 1.025 倍，48 Hz 对应 0.95 倍。计时页以实际首个达到 42 秒的请求发出切段标记，恰在 42 秒仍是原朝向。每次提交都比较时间、姿态、角度、命中、合成画布和两个完整工作面。固定命中时两臂保留相同的工作面，画布才是当次重显的最终图像。

每次独立保存命令输出的清单 SHA-256，核对 `manifest.json` 中的模块、实际页字节、顺序及采集标签。用 `tools/rg-trace/rg1-window.mjs` 的 `identity` 从独立的清单摘要复核页面。两臂提交号相同，核对 `scenes[id].C.input.module` 才能区分实际裁包，`turnKernel` 是完整核的摘要。采集时还要确认实际更新后的页面、记录的角度、姿态和命中。仅靠标签和主机回放无法确认设备正在运行哪一版。

## 等价性和省工范围

- 只有原 R2 已选移动扇区、Jog 第 900–1049 行、两个指定倍率之一、全画幅且俯仰与范数满足原条件时，额外相交一个面集合。保留源面顺序，等深先写者胜。固定朝向、其他动作及任意相机仍走原选面逻辑。
- [生成程序](turn-table.mjs) 对每 32 个源面分别分组。两个倍率的连续区间证书中，任一倍率共用模板的姿态都合并到同组。对组内全部姿态和两个倍率逐扇区取并集，保守保留无法排除的面。前 4,800 B 存 150 × 32 个组号，之后 76 组各有 32 个扇区的 32 位字。不会编码角度轨迹、帧画面或深度。
- R2 构建时合并每个表项所有调用方的扇区掩码，用 1 填充原扇区始终排除的位，方便压缩。原始证明表 `turn.bin` 不变。`turn-timed.test.mjs` 逐项核对编译后的 153,600 次掩码相交结果，另测带 30 Hz 转向上限的 48 Hz 跟踪页体积和完整八动作切换。
- [扫描循环](../misa-live/turn.ts) 中长边和短边都保留原始浮点表达式。启用转向表时，R2 对两条边取较小值与较大值后分别向上取整。向上取整单调，得到的列范围与先取整再交换相同。深度和光照仍从原长边插值。对有限的有序顶点，x 在 [1,479]、y 在 [1,352]，活动边的行偏移在 [0,边高]。边界浮点舍入误差小于一个像素，故取整列在 [0,480]，无须裁剪。其他情况走原循环。
- 对整数列 n，加 2²¹ 后的 f32 位模式为 0x4a000000 + 4n。光照起值及端点差绝对值均不超过 255，横向梯度绝对值不超过 1000，偏移和递推各最多 480 像素，计入舍入仍小于 2²⁰。先按原规则向零取整，再加 3 × 2²⁰，此处 f32 间距为四分之一，掩码 1020 直接给出原调色板字节偏移。仍逐像素依序相加，保留严格大于深测。

## 复核

`node examples/characters/misa-eye-v3/turn-table.mjs` 核对表及全部 153,600 个字的工作量。加 `--audit` 用 C++17 单线程重新扫两个倍率、全部姿态，每个动作四分段分别取 0、8、20、27 号完整角区。加 `--sweep` 从当前模型重新扫全部 32 个扇区，耗时较长。持有相应的两份已校验区间证书时，也可用 `--from DIR` 从 `f44.table`、`f48.table` 重建并比对。

`turn-work.mjs` 只在离线副本插入计数器，按实际内存地址统计索引、深测和调色板读取，另记取整操作。每帧与未插桩两臂比对。固定组执行 150 次首次绘制，转向组以原速完整旋转一周。

以本次裁包逐帧实测，每项为一次绘制的平均次数。固定侧跑三核的面数、深测及调色板读取都未减少。stock 和 B 在转向中也只改变扫描，每个通过深测的像素增加一次浮点截断，stock 还对每个进入快速路径的面额外做一次向上取整。

| 转向输入 | 面数 | 深测 | 调色板读取 | f32 转有符号整数 |
| --- | ---: | ---: | ---: | ---: |
| R2 44 Hz | 911.93 → 829.95 | 62920.50 → 57015.24 | 38989.28 → 37294.74 | 66592.39 → 900.01 |
| R2 48 Hz | 910.13 → 828.63 | 53935.04 → 48906.86 | 33451.24 → 32009.62 | 59043.59 → 899.75 |
| stock 44 Hz | 1000 | 70621.15 | 40801.33 | 72144.68 → 3027.73 |
| stock 48 Hz | 1000 | 60664.68 | 35049.51 | 64244.03 → 3027.44 |
| B 44 Hz | 894.22 | 61700.34 | 38815.85 | 65903.42 → 899.93 |

本轮用两份存档证书重建表并运行了 `--audit`，没有从头重算全部区间。另用实际内核覆盖完整一周、各扇区边界、固定视角、俯仰、裁边、等深、退化三角形和无效调用。三核各比对 3,368 组输入，R2 另比对 150 行 × 32 扇区 × 2 倍率，共 12,968 组。整页普通版和跟踪版另按各自的定时器提交 3,696 或 4,032 次。

在支持 `process.threadCpuUsage()` 的 Node 上分别运行下列命令，按需更换模型和档位。计时用实际播放器、虚拟定时器和同步模拟画布，每 8 帧交换顺序，记录每轮 CPU、墙钟、命中、负载和尾延迟。冷帧、稳定命中和连续转向须分开解释。该结果不能用于判断眼镜图层、宿主进程占用或功耗是否达标。

```sh
nice -n 15 node --v8-pool-size=1 --wasm-num-compilation-tasks=1 tools/turn-bench.mjs ../turn-wasm r2 48 4
nice -n 15 node --v8-pool-size=1 --wasm-num-compilation-tasks=1 --liftoff-only tools/turn-bench.mjs ../turn-wasm r2 48 4
```

## wasm3 与 V8 离线对照

在仓库根目录运行。需要支持 `process.threadCpuUsage()` 的 Node、Git、带线程 CPU 时钟的本机 C 编译器和上文的构建依赖。首次运行从 GitHub 获取 wasm3 v0.9.0，核对提交 `0cd38327f0c721e75172f4f1eeb55854dc0517af`。源码和本机程序仅缓存在已忽略的 `.gym-local/turn-interp/`，之后可断网复测。只传入可信的完整 R2 模块。

```sh
mkdir -p .gym-local
node --input-type=module -e 'import {buildTurn} from "./examples/characters/misa-eye-v3/turn-build.mjs"; import {writeFileSync} from "node:fs"; writeFileSync(".gym-local/half.wasm",(await buildTurn("r2",{half:true,shortSpans:true})).bytes)'
node tools/turn-interp.mjs present=examples/characters/misa-eye-v3/r2.wasm present=.gym-local/half.wasm turn=.gym-local/half.wasm
node tools/turn-interp.mjs --jog --ops turn=.gym-local/half.wasm
```

默认复现历史输入，0.95 倍绕一周，720 个姿态，帧号为 `900 + ((i + 8) * 7) % 300`，跨越 Jog 和下一段动作。加 `--jog` 只取 Jog 的 900–1049 行。每个入口先预热一周，逐帧对比 wasm3 与默认 V8 的返回地址和全部 270,336 B 上传像素。随后各引擎单独计时，每 8 帧轮换各组顺序，默认 3 轮，可用 `--rounds=5` 调整。输出按参数顺序从 0 编号，逐轮和合并统计单次调用的线程 CPU P50、P95（ms）。`--ops` 仅接受一个入口，用单独编译的计数版输出初始化和一周绘制的操作次数。以上均为本机内核对照，无法确定设备运行时或实际帧率。

### 单页计时诊断

```sh
node tools/turn-probe.mjs NEW_DIRECTORY
node --test tools/turn-probe.test.mjs
node --liftoff-only --test tools/turn-probe.test.mjs
```

独立本地项目使用原半行核，两个优化开关都关闭。三个诊断函数仅在该项目中导出。算术循环和随机读写各做 32,768 次迭代，内存填充执行 32 次，每次 256 KiB。后两项复用深度缓冲区，`turn()` 在深测前清空该区域。转向固定用第 928 行和 0.95 倍，不计画布提交。

页面预热一轮后交错采样七轮。短任务按倍数增加到每批至少 8 ms 或 128 次调用，显示单次耗时的中位数与它相对 `turn()` 的倍率。这里使用经过时间，区别于上文基准的线程 CPU 时间。隐藏后暂停，卸载后释放。各项比例只能作为执行方式的线索，时钟分辨率、内存带宽和调度也会影响结果。

## 旧版扫描循环的同机短测

Node 24.14.0，arm64，8 个逻辑核。一次只运行一个测试进程，机器另有工作，一分钟负载为 56.17 至 75.27。每次先预热 40 帧，再连转四周，每周 660 或 720 次提交，缓存命中为零。下表按每轮的候选相对原版变化率取中位。p95 和 p99 均为单帧线程 CPU 时间的分位数。两种编译模式都不能代表设备运行时。

| 模式 | 转向输入 | 线程均值 | p95 | p99 | 墙钟均值 | 线程均值下降轮数 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 默认 | R2 44 Hz | −17.27% | −19.78% | −18.61% | −16.98% | 4/4 |
| 默认 | R2 48 Hz | −15.20% | −9.52% | −11.51% | −23.41% | 4/4 |
| 默认 | stock 44 Hz | −12.33% | −10.89% | −9.98% | −2.80% | 4/4 |
| 默认 | stock 48 Hz | −12.78% | −16.43% | −9.79% | −13.18% | 4/4 |
| 默认 | B 44 Hz | −9.39% | −7.73% | −12.89% | +0.09% | 4/4 |
| 仅 Liftoff | R2 44 Hz | −9.84% | −10.91% | −5.96% | −10.93% | 4/4 |
| 仅 Liftoff | R2 48 Hz | −8.12% | −4.66% | −1.70% | −10.98% | 4/4 |
| 仅 Liftoff | stock 44 Hz | −16.55% | −13.98% | −19.59% | −15.96% | 4/4 |
| 仅 Liftoff | stock 48 Hz | −15.42% | −12.05% | −8.98% | −10.83% | 4/4 |
| 仅 Liftoff | B 44 Hz | −2.17% | −1.02% | −2.93% | +5.65% | 3/4 |

另在负载 45.60 至 54.15 时用同一命令分开测试 R2 两项改动。44 和 48 Hz 下仅开遮挡表的线程均值分别变化 −6.53% 和 −6.36%，仅开扫描为 −12.11% 和 −8.91%。仅 Liftoff 时两组分别为 −7.20% 和 −7.04%、−2.56% 和 −5.95%。各组均独立与原版比较，不能直接相加。

固定侧跑进入稳定期后，R2 和 B 全部命中，没有执行新扫描。R2 两臂的缓存用量相同，44 和 48 Hz 分别为 15,745,036 和 14,769,280 B。默认模式下 R2 的线程均值变化 −1.58% 和 +2.98%，B 44 Hz 为 +9.73%，后者 p99 上升 75.58%。仅 Liftoff 时 B 的转向也有一轮线程均值上升 3.10%。保留 B 的旧默认，优先复测 R2 和 stock。
