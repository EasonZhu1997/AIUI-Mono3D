# 运动馆与 Ink 单页对照

这些页面仅供本地诊断。正式入口仍由 `tools/create-starters.mjs` 和 `tools/distribute.mjs` 生成。调试页不包含品牌图片和其他可切换动作，所选动作、模型、原生采样率、颜色和深度均按生产源验证。运动馆只取仓库公开模型。太极、其他本地拳击模型及未列出的组合会明确拒绝。

## 从仓库根目录运行

单独检查暂停、清屏、恢复与正常返回可使用 [R2 画布诊断页](direct-recovery.md)。[实验转向构建](../../examples/characters/misa-eye-v3/TURN.md)提供 R2 和 stock 的同壳对照，默认入口仍用原版内核。

建议在 Node 24 使用本目录单独锁定的构建依赖。离线演示和 AIX 正常构建不依赖它们。首次安装可以改用已预热的 npm 缓存。

```sh
npm ci --prefix tools/ink-scenes --ignore-scripts --no-audit --no-fund
node tools/demo.mjs --check --manifest
node tools/ink-scenes/clean.mjs
node --test --test-concurrency=1 tools/ink-scenes/*.test.mjs
out=$(mktemp -d)
set -- gym-rope gym-boxing gym-jog cube-1x cube-2x recording eye-stock eye-r2 eye-b
node tools/ink-scenes/build.mjs "$out/pages" "$@"
node tools/ink-scenes/build.mjs --check "$out/pages" "$@"
```

每次构建使用新目录，可单独指定一个动作。先按 UTF-8 字节数检查 131072 字节上限，再执行本次构建的内存副本，逐帧校验后才写文件。`--check` 用相同参数重新生成并核对现有文件和清单，不执行磁盘上的输出。清单包括源动作和内核摘要、尺寸、时钟、检查点数，图层与设备 CPU 均为 null。若生成物过期，集成者先在自己的候选树运行 `node tools/demo.mjs` 再重验。

- 运动馆用原始模块和内置动作加载路径。只在调试页限制角色和动作选择，保留原动作模块的地址和长度，其他动作区间不可选。慢跑页沿用公开模型的位置和法线整数，按原比例展开顶点。构建时逐字节核对顶点和动作，包括负零。回放前再核对完整模块。分别在 0° 和 90° 核对所有源行、屏幕、颜色和逆深度。跳绳每个角度核对两轮。
- Eye 仅开放第 6 个索引的 Jog 动作，保留 900–1049 行与所有可达表。重建前核对完整数据段。分别选择 stock、R2、B，初始 90°，按 Enter 以 24°/s 转向。采用正式定时页的 44 Hz。验证定时调用和两种缩放下 36 个朝向及一个俯仰角的全部源行。
- Cube 采用入门页真实相机和 40 Hz 时钟。默认 2×，1× 为单独对照。核对 420 帧的屏幕、深度以及 2× 强度样本。仅在已确认画布独占且保留内容、前后帧都证明边缘为空时缩小写入范围。外部清空、覆盖或重建画布后调用 `player.invalidate()`。运动馆对应 `gym.invalidate()`。
- 录制页保留 3 秒准备、30 Hz 及四个 10 秒区段。网格帧检查颜色、深度。原生线条检查指令和参数，宿主栅格化结果需另测。中断后重新开始整轮。

## 变更后的页大小检查

安装上面的锁定依赖后，从仓库根目录运行。两种范围任选一种，均串行生成实际页面，仅向标准输出写 JSON。无须眼镜、AIX CLI 或 Git 历史。

```sh
node tools/ink-scenes/budget.mjs
node tools/ink-scenes/budget.mjs --all
```

默认检查 Static、Cube、中英日法四语的运动馆手势页（含留帧）和 Eye 定时跟踪页（timed、adaptive、performance），以及自带数据的慢跑、Eye B 和 R2。加 `--all` 还会检查普通四语工程页、各独立动作和各对照场景的当前版本，包括无标记控制、普通标记、额外跟踪和长测入口。标记用 16 个 ASCII 字符。清单的 `project/` 是带包内资源引用的工程页，`standalone/` 必须通过离线单页校验。每项列出整页 UTF-8 字节数、余量和 SHA-256。任一项构建或校验失败时命令失败。只测构建，不运行采集，不能代替下方配对回放或设备验证。

只在接近 128 KiB 时减量。Cube 和定时工程页在插入探针后清理 JavaScript 词元间的行首缩进，保留换行、注释、字符串和模板内容。自带数据的压缩页沿用属性名共享，尽量留出 2 KiB，实际硬上限仍是 131072 B。旧基线缺少该构建函数时仍执行相同上限检查。配对工具给两版使用当前探针，复现历史字节还须匹配原探针和当时的构建依赖。

## 单变量调试

