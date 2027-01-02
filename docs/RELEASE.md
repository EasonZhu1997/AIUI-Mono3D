# Mono3D 本地构建与迁移

[中文](RELEASE.md) · [English](RELEASE.en.md) · [日本語](RELEASE.ja.md) · [Français](RELEASE.fr.md)

[ABI、资产版本和离线迁移](COMPATIBILITY.md) · [接入现有 Canvas 或 Ink 页面](INTEGRATION.md)

从仓库根目录用 Node 22 或 24 执行。每段沿用同一个 shell，遇到报错就停止。保留当前工作，建议在临时副本运行。浏览器检查使用本机 Chrome 或 Chromium，可用 `CHROME_BIN` 指定可执行文件。

## 原生项目与读回

在当前完整源码根目录，先用 `npm run build:ink -- ../eye eye` 生成 Ink 0.22 原生工程。上下换动作，确认暂停或继续。精确时钟、头动与逐角控制用原兼容页。每包只带一套渲染实现，运行中失败须手动打开另建的兼容包。 [迁移矩阵](NATIVE-INK.md)

生成原生批次并复核时，将 `--renderer=auto` 同时加到两条 `dist:local` 命令。四语共 24 包，身份全新。原 32 包和已发身份继续用下面的兼容命令。

## 三个可复制的离线模板

```sh
out=$(mktemp -d)
node tools/create-starters.mjs "$out/native" --projects --renderer=auto
node tools/check-starter-projects.mjs "$out/native/projects"
node tools/create-starters.mjs "$out/start" --projects
node tools/check-starters.mjs "$out/start"
node tools/check-starter-projects.mjs "$out/start/projects"
```

可在第一条 Node 命令末尾加 `zh`、`en`、`ja` 或 `fr` 指定运动馆语言。默认自动选择。每个 HTML 可单独复制并直接打开。输出目录必须不存在，保留许可证和素材说明。

可选的 `--projects` 还生成 `projects/static`、`projects/cube`、`projects/gym` 三份 Ink 工程。每份包含独立的 `agent.json`、`app.json`、`.aix/agent-id`、素材和许可证。运动馆工程默认中文。复制整份工程，保留隐藏目录，先检查再修改。立方体使用原地 3DoF，无传感器时固定视角。按 Enter 暂停或继续，R 重新校准，返回交给宿主。省略该选项时跳过工程检查和封装命令。封装校验不代表真机运行通过。

- `static.html` 调用 [createRunner](../skills/aiui-mono3d/assets/mono3d-runner.js) 一次。修改 `actor.draw(0.2,0)` 的秒数和偏航角（弧度）即可换姿。另见 [AIUI 接入指南](../skills/aiui-mono3d/SKILL.md)。
- `cube.html` 使用[立方体场景](../examples/cube-lab/scene.js)。切到注视模式，拖动模拟 3DoF，切回点选，退出再进入。页面沿用中文示例。
- `gym.html` 使用[运动馆模板](../examples/characters/misa-gym/viewer.html.in)。默认固定视角，调试时在地址末尾加 `#mono3d-stats`。去掉片段再载入即可关闭。[面板复测](../tools/GYM-STATS.md)

## 构建与检查

```sh
unset MONO3D_LOCAL_GYM AIX_ONLY
npm run setup:tests
npm run demo
npm run check:offline
npm run build:gym -- --check
npm test
npm run test:tooling
node tools/report-index.mjs --check
npm run test:browser
node tools/demo.mjs --split "$out/dev" --manifest
node tools/gym.mjs --html "$out/single.html"
node tools/check-gym-offline.mjs --single "$out/single.html" --split "$out/dev" --development .
node tools/check-gym-entry.mjs "$out/single.html" . --development
npm run check:release
npm run check:ink-budget -- --all --layers
node tools/check-gym-panel.mjs "$out/dev/index.html"
```

常规检查可运行 `npm run check:ink-budget` 查看 35 个重点页。正式检查覆盖 42 个工程页、60 个自包含页和 240 个分层页，逐页记录 UTF-8 字节数、128 KiB 内的余量及 SHA-256。

`npm run demo` 会更新生成文件。首次安装锁定的测试依赖需要可用的缓存或软件源。出现 `Stale` 时核对版本，重新生成整套产物。拆分目录应一起复制 `index.html`、`index.js`、`engine.js`、`engine.js.map`。只交付一个文件时用 `single.html`。断网打开，验证暂停、恢复、切换视角和旧版返回。比较同机数据可运行 `node tools/perf-trend.mjs base.json current.json`。提交率与屏幕实际呈现分开记录。[报告索引](../reports/README.md)

## 本地封装

