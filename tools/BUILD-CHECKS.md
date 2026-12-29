# Mono3D 离线构建、回归与性能报告

适用于 Node 22 和 24。从仓库根目录运行。核心打包器、专项测试、资源检查和历史记录分析都可离线执行。

三个离线模板、本地封装、迁移和回退见 [中文](../docs/RELEASE.md) · [English](../docs/RELEASE.en.md) · [日本語](../docs/RELEASE.ja.md) · [Français](../docs/RELEASE.fr.md)。

## 集成入口

运动馆网页与 Ink 共用 `tools/gym-bundle.mjs` 的 `gymEngine()`，新增运行时依赖时同步显式清单。离线包在 `asset-io` 的传输边界裁剪联网代码。定时与自适应 eye-v3 工程的专用清单在 `tools/misa-360.mjs`。默认构建同步检查实际内联的引擎。

用 `npm run demo` 更新默认产物，随后运行 `npm run check:offline`。播放、栅格和资源专项随 `npm test` 运行。工具链专项通过 `npm run test:tooling` 单独运行，浏览器检查用 `npm run test:browser`。回退引擎或模板时同时恢复生成文件，重跑检查。

更多复现实验见 [历史样本索引](../reports/README.md)、[运行时与回退](../examples/characters/misa-eye-v3/PLAYBACK.md)、[宿主矩阵](../docs/HOST-COMPATIBILITY.md)、[运动馆](../examples/characters/misa-gym/README.md)和[立方体观察室](../examples/cube-lab/README.md)。

运行 `node examples/cube-lab/build.mjs cube-lab.html` 生成第二个可单独打开的离线场景。它与原 `bindCube` 的像素和时钟对照、朝向热点、遮挡和反复销毁测试随 `npm run test:playback` 执行。该套件也覆盖 EyeRaster 保存裁剪区时的暂存区还原及失败回退。默认 stock 不启用色深复用。

运行 `npm run test:assets` 检查内存和持久化写入、摘要验证、并发取消与释放。性能对照使用 `node tools/resource-promises.mjs timing --base 4255309`，另开进程以 `trace` 代替 `timing` 核对分配和事件计数。历史实验号 `4255309` 使用[两份原始文本夹具](fixtures/resource-control/README.md)，按 SHA-256 核对后在临时目录加载，无需 Git。其他指定基线须为本地可信、具有同等统计接口的提交对象。计时包含模拟存储和真实 WebCrypto，不能推出设备功耗或内存上限。

`npm test` 也会运行宿主事件与缓存释放测试、[动作烘焙和源行标记](authoring/README.md)测试。可用 `npm run test:authoring` 单独检查烘焙，用 `npm run soak:resources` 运行 1,000 轮本地资源压力测试。

## 日常检查

首次运行完整回归前用 `npm run setup:tests` 按两份锁文件安装本地依赖。常规引擎和离线演示构建不依赖这些测试工具。独立执行 `npm run test:integration` 可检查内存首读与真实持有反例、非自比趋势、原生角色 ABI、可选转换、画布所有权、内存增长及[调试单页](ink-scenes/README.md)。`npm test` 已包含该组和[恢复、时标、3DoF](../docs/PLAYBACK-RECOVERY.md)专项。若指定 `MONO3D_SOAK_DIR`，每次测试应使用新目录，首读文件禁止覆盖。

```sh
npm run setup:tests
npm test
node --expose-gc --test tools/tooling-*.test.mjs
node tools/demo.mjs --check --manifest
node tools/check-dynamic.mjs
npm ci --ignore-scripts --prefix examples/characters/misa-live
npm run build:gym -- --check
```

安装上述依赖后，运行 `npm run check:ink-budget`（即 `node tools/ink-scenes/budget.mjs`）检查 35 个重点页。运行 `npm run check:ink-budget -- --all`，串行重建 42 个工程页和 60 个自包含页，包括四语工程、手势与保留画布、44/48 Hz 对照和 16 字符测量标记。发布前用 `npm run check:ink-budget -- --all --layers` 加测 240 个[分层页](aix-layers/README.md)，共 342 页。需要纯 JSON 时用 `node tools/ink-scenes/budget.mjs --all --layers`。逐页保留 UTF-8 字节数、相对 128 KiB 上限的余量及 SHA-256。构建失败或超限时按页名修复并重测。调试页的标记仅用于离线检查。