```sh
node tools/ink-scenes/build.mjs --uncached "$out/uncached" gym-rope
node tools/ink-scenes/build.mjs --double "$out/double" gym-rope
node tools/ink-scenes/build.mjs --full "$out/full" cube-1x cube-2x recording
node tools/ink-scenes/build.mjs --trace "$out/trace" gym-rope gym-boxing gym-jog cube-1x cube-2x recording
```

`--uncached` 关闭跳绳周期复用。`--double` 在运动馆轮换两个 ImageData，每帧仍完整写入。`--full` 关闭 Cube 和录制页的局部上传。用同名默认页分别作对照。`--trace` 可与这些开关组合，默认关闭。Eye 页不支持本探针。

采样版每约 5 秒输出一条 `MONO3D sample`，隐藏后清空，包含时钟区间、提交次数、可比的姿态变化次数、间隔、画布写入字节与同步耗时。第一帧只建立比较基准。Cube 与录制页没有角色姿态，changes 保持 null。绘制总时长包含子阶段，不能与它们相加。`flushHookMs` 只覆盖调用边界，能力探测看 `flushAvailable`。日志自身有开销，窗口不能直接代替固定秒或滑动秒统计。真实图层、设备 CPU 和温度须由独立采集提供。原生目标与统一 40 FPS、单核不高于 80% 分列。

## 可重复对照

```sh
mkdir "$out/base"
git archive 6d6919168ed7eb78b1426135b55c9d828fea77f6 | tar -x -C "$out/base"
node --expose-gc tools/ink-scenes/bench.mjs "$out/base" --control > "$out/pairs.json"
```

基准只接受可信的同项目基线。`--control` 为两个版本的示例同时指定经哈希验证的基线内核，省略时必须两树内核完全相同。两版本轮换次序跑六对，使用同一动作字节和时钟。性能段不启用探针，另一次逐帧哈希回放统计 Wasm 调用、复制、内存写入和空提交钩子。27.2 ms 序列为模拟迟到输入。合批在同一候选上比较单人和双人两种采样倍率。内存画布不测系统合成、宿主线条绘制或真实图层。

运动馆仅在示例 Ink 页对固定视角 1× 的 30 行跳绳设置 `cycleBytes:16*1024*1024`。创建器默认 0。初次存储需要比较两整平面，首轮可能变慢。预算不足、视图失效、内存压力或取消按原始绘制路径处理。预算统计覆盖缓存的数值缓冲及每项预留，不代表进程总内存。

## 第二轮三版对照与内核复核

下面的命令接续前文的 `out` 和 `base`，使用 Node 24。需要本地可读的首版快照（含首版源码的 df236d4 也可用）。每个快照必须可信。内核构建只依赖基线和当前源码。

```sh
mkdir "$out/first"
git archive c3f11df | tar -x -C "$out/first"
node tools/ink-scenes/rebuild.mjs "$out/base" --check
node tools/ink-scenes/compare.mjs "$out/base" > "$out/compare.json"
node --expose-gc tools/ink-scenes/triad.mjs "$out/base" "$out/first" --verify > "$out/verify.json"
node --expose-gc tools/ink-scenes/triad.mjs "$out/base" "$out/first" > "$out/triad.json"
node --expose-gc tools/ink-scenes/triad.mjs "$out/base" "$out/first" --stages cube1 cube2 mesh > "$out/stages.json"
node tools/ink-scenes/rope-cost.mjs "$out/first" > "$out/rope-cost.json"
```

- 三版测试分别运行各自的内核。基线的 1× Cube 对照只改 `makeCube` 的倍率字面值。先单独验证每次画布提交、姿态、时间、完整颜色与深度，2× 同时验证强度，原生线条比较绘制指令。再独占机器或约定的互斥锁，单独跑最后三条计时命令。不要并发计时。
- 每种输入默认跑 12 组三版轮转。输出包括各组线程和进程 CPU 毫秒、工作耗时 p95、最大值及配对差异。首显示之后连续 352 次回调划出首 44、后续循环、第 61–236 次热段与尾段。`--stages` 对 begin、draw、finish 插桩并统计调用的墙钟时间和线程 CPU 时间，单独看阶段，整段以无插桩运行为准。跳绳拆项报告每帧线程 CPU 微秒，包含重叠项目，不能累加。
- `rebuild.mjs` 固定 6d69191 的二进制摘要，先用锁定的 WABT 验证两个旧内联函数能原字节复现，保留其余段与 ABI，只从 `moon/scene.mbt` 与 `moon/raster.mbt` 编译对应函数。把 `--check` 换成未存在的文件路径可生成候选内核。此脚本仅适用于这两个内联函数的改动。仍需用项目指定的 MoonBit 编译链复核完整构建。
- 跳绳的整数扫描器独立于角色内核，只在明确给出 16 MiB 周期预算时工作。扫描器的 62 页固定内存、压缩数据、每个条目的姿态及预留、每帧最多 352 对行视图（每个视图预留 192 字节）均计入预算。行视图在写入缓存时建立，恢复时直接复制完整差异段。预算较小或无法同步编译时保留逐字比较路径。源文件在 `examples/characters/misa-gym/rope-spans.wat`，用本目录的 `node_modules/.bin/wat2wasm` 生成后将字节数组写入同目录的 `rope-cache.js`，上述重建检查会校验内嵌值。
- 异步持有 ImageData 的宿主须声明 `surface.synchronous=false` 或绑定能力 `synchronous:false`，并为每次创建提供独立存储。外部绘制或重建后通知 `invalidate()`。显式保留画布的承诺只覆盖两次失效通知之间的内容。