将 `AIX_CLI` 设为本机官方 `@yodaos-pkg/aix-cli@1.0.0` 可执行文件的绝对路径。保留同版本 Reader。CI 仅构建和检查公开输入，私有素材及封装留在本机。以下操作只创建本地文件。

```sh
test -x "$AIX_CLI"
export GITHUB_SHA=$(git rev-parse HEAD)
AIX_CLI="$AIX_CLI" node tools/check-starter-projects.mjs "$out/native/projects" --pack "$out/native-readback"
AIX_CLI="$AIX_CLI" node tools/check-starter-projects.mjs "$out/start/projects" --pack "$out/readback"
(cd "$out/readback" && shasum -a 256 --check SHA256SUMS)
AIX_CLI="$AIX_CLI" npm run dist:local -- "$out/dist" all --no-preview
AIX_CLI="$AIX_CLI" npm run dist:local -- "$out/dist" all --no-preview --check
(cd "$out/dist/aix" && shasum -a 256 --check SHA256SUMS)
node tools/inspect/assets.mjs "$out/dist/motions" "$(node -p 'require("./package.json").version')" --http
node tools/check-gym-offline.mjs --single "$out/dist/web/Misa-Gym.html"
```

源码首页与五个 gym-*.js 和 gym-engine.js.map 放在同一目录。发行网页可独立携带。打包使用 --no-preview，跳过 SDK 预览和版本查询。追加 --check 在临时目录复验源码、官方 Reader 回读、网页和清单，保留原件。

应有 8 个配置 × 4 种语言，共 32 个 AIX、4 个独立网页、工程、动作分片和 `AIX.json`。逐份检查 `checks/` 中的 `aix check` 诊断为空，核对回读、`aix/SHA256SUMS` 和素材权限。重打包后 UUID 可能变化。失败时检查 CLI、Reader 和语言，换新目录复跑。

### 保留已发布的应用身份

普通本地构建会为新工程单独生成身份。仅维护 Mono3D 公开版时，把 [v0.16.1 AIX.json](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.16.1/AIX.json) 原样保存到 `$out/v0.16.1-AIX.json`，文件的 SHA-256 应为 `3aea10c1ca14cd7e4a4c05260118538851011d0f99bd6ec488596a85cdacb8ac`。不要重排或重新保存 JSON。将上面的两条 `dist:local` 命令都改用同一个新目录，并在 `all` 和 `--no-preview` 之间加入 `--identity-from "$out/v0.16.1-AIX.json"`。第二条仍以 `--check` 结尾。

工具会校验整份旧清单，为同名、同语言、同配置和同内核的工程沿用原有的 `agent.id`。新包的版本、内部 UUID、包 ID 和摘要另行核对。封装与 Reader 回读只能验证包内身份。升级安装后能否保留实际状态，需要另做设备测试。

## 本地报告与复算

四个命令都可加 `-- --help`。下面把输出放在本次临时目录的 `reports/`，不会写入仓库的报告索引。必须使用可信的本地基线，基准会执行其中的代码。请串行计时，使用独立空闲的主机。用 `--check` 可以只读核验归档。历史记录的来源由调用方标注，报告日期、CPU 和系统标识的是本次复算主机。

`inspect:all` 独立检查分片和动作。资源目录与预期版本必须显式传入，`--http` 仅读取本地压缩件。几何输入可选 `--sample` 合成例、`--misa` 公开模型或自己的会话 JSON。样例通过不能证明生产动作合格。封装组可选 `all`、`legacy`、`taichi`、`gym`，完成后另写 `build.json`。若路径已存在、版本不符、输入缺失或检查失败，保留旧输出，核对参数并换新路径。命令不下载、不发布。

```sh
mkdir "$out/reports"
export BASELINE_SHA=4f6fe35379a42fa48f1a4736a5bb41790f4efb28
mkdir "$out/original"
git archive "$BASELINE_SHA" | tar -xf - -C "$out/original"
npm run bench:all -- "$out/reports/bench" "$out/original"
npm run bench:all -- --check "$out/reports/bench"
npm run trace:analyze -- --report "$out/reports/trace.json" historical-fixed30 tools/rg-trace/data/fixed30.json.gz 120 180
npm run inspect:all -- "$out/reports/review" "$out/dist/motions" "$(node -p 'require("./package.json").version')" --sample --http
```

## CHANGELOG 模板

- 兼容性。注明旧 API、默认 stock、固定视角、3DoF 及无传感器回退的复测范围。
- 迁移。记录所需的文件和命令。现有调用无需修改，切换拆分版时同时更新四个文件。
- 回退。恢复上一次一致的源码和完整产物，去掉调试片段，重跑离线检查。分别列出本机、远端 CI 和真机尚未验证的项目。