十万帧专项可单独运行。每次使用新目录，保留正常组 `release.json`、泄漏负控 `retained.json` 和每轮观测。

```sh
out=$(mktemp -d)
MONO3D_SOAK_DIR="$out" node --expose-gc --test tools/tooling-soak.test.mjs
```

两组各自启动 Node 进程，预热 5 轮后测 100 轮，每轮 1,000 帧。仅探测进程使用 `--no-concurrent-array-buffer-sweeping`，让回收缓冲区的工作在 GC 返回前完成。首尾各让出一次事件循环，显式 GC 一次，立即读数。判定只用 `initial.first` 和 `final.first` 的差值，要求缓冲区增长严格小于 2 MiB，堆增长严格小于 4 MiB 与起始堆一半中的较大值。`idle` 只供诊断。每轮记录实际的栅格和存储释放量、待处理任务数、堆和缓冲区读数。弱引用在该阶段首读后统一检查，标明这一轮创建的对象中仍能取回的数量。弱引用只覆盖抽样对象，记录自身也占用部分堆内存。

负控强持有全部 3,200 个离线选取结果，即使缓存归零，仍应触发同一条缓冲区断言。只看默认并发清扫时的时序可用 `node --expose-gc tools/soak-probe.mjs`，它只输出观测值。验收使用上面的测试命令。

- `--check` 只读，按原始字节验证四个默认产物。即使只变了换行也会失败。`--manifest` 将版本、字节数和 SHA-256 输出到标准输出，单独使用仍会执行默认写入。`demo.html` 保留自带马匹场景，构建只同步渲染内核，校验两份 Wasm 与页面脚本。它的其余内容属于输入，检查不会从零重造场景。
- 默认写入前先验证模块、模板占位、内联脚本、内核和输出文件类型。全部待更新文件在同一文件系统暂存后逐个替换，仅单个重命名是原子的。中途断电后重新运行 `--check` 和 `npm run demo`。
- `bundleModules` 接受显式仓库相对路径，解析静态相对 named import、多行、别名、局部 `export {x as y}`、函数、类、`const/let/var`。别名按引用重写，可读到更新后的值。模板直接调用模块原声明名。平铺到共享作用域时拒绝别名遮蔽、循环、声明冲突、缺失导出及未支持的默认导入导出、命名空间、裸导入、跨文件直接再导出、动态导入、`import.meta` 和顶层 await。固定视角的可选导入只可指向未打包的精确依赖。
- 构建期使用仓库内 `tools/vendor/acorn/acorn.mjs`，来自本机 npm 缓存 `acorn@8.19.0` 的 `dist/acorn.mjs` 原文件，234,658 字节，附 MIT 许可。SHA-256 为 `76254fc76529713b4dfd2532972d17a991ffd9aafeebb1f977445b5506b9fb0b`。升级时从核准的包中同步该文件及 LICENSE，再复跑上述检查。解析器不会进入 HTML、Ink 或设备运行时。
- 专项测试覆盖旧版误判、坏输入不覆盖输出、重建哈希、八种发行配置、固定视角与模拟 3DoF、资源清单、四语文档、技能链接及 10 万帧虚拟调度。显式 GC 才检查预热后保留的内存，缓存字节、队列、任务和句柄始终检查。虚拟帧测试使用小型 RGBA 与深度面，实际内核另由基准和浏览器覆盖。

## 两个 Node 版本的本地复验

按 [Test 的命令清单](../.github/workflows/test.yml)在 Node 22 和 24 下分别复验。下面的 Bash 示例需要 Git、tar、timeout、本地完整历史和锁定依赖的下载源或缓存。每次用独立的临时目录，记录提交、树、工具版本及原始日志。超时或任一步失败都保留现场，本地结果与托管 CI 状态分开报告。源码 ZIP 用户可直接运行上面的日常检查。

