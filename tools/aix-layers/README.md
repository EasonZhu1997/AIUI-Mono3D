# 本地 AIX 核心包和可选动作

独立实验入口。常规 `tools/distribute.mjs` 仍生成 8 个配置 × 4 种语言的完整离线包。这里的工具只处理公开示例，拒绝 `MONO3D_LOCAL_GYM`，只向**全新目录**写入。无需联网安装。禁止把本机回环地址当成设备内容源。

## 构建与检查

从净仓检查页面可先运行以下命令。第二条串行重建四语的 240 个分层页，输出 UTF-8 字节数、距 131072 B 的余量及 SHA-256。检查只生成临时工程，不启动 HTTP 服务或调用 AIX CLI。与普通 102 项合验可用 `node tools/ink-scenes/budget.mjs --all --layers`。

```sh
npm ci --prefix tools/ink-scenes --ignore-scripts --no-audit --no-fund
node tools/aix-layers/budget.mjs
node --test --test-concurrency=1 tools/aix-layers/*.test.mjs
```

每个配置覆盖只查缓存和回环 HTTP 两种来源，并对照默认页与同时开启浏览器缓存和跟踪的页面。七个可切换加载器的配置各检查内联和延迟加载。运动馆始终复用自身加载器。分层变体中超限的运动馆、内联 timed 和内联 HTTP 直绘页复用上面锁定的 Terser，只缩短局部名并排版，保留属性名、函数名、顶层入口和所有分支。延迟加载的 timed 只移除脚本行首缩进。常规发行工程无需此开发依赖。

使用现有 Node、官方 `@yodaos-pkg/aix-cli` 1.0.0、`@yodaos-pkg/ink` Web 0.21.1。设置 `AIX_CLI` 为可执行文件路径，`INK_WEB` 为含 `index.js` 和 `pkg/` 的本地 Web SDK 目录。以下命令都在仓库根目录执行。

```sh
unset MONO3D_LOCAL_GYM
work=$(mktemp -d)
base=http://127.0.0.1:38923/actions
AIX_ONLY=1 node tools/distribute.mjs "$work/baseline" all
node tools/aix-layers/build.mjs "$work/layered" --pack --base "$base" --browser-cache --defer
node tools/inspect/aix-layers.mjs "$work/layered"
node tools/aix-layers/build.mjs "$work/probe" --pack --base "$base" --browser-cache --defer --lang zh --trace
```

- 不传 `--pack` 只生成工程与动作库。可用 `--profile stock,r2,taichi,gym` 和 `--lang zh,en,ja,fr` 选子集。默认全部。每次调用原生成器产生新的应用标识，重开测试须复用**同一包与同一宿主来源**。
- 不传 `--base` 不声明网络权限，只查缓存和播放内置动作。提供地址时只接受 `http://127.0.0.1:<端口>/actions`。手工联调可运行 `node tools/aix-layers/server.mjs "$work/layered/actions" 38923`。下面的浏览器测试会自行启停服务，不要同时运行。
- 默认把加载器内联在独立实验页。加 `--defer` 后，360、eye-v3、太极只在首次选择时导入包内固定路径 `lib/actions.js`。Ink Web 0.21.1 已验证该相对导入。模块加载失败保留核心。未知宿主先用内联版。运动馆已有加载器，继续复用。CLI 会改写 JS 文件，工具用 Acorn 核对本地模块规范化前后的语法树，并坚持回读文件逐字节一致。独立 HTML 和通用打包器的导入约束没有改动。
- `--br-quality 0..11` 和 `--gzip-level 0..9` 默认 5 和 6。每个块只有一个内容地址，另存两种传输副本。浏览器或 Ink 自行给出 `Accept-Encoding`，本机服务按权重选 br、gzip 或 identity，设置 `Vary` 和相应的 `Content-Encoding`。运行端验证**解码后**的长度、逐块摘要和整动作顺序摘要。宿主返回压缩体或解码失败时，最多再试一次 identity 路径。HTTP 错误、取消、超时不重试。可用 `--identity` 直接取原始字节。没有外部动作会传给 Wasm 编译器。
- `--trace` 仅供诊断，在 Ink 控制台输出 `M3ACTION` 事件及用量。请求计数来自逻辑块读取，`negotiated` 和 `identity` 是尝试次数。实际传输编码和响应体长度取自服务端记录，不包含 HTTP 头。