## 完整 AIX

使用项目指定的 `@yodaos-pkg/aix-cli@1.0.0` 和同一安装内的 Reader，将 `AIX_CLI` 指向其绝对路径。保持 `MONO3D_LOCAL_GYM` 未设置。下列命令只生成与回读本地包。

```sh
node tools/create-starters.mjs "$out/starter" zh --projects
node tools/check-starter-projects.mjs "$out/starter/projects" --pack "$out/packed"
node tools/distribute.mjs "$out/dist" all --no-preview
node tools/distribute.mjs "$out/dist" all --no-preview --check
```

## 仅供 RG1 离线联调的成对页

在已安装本目录锁定依赖、源码与生成物均提交且目录干净的候选根目录运行。命令只读取本地 Git 对象，输出到新目录。基线须为 `6d6919168ed7eb78b1426135b55c9d828fea77f6`，树号会再核对。基线临时导出只附加四个生成脚本和打包依赖，使用对应版本的入口、引擎、内核和原动作。两个版本均先检查已有的录制包是否匹配本版本源码。

```sh
out=$(mktemp -d)
node tools/ink-scenes/pairs.mjs "$out/pairs"
node tools/ink-scenes/pairs.mjs --check "$out/pairs"
```

清单在 `manifest.json`。每场在 `B/` 和 `C/` 依次取 B1、C2、C3、B4，各有独立标签和 SHA-256。后缀 T 开启额外绘制时刻，普通对照也会记基本提交信息。不要重复用一个标签。将相对路径按清单所在目录解析，向采集器传每次运行对应的 `pages[tag]`，`profile` 为空的场景需独立配置。仅测试版注入协议，不读写正式恢复点。自然结束后停止排帧，在原页显示“已结束”。无需按键，无法保证宿主自动关闭，下一次运行前需另行确认前台。

| 场景 | 播放 | 名义统计窗，单位秒 |
| --- | --- | --- |
| R2、STOCK、BMASK | 44 Hz，90° 侧向 42 秒后自动 24°/s 转向 42 秒，缩放 1.025 | [10,40)、[52,82) |
| R248、STOCK48 | 独立 48 Hz 参考，缩放 0.95，同上两段，不声称重建旧 v3 | [10,40)、[52,82) |
| ROPE、BOX、JOG | 44 Hz，固定正面 84 秒，源分别为 60、48、60 Hz | [10,40)、[52,82) |
| CUBE1X、CUBE2X | 原 40 Hz、各 60 秒，无角色 | [10,30)、[35,55) |
| REC | 准备 3 秒后原 30 Hz，网格、线条、线条、网格各 10 秒 | 每段实际 seg 后 [1,7) |
| LR2、LR248 | 各自对应 44、48 Hz 的固定侧向 14400 秒入口 | 每完整 60 秒一次，未完成的分钟不计 |

`samples/` 为完整控制页执行的协议输出，前缀时标来自本地模拟时钟。逐次比较未打标、基本和 T 版的触发时刻、提交、姿态、显示内容、颜色和深度，录制原生阶段比较画线指令。长测页执行前 61 秒后走隐藏，另有合成 240 分钟计数测试。所有本地记录的宿主呈现和设备 CPU 均未测。

协议为每行 `M3RG1_<TAG> ` 接 JSON 数组。ready 后用 start 的第 3 项设备毫秒对齐。seg 带索引、名称和实际设备毫秒。录制每段、Cube 整场的 frames 为提交数。短测结束以每块最多 10 行输出 rows，第二项是从 0 起的行偏移。后面的一维数组每八项表示相对开始的调度、绘制前、绘制后、成功提交时刻、播放时间（以上均为微秒）、姿态编号、万分之一度偏航和缓存命中。姿态逐值相同则沿用上一次编号，无角色为 null。时刻关掉或无该字段时也为 null。绘制函数内可能包含提交。长测 min 在协议的第 12 项缓存字节数后追加 10 ms 步长的滑动秒最差换姿，第 6 项仍为固定整秒。T 版 gaps 给出大于 100 ms 的换姿间隔起止、调度、绘制前后时刻，单位毫秒。finish 应为 complete，发生 interrupted、hidden、错误、时钟倒退、块丢失或长度不符须拒收。主机图层和 CPU 另采，页内提交不可替代。

标签、回放和输入校验在 [pairs.mjs](pairs.mjs)、[rg1-replay.mjs](rg1-replay.mjs) 和 [rg1-probe.test.mjs](rg1-probe.test.mjs)。本工具没有真实传输、发送按键、抢前台或结束宿主的能力。