```sh
set -e -o pipefail
unset MONO3D_LOCAL_GYM AIX_ONLY MONO3D_STAGE_INPUT MONO3D_SOAK_DIR
out=$(mktemp -d)
echo "$out"
mkdir "$out/src" "$out/reference" "$out/main" "$out/tooling"
git rev-parse HEAD 'HEAD^{tree}' > "$out/revision"
git archive HEAD | tar -xf - -C "$out/src"
git archive 6d6919168ed7eb78b1426135b55c9d828fea77f6 | tar -xf - -C "$out/reference"
(
  cd "$out/src"
  node -v
  npm -v
  npm run setup:tests
  MONO3D_SOAK_DIR="$out/main" timeout 1800 npm test
  npm run test:quality
  node tools/performance-replay.mjs --four-hours
  for mode in 0 1
  do
    MONO3D_STAGE_INPUT="$mode" node --test --test-concurrency=1 tools/gym.test.mjs tools/dynamic.test.mjs
  done
  MONO3D_SOAK_DIR="$out/tooling" timeout 900 npm run test:tooling
  npm run check:release
  node --test --test-concurrency=1 tools/aix-layers/*.test.mjs
  node --expose-gc tools/resource-stalls.mjs
  npm run soak:playback
  npm run soak:resources
  npm ci --ignore-scripts --prefix tools/glb
  npm run test:glb
  (cd examples/characters/misa-live && node build.mjs --check)
  node examples/characters/misa-360/build.mjs --check
  npm run test:misa-360
  npm run build:misa-eye-v3 -- --check
  npm run test:misa-eye-v3
  npm run build:misa-render -- --check
  npm run build:taichi -- --check
  npm run test:taichi
  npm run build:gym -- --check
  node tools/ink-scenes/rebuild.mjs "$out/reference" --check
  node tools/ink-scenes/compare.mjs "$out/reference"
  timeout 900 node tools/ink-scenes/budget.mjs --all --layers > "$out/pages.json"
) > "$out/checks.log" 2>&1
```

升级 MoonBit 版本后，先用上面固定的参考源码和 `node tools/ink-scenes/rebuild.mjs "$out/reference" "$out/mono3d.wasm"` 生成待审文件。核对模块名、指令和资源摘要，再更新 `assets/mono3d.wasm`、核验摘要与 `npm run demo` 生成物。保留 `assets/mono3d-016.wasm` 的旧导出。回退时按同一提交整组恢复。

## 断网浏览器和拆分调试

```sh
out=$(mktemp -d)
node tools/demo.mjs --split "$out/dev" --manifest
node tools/gym.mjs --html "$out/single.html"
node tools/check-gym-offline.mjs --single "$out/single.html" --split "$out/dev" --development .
node tools/check-gym-entry.mjs "$out/single.html" . --development
node tools/offline-smoke.mjs index.html recording.html demo.html "$out/dev/index.html#mono3d-stats"
```

在运动馆网页地址末尾添加 `#mono3d-stats` 后重新加载即可查看调度方式、目标 Hz、提交计数与速率、最近绘制和滚动 P95、命中率、动作资源的缓存字节与峰值、错误次数和最近失败阶段。播放时随提交刷新，间隔至少 500 毫秒。暂停和恢复即时更新，不增加后台定时器。目标频率和提交次数不能推断显示器实际呈现时刻。

面板开销复测与故障排查见 [中文](GYM-STATS.md) · [English](GYM-STATS.en.md) · [日本語](GYM-STATS.ja.md) · [Français](GYM-STATS.fr.md)。

拆分版只写新目录，包括 `index.html`、经典脚本 `engine.js`、按行映射的 `engine.js.map` 和含离线素材的 `index.js`。四个文件保持同目录即可双击打开。映射保留行号，列位置可能有偏移，`asset-io` 使用离线替身。拆分用于审阅代码和定位行号，素材总量没有减少。旧式 `--split` 格式保持不变。默认源码首页使用下文的开发布局。

`check-gym-offline.mjs` 可单独检查 `--single`、`--split` 或 `--development`，也可以同时检查。它从当前源码重算公开运动馆的字节数和 SHA-256，拆分版在独立临时目录重建。缺件、符号链接、非普通文件、同长度篡改或混用旧版本都会失败，原件保持不变。带语言参数生成的单页需传入同一 `--lang zh|en|ja|fr`，拆分版始终自动选语言。

冒烟脚本使用本机 Chrome 或 Chromium，可指定 `CHROME_BIN`。它用独立临时用户目录和管道启动无头浏览器，禁用网络并检查页面异常、外部请求、暂停与恢复、实际画布提交、非均匀像素。三个页面均将 `performance.now()` 和动画回调时间戳回拨 750 ms，核验页面确实读到两种回退，回退期间和还原后各至少上传两帧。这里只证明继续出帧，动画相位是否单调需另验。运动馆额外验证固定和模拟视角切换、旧版 Misa 360 返回。覆盖浏览器中没有原生 `flush` 的 Canvas 2D，运动馆自带的包装层仍保留其空方法。Ink、镜片出光和真实传感器需单独验收。