## 内容布局

| 配置 | 核心可离线播放 | 可选数据 | 控制 |
| --- | --- | --- | --- |
| stock、buffered | 360 Hello | 7 个动作的 60 Hz 紧凑姿态 | 上下切动作，左右转向，R 回内置 |
| r2、r2-zoom、b、timed | eye-v3 Hello | 7 个动作的独立姿态，与 360 分开校验 | 同上，保留各自的原渲染器 |
| taichi | 第 1 式 300 帧 | 第 2 至 24 式，原 30 Hz 差分关键帧 | 上下换式，左右转向，R 复位 |
| gym | 太极全套及三套人物 | 拳击、跑步、跳绳 | 原菜单、换装、固定和头动视角 |

360 和 eye-v3 的实验页只循环当前动作，避免自动跳入未加载的表。前两类保留原内核、完整线性内存容量和需要的可见性表，只替换已核对的最后一个动作数据段。太极每式首键重新锚定，保留插值终点。23 条额外边界共重复 9,936 字节关键帧和 2,576 字节目录，以便单式随机访问。运动馆去掉原 `motion.wasm` 数据容器，仅保留容量描述和校验元数据。体积下降不代表等比例减少 Wasm 内存或冷启耗时。

`actions/manifest.json` 为共享库，`assets/manifest.json` 是每个应用的子集。保留原 `format:1`、包版本和 SHA-256。新增 `schema`、`kind`、`clips`、`core`、块偏移、编码及各传输副本的长度和摘要。块从每个资源的零位置独立切分，默认 65,536 字节，尾块允许短。Ink Web 不能直接把 JSON 当脚本导入，页内编译固定的解码后校验信息。检查器从仓库资产重新导出期望布局，核对页内信息、原始数据、传输体、解压上限以及实际包回读目录。不要从下载的清单动态选代码、文件名或写地址。

## 缓存边界

Ink Web 0.21.1 自身的 OPFS 在同一宿主重建视图时可用，本机实测整页刷新后丢失。要在 Chromium 进程重启后离线重开，构建加 `--browser-cache`，宿主在 `openBundle` 后、允许选动作前用下列接线。可先呈现核心首帧。传入来自已验证 AIX 的清单，使用同一安全来源和浏览器配置。一个来源的 `mono3d-actions` 目录只开一个写入端。

```js
import {connectActionCache} from './tools/aix-layers/browser.js'
const manifest=JSON.parse(new TextDecoder().decode(files['assets/manifest.json']))
const cache=await connectActionCache(view,manifest)
try{
  // 允许用户选择动作，保持视图运行。
}finally{
  await cache?.dispose()
  view.destroy()
}
```

桥接使用真实的 `Page.postMessage`、`onMessage` 和 `InkView.dispatchMessageEvent`。仅接受已登记的摘要和长度，分片上限 64 KiB，消息等待上限 5 秒。宿主存储不可用或未接线时，回落到 Ink 存储或有界 RAM。无可用 SHA-256、取消能力或动作源时，保留当前画面并显示不可用。隐藏或压力回收取消候选，清空可选 RAM，保留正在播放的单条动作。卸载清除当前动作引用及待处理消息。持久存储的 4 MiB 预算独立核算，压力不会清空已验证持久分片。浏览器清站点数据、换来源或换配置后不保证命中。

## 复测

```sh
node --test tools/aix-layers/*.test.mjs
node tools/aix-layers/soak.mjs
node --expose-gc tools/aix-layers/soak.mjs
python3 tools/aix-layers/ink-web.py "$work/baseline" "$work/layered" "$work/probe" "$work/browser" --pairs 8 --faults
```