## 性能与历史记录

需要一次性归档时使用 [bench-all.mjs](bench-all.mjs)。在干净的本地源码副本中串行运行，同一时段暂停其他基准。基线会作为代码加载，只能使用已确认可信的本地提交。下例以原评审主线为基线。归档会写入新目录，保留主机、提交、每项开始时的负载和 13 份 JSON 的字节数及 SHA-256。检查失败时保留原目录，换新目录复跑。单独执行 `--check` 只读文件，不再计时。

```sh
out=$(mktemp -d)
mkdir "$out/original"
export BASELINE_SHA=4f6fe35379a42fa48f1a4736a5bb41790f4efb28
export GITHUB_SHA=$(git rev-parse HEAD)
git archive "$BASELINE_SHA" | tar -xf - -C "$out/original"
npm run bench:all -- "$out/archive" "$out/original"
npm run bench:all -- --check "$out/archive"
```

四个统一入口 `npm run bench:all`、`npm run trace:analyze`、`npm run inspect:all`、`npm run dist:local` 均支持 `-- --help`。参照[本地报告与复算](../docs/RELEASE.md#本地报告与复算)将结果写入临时工作区的 `reports/`，不会自动变动仓库已编目的档案。检查实包须给定可信版本和本地资源，基准须指定可信基线。时间、CPU 和系统记录的是本机执行条件，历史记录使用显式来源标签。

只需单项时使用以下命令。RG 的连续记录和[短测 ZIP](rg-trace/README.md)使用不同解码器。短测需要外部提供的本地原始记录，公共 CI 不依赖该文件。

```sh
out=$(mktemp -d)
node bench.mjs --json > "$out/horse.json"
node tools/reuse-bench.mjs --json > "$out/reuse.json"
node tools/sequence-bench.mjs --json > "$out/sequence.json"
node tools/playback-bench.mjs "$out/playback"
node tools/compare-runtime.mjs /path/to/trusted-baseline --json > "$out/paired.json"
node tools/rg-trace/timeline.mjs tools/rg-trace/data/continuous-91.json.gz "$out/rg-91.html"
```

- 马匹基准保存三轮原始统计，各视角取三轮中位数。配对基准加载可信的本地基线，同一主机交替执行两版，检查像素、编码、回放接缝，记录各轮均值与相对变化。`--glb` 需要两侧都已 `npm ci --ignore-scripts --prefix tools/glb`。重用基准另外校验 RGBA 和深度。播放基准在新目录写出配对明细与 `summary.json`。
- 连续 RG 记录按秒汇总，不接受跳段窗口数组。提交和命中按取样时间分桶，换姿与间隔按返回时间分桶。最差滑动一秒的起点可落在整数秒内，图表显示其所在的整秒。回调耗时包含到提交返回的延迟。历史数据不代表新设备表现。
- Test 支持推送、PR 和手动触发。Linux Node 22/24 分别返回结果，任一版本失败不会取消另一版本。macOS Node 24 继续执行阻断回归。工具链步骤运行后，即使失败也按系统、Node 版本和尝试次数归档原始日志与内存观测，保留 14 天。
- 浏览器与性能任务只提供诊断。PR 在同一台主机上核对候选和基线的实际提交，交替测量配对运行时，并分别采集马匹、重用和播放数据。推送和手动运行只采集候选数据，摘要明确标记未比较。查看 `performance` 中的 `trend.json`、原始数据和历史时间线，保留期为 14 天。跨主机比较前先核对系统、CPU、架构和 Node 版本。

趋势工具只接收两组相同结构的 `format: 1` 报告。公开主线 `4f6fe35` 只输出单轮马匹文本和逐行重用记录，不能作为下方 JSON 输入。对照该版本时请按[公开基准复测](../reports/host-1121170.md#复算与新测量)运行当前的配对工具。

保存两组上述命令的输出，令 `base` 指向可信基线目录，`out` 指向候选目录。每组均在同机、同版 Node、相同负载下采样，保留原始报告并交替顺序复跑。用 `GITHUB_SHA=$(git rev-parse HEAD)` 设置本地提交号时，需先确认源码对应此提交并导出环境变量。

```sh
node tools/perf-trend.mjs "$base/horse.json" "$out/horse.json"
node tools/perf-trend.mjs "$base/reuse.json" "$out/reuse.json"
node tools/perf-trend.mjs "$base/playback/summary.json" "$out/playback/summary.json"
```

`changePercent` 保留变化方向。耗时上升或提交率下降超过 10% 标记 `warn`，超过 20% 标记 `fail`。默认只报告趋势，数据缺失或测试条件不匹配会报错。稳定环境可显式加 `--enforce` 让 `fail` 返回非零状态。马匹采用三轮中位数，重用采用六对计时，播放只比较实际 Node 定时器的提交数除以秒数、间隔和绘制 P95。单轮播放容易受其他进程影响，不能据此推算屏幕 FPS 或面板开销。

## 分片与本地发行核对

```sh
out=$(mktemp -d)
node tools/assets.mjs spec.json "$out/pack" --http --br-quality 5 --gzip-level 6 --report
node tools/inspect/assets.mjs "$out/pack" "$(node -p 'require("./spec.json").version')" --http
```

`spec.json` 仍使用 `version`、`assets` 和可选 `chunkBytes`。Brotli 可取 0–11，gzip 可取 0–9。`--report` 在原有结果上增加两种压缩的字节数，按去重后的块计算。检查器会验证版本、块长、块哈希、顺序拼接的整份哈希，以及指定 `--http` 时解压出的字节。每份来源独立起块，短块可以出现在资源中间。

正式封装仅在本机使用已安装的官方 `@yodaos-pkg/aix-cli@1.0.0`。`AIX_CLI` 应指向包含同版 Reader 的可执行文件。下面的命令仅处理公开工程素材，输出到新目录。CI 只生成临时源码工程并核对入口和内核，不依赖 AIX CLI。

```sh
out=$(mktemp -d)
unset MONO3D_LOCAL_GYM AIX_ONLY
AIX_CLI=/absolute/path/to/aix npm run dist:local -- "$out/dist" all --no-preview
AIX_CLI=/absolute/path/to/aix npm run dist:local -- "$out/dist" all --no-preview --check
(cd "$out/dist/aix" && shasum -a 256 --check SHA256SUMS)
node tools/inspect/assets.mjs "$out/dist/motions" "$(node -p 'require("./package.json").version')" --http
node tools/check-gym-offline.mjs --single "$out/dist/web/Misa-Gym.html"
```

基线含 8 个配置和 4 种语言。检查 `AIX.json`、`checks/`、`aix/SHA256SUMS`、`aix/` 下的 32 个包和同名回读工程、`projects/`、`motions/`、`web/` 中的 4 份网页及许可文件。`--no-preview` 保留空的 `previews/` 目录，不查询 SDK 版本。省略它时预览依赖 SDK 与版本查询。每次重新封装会生成新 UUID，请核对当次清单中的包摘要。跨构建比较公开网页、分片和除 `.aix/agent-id`、`agent.json` 以外的工程文件，另行核对应用元数据。

## 开发首页、正式单页和趋势

`npm run demo` 从模板和源码写出开发首页，旧的 `demo.html` 仍提供观马场景。首页通过同目录的普通脚本依次加载 `gym-engine.js`、`gym-data.js`、`gym-assets.js`、`gym-legacy.js`、`gym-viewer.js`。调试时保留 `gym-engine.js.map`。用 `npm run preview:gym -- ../Misa-Gym.html` 可直接生成所有依赖已内联的正式网页。使用 `npm run demo:standalone` 重新生成旧式源码首页，验证时显式传入 `node tools/demo.mjs --standalone --check`。再运行 `npm run demo` 恢复开发首页。

`npm run check:release` 检查 0.16.1 包路径和素材、已跟踪的页面和源映射、动态原生姿态、八档工程及趋势分级。它不调用发布服务。每次保留之前可运行的可信源码和当前提交。以下命令在两个本地版本间交替测量。所指的上一个版本须带有完整提交历史，若使用导出目录则把 `BASELINE_SHA` 设为导出的实际源提交。

```sh
out=$(mktemp -d)
export GITHUB_SHA=$(git rev-parse HEAD)
export BASELINE_SHA=$(git -C ../previous rev-parse HEAD)
node bench.mjs --json > "$out/horse.json"
node tools/reuse-bench.mjs --json > "$out/reuse.json"
node tools/playback-bench.mjs "$out/playback"
node tools/compare-runtime.mjs ../previous --json > "$out/paired.json"
node tools/perf-trend.mjs --report "$out" > "$out/trend.json"
```

单次录制和复用数字只供参考。可另传 `--base` 和同环境的原始报告目录。默认只报告趋势，超过 10% 时警告。只有显式加 `--enforce` 且重复稳定的马匹或配对指标严格退化超过 20% 时返回 1。来源错误或不可比时返回 2。样本不足、部分缺失和噪声需结合 `partial`、`status` 与原始样本解释。CI 的性能作业保留原始 JSON、趋势与[分段时间线](rg-trace/TIMELINE.md)，不以共享主机的偶发耗时阻止功能检查。

文件对比要求候选与基线有不同的完整提交号，同一提交换时间戳或全零占位符均无效。目录报告的 `comparison` 只说明对比覆盖范围，`not-compared`、`partial`、`complete` 分别表示未比较、部分比较、全部比较。检查各项 `state` 和原始样本才能判断趋势。未提供基线时可只采集当前数据，显示 `no-baseline`。若没有任何有效对照，`--enforce` 返回 2。

## 本地联调

`npm run setup:tests` 用子项目锁文件安装构建与回归依赖。常规 `npm test` 已包含 `test:recovery` 和 `test:integration`，覆盖播放失败、中断、头部方向、十万帧首读及反例、单页装码、协议回放和渲染兼容。另跑 `test:tooling`、`test:quality` 和 `check:release`，每次为 `MONO3D_SOAK_DIR` 指定独立新目录。生成、回读普通单页及两版带唯一标签的对照页见[运动馆与 Ink 单页对照](ink-scenes/README.md)。所有调试钩子仅在专用命令中开启。

## 2× 渲染器与可选视角剔除

常规集成入口覆盖 `tools/ink-scenes/*.test.mjs` 和 `tools/eye-*.test.mjs`，需要 C++17 和上述子项目锁文件。Linux 矩阵另外取同一份固定参考，重编译两段内联 WAT，逐字节验证旧指令、新内核及扫描器，比较 1696 帧。该校验只重建这两段，不代替整套 Moon 编译。可在干净本地仓库用同样的输入复跑。

```sh
out=$(mktemp -d)
mkdir "$out/base"
git archive 6d6919168ed7eb78b1426135b55c9d828fea77f6 | tar xf - -C "$out/base"
node tools/ink-scenes/rebuild.mjs "$out/base" --check
node tools/ink-scenes/compare.mjs "$out/base"
node tools/ink-scenes/check-moon.mjs "$out/base" "$out/rebuilt"
node --expose-gc tools/ink-scenes/triad.mjs "$out/base" --uncached --verify
node --expose-gc tools/ink-scenes/triad.mjs "$out/base" --uncached > "$out/rope.json"
```

`check-moon.mjs` 需要 moon 0.1.20261207 与 moonc v1.0.0-rc2+ca74ebe6d，使用新的目标目录和项目原始打包步骤。它核对完整编译、已签入的 3500 字节内核和内联 WAT 重建三者一致。CI 矩阵另行核验 WAT 和逐帧对照。

最后两项需要提供线程 CPU 接口的 Node 24。`--uncached` 令中列采用当前版本和 `cycleBytes:0`，末列采用同一版本的 16 MiB 缓存。原始基线仍在第一列。固定、迟到、转向、切换和资源压力分别核对，前 22 次、冷段和尾段独立判读。缓存失效和资源压力会丢弃已退休的私有扫描器，保留正常绘制。异步持图的宿主须显式声明 `synchronous:false`。

常规分发会以 UTF-8 字节数检查每份 Ink 页面，允许 131072 字节，超出即失败。Gym 仅在 Ink 内嵌引擎生成时压缩自有注释和多余空白，保留语句分隔换行并核对压缩前后的语法树。许可、资源、语言包和开发网页的源映射独立保留。

原包路径和旧内核摘要保持不变。本树示例用 `assets/mono3d.wasm`，新增包路径为 `aiui-mono3d/mono3d-2x.wasm`。可选的转向剔除仅在独立离线命令下构建。默认 Eye 内核、1.025 倍和不符合条件的视角仍走原路径。需要全量复核时在新目录执行下列命令，不把实验产物放入默认分发。

```sh
node examples/characters/misa-eye-v3/orbit-build.mjs "$out/orbit" 6 3
MONO3D_ORBIT_DIR="$out/orbit" MONO3D_ALL=1 node --test tools/eye-orbit.test.mjs
npm run build:misa-eye-v3 -- --check
```