- 浏览器脚本使用本机已安装的 Python Playwright、Chromium 和 SDK。仅访问回环地址，使用全新临时配置。可传 `--only cold` 或 `--only cache`。浏览器中的官方 Reader 绑定与 Wasm 原样加载，初始化时只适配它的单次同步文件读取。每次冷启均从真实 AIX 字节解包，在 SDK 加载完毕后断网。首帧后将浏览器回读的每个文件与构建回读的 SHA-256 逐一核对。
- `cold.json` 每类抽一个中文配置，AB/BA 交替，每个样本新建浏览器上下文。主指标 `totalMs` 从内存中 AIX 校验清单、解包、创建 Ink 视图，直到同步画布回读在中心区域检测到至少 3,000 个绿色像素。另列 `readerMs`、`openMs` 及从 `openBundle` 到同一首帧的 `appMs`。不含 SDK 下载初始化、从磁盘取包、可选下载或缓存桥接。浏览器进程及系统缓存可复用。报告配对差值中位数、范围和新版较快的次数。首帧有帧调度及像素回读误差。
- `cache.json` 每个中文配置先在线选择一个实际动作，关闭 Chromium 后复用该项目的浏览器配置，在断网状态重开同包并重新选择。要求命中所有动作块，客户端和本机服务均零动作请求。`--faults` 在四个代表项目的临时 OPFS 中分别截断一片或翻转一个字节，确认断网时保留核心，恢复后只请求坏片。失效缓存的离线尝试与健康缓存的零请求分开统计。
- Node 长测每类预热 100 轮，再分 10 批各 100 轮。每轮检查缓存字节、装配、任务、等待消息和离线命中，另做 100 次加载中取消。每批销毁并重建对象。持久目录为只读夹具，实存储另见浏览器测试。可单独传 `gym` 或 `tables` 定位分量。常规与显式 GC 各用独立进程，记录 RSS、堆、external 和 ArrayBuffer 峰值及空闲 250 ms 后样本。脚本内增长线是本地诊断阈值，波动和未结算的原生工作须结合原始曲线判断。
- 本工具没有修改入口、默认发行、CI、已入库生成文件或设备状态。恢复原版只需继续使用原发行命令。真机回环可达性、宿主持久化、热量、佩戴体验及耗电需另行实测。

### 排查断网恢复时的请求中止

缓存验证另存 `network.json`。按配置、会话和请求编号关联事件，同一地址的两次尝试各有编号。时间线的 `us` 是本会话开始后观测到回调的微秒数，`responseStart`、`responseEnd` 是浏览器给出的请求相对毫秒数。响应头长度仅代表传输体。应用的 `app-ready` 表示已经过校验和选择，无法精确定位每个字节抵达的时刻。记录器不读取响应体，不保存完整地址、凭据或设备信息。

健康离线重开仍要求零动作请求。只将指定坏片在故障断网阶段的 `net::ERR_INTERNET_DISCONNECTED` 标为预期。联网传输必须收到 HTTP 200 和唯一的 `requestfinished`。即使应用校验通过，`requestfailed`、缺失终态或重复终态仍使网络检查失败。功能结果和网络记录分别保留。

复用上述三个构建目录与同一版本 SDK。以下两轮各使用新目录，串行交换配置及故障顺序。显式指定的中文配置都会做两类故障，省略选项时沿用原覆盖范围。

```sh
python3 -B tools/aix-layers/ink-network.test.py
nice -n 18 python3 tools/aix-layers/ink-web.py "$work/baseline" "$work/layered" "$work/probe" "$work/check-a" --only cache --faults --cache-profiles timed,taichi,b
nice -n 18 python3 tools/aix-layers/ink-web.py "$work/baseline" "$work/layered" "$work/probe" "$work/check-b" --only cache --faults --cache-profiles b,taichi,timed --reverse-faults
```
