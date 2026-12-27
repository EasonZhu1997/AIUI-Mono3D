# 资源预算与生命周期

[动作库会话](../examples/assets/session.js)把选择槽、加载器、Web 读取器和缓存登记在同一个[预算器](../lib/resource-budget.js)中。[演示页面](../examples/assets/demo.html.in)在进度更新时读数，切换完成后检查预算，重开前等待旧写入关闭。渲染循环不采样内存。原有 `AssetLoader.stats` 计数对象、`store.stats()` 和 [`createResourceLifecycle`](HOST-COMPATIBILITY.md) 都能独立使用。

## 接入

```js
import {createResourceBudget} from './lib/resource-budget.js'
import {AssetLoader,AssetSlot} from './lib/assets.js'
import {memoryStore,webReader} from './lib/asset-io.js'

export function openScene({manifest,version,base,initial,layer,controller,events,onError}){
  const read=webReader(base,{maxChunkBytes:512*1024})
  const store=memoryStore({maxBytes:4*1024*1024})
  const loader=new AssetLoader(manifest,{version,read,store,maxBytes:8*1024*1024})
  const slot=new AssetSlot(initial)
  const budget=createResourceBudget([
    {kind:'slot',resource:slot},
    {kind:'loader',resource:loader},
    {kind:'io',resource:read},
    {kind:'spatial',resource:layer},
    {kind:'cache',resource:controller,name:'eye'},
    {kind:'store',resource:store}
  ],{limitBytes:16*1024*1024,events,onError})
  return {slot,loader,budget}
}
```

调用方将这里列出的实例交给场景管理。只登记实际使用的组件。若传入的 `layer` 或 `controller` 已由外部管理，描述符加上 `owned:false`。不要将同一个事件源同时交给预算器和正在被它驱动的对象。

- 应用开始或重新显示时调用 `await budget.show()`。加载可用 `await slot.select(loader,id,{prepare})`。切换完成后在可中断的边界调用 `const s=await budget.enforce()`。检查 `s.incomplete` 和 `s.overBytes`，确认是否已经达到目标。
- 内存告警用 `await budget.pressure()`，页面隐藏用 `await budget.hide()`。后者优先调用资源的 `hide()`，缺少该方法时调用 `pressure()`。有足够内存后调用 `await budget.resume()`，支持组件的 `resume()` 或 `resumeCache()`。加载器和读取器允许下次直接发起新请求。
- 预算器内部启用生命周期选项 `resumeCache:true`。直接使用 `createResourceLifecycle` 时默认为关闭。取方法时若同步收到相反意图或销毁事件，会放弃旧调用及尚未读取的回退方法。显隐与压力分别判定，显示页面不会自动解除内存限制。
- 卸载时 `await budget.dispose()`。同步取消回调或退订回调再次调用 `dispose()` 时拿到相同的 Promise。所有者自行关闭上一份会话后再打开同一 OPFS 目录。已经释放的预算器不再接收事件，也不再持有登记表。
- `events` 支持宿主内存告警和可见性变化。热状态与低功耗按需传给 `onThermal`、`onLowPower`。清理错误进入 `onError(error,action)` 和 `lastError`。所有清理都会尝试，直接调用仍会拒绝，调用方应处理失败。

## 计量与所有权

数值单位为字节，1 MiB 等于 1,048,576 字节。组件在分配处执行自身限制。聚合的 `limitBytes` 是显式检查点的回收目标，默认 `Number.MAX_SAFE_INTEGER`，允许设置为零。检查点之间可能短时超过目标。采集不触发目录扫描、GC 或传感器权限请求。

| `stats()` 字段 | 解释 |
| --- | --- |
| `bytes`、`peak` | 各自有资源同次读数之和，以及历次采样总量的最大值。组件历史峰值出现时刻可能不同。 |
| `limitBytes`、`overBytes` | 回收目标与当前已知超额。固定内存可能无法通过压力回收，处理后仍可读到超额。 |
| `borrowedBytes` | 仅观察的外部资源之和，单列供资源所有者核对。 |
| `persistentBytes`、`persistentKnown` | 自有 OPFS 最近一次已知的文件字节和。冷开或写入结果不明时 `persistentKnown` 为假，精确核对调用 `await store.usage()`。 |
| `resources` | 按处理顺序排列的独立读数。每行有名称、类别、所有权、代管者 `managedBy` 和可用的数值、状态、错误摘要。 |
| `incomplete`、`blocked` | 自有资源无法报告合法字节时该行 `bytes:null`，总量仅含已知部分，`incomplete` 为真。释放、预算超额、计量不全或某自有资源阻塞时 `blocked` 为真。 |
| `pending`、`disposed`、`lastError` | 尚未结算的生命周期或预算检查次数、释放状态、管理操作最近错误。具体加载或读取故障请查看对应行。 |

优先读取同步 `resourceStats()`，其次读取 `stats()`。预算器只加总每个对象的 `bytes`，`wasmBytes`、`cacheBytes`、`prefetchBytes` 等是分项说明。同一对象按引用去重。显式重复登记时类别与所有权须一致。包装器和被包装对象有不同身份，登记最外层负责释放的控制器即可。例如眼部播放器由控制器报告缓存，外层质量控制器若已将线性内存和缓存计入 `bytes`，只登记这一层。

| 类别 | 持有范围与分配边界 |
| --- | --- |
| `slot` | 跟踪待完成的选择。正在播放的对象、已交付字节和 prepare 创建的对象归消费者。压力取消未完成选择，保留已选对象。 |
| `loader` | 计量在途拼装预留，受 `maxBytes` 限制。未传 store 时加载器自有 RAM 缓存，默认 4 MiB，可用 `maxCacheBytes` 调整。传 `store:null` 关闭缓存。外部缓存拒绝统计时 `cacheKnown:false`，仍可核对拼装预留。 |
| `io` | Web 和 Ink 读取器仍可作为函数调用。每次在途读取按解码后预期长度预留到摘要结束或取消。单片受 `maxChunkBytes` 限制。共用中的同一次读取只预留一份。原生整包缓冲、网络栈和未停止的宿主任务另计。 |
| `spatial` | 预备画布与快照各按 `width × height × 4` 估算。活动画布是必要输出，另计。空间层 `limitBytes` 默认允许两块，够一块时优先快照，少于一块时直接投影。 |
| `cache` | 读取控制器或缓存自身报告的字节。原生编译代码、画布驱动占用和未报告的内存池无法由 JavaScript 直接计量。 |
| `store` | RAM 统计实际持有的分片副本。OPFS 仅把读取与校验时的预留计入内存，文件计入持久用量，压力清掉索引并保留已提交文件。 |

加载器以 `resourceLinks()` 声明直接关联的缓存和可观测读取器。默认缓存随加载器自动登记，清理由加载器代管。注入的缓存或读取器默认为借用，只有实际所有者显式登记后才参与预算和回收。两个加载器共用同一 store 时，只登记一次 store。没有跨场景的全局注册表。更换依赖对象时建立新的资源组。

## 顺序与故障恢复

按上表顺序先停止生产新数据的任务，再释放预取、可选缓存和共享存储。同类按登记顺序。全量压力和释放按序同步发起，随后等待全部结算。一个慢存储不会延后其他资源开始清理。预算检查逐个等待并复测，达标即停。异步检查期间发生新的显示、隐藏、压力、恢复或释放动作时，旧检查不会继续释放后续对象。

- `webReader`、`inkReader` 和 OPFS 分片读取在取消后解除本次等待。迟到的响应不会重新写入，也不能发布到当前槽。原生任务可能继续执行。OPFS 冷启动的 `usage()` 若遇到压力回收或销毁，只读扫描可抛出 `AbortError`。排队中的写入和已经开始的删除仍按原顺序完成。写入要等待提交、校验或失败处理。
- 保持一个目录一个写入者。默认沿用专用目录中 64 个小写十六进制字符的文件名约定。与其他数据共用目录时，应和示例一样传 `managedKeys:manifest.assets.flatMap(a=>a.chunks.map(c=>c.sha256))`。清单以外的键即使形似摘要也不会参与扫描、读写、删除和配额计算，目录实际占用可能更大。
- 冷开时复核空片和摘要不符的旧片。修复前重新检查当前副本。写入被中断时清理本次未提交目标。关闭提交成功后，暂时无法读取或计算摘要的文件保留，下一次索引可复验。存储错误不改变在线字节原有的验证要求。
- 通过 `bindDisplay` 的禁用掩码会避开相应的原生属性读取。自定义 `bindContext` 优先于旧掩码，须由绑定器落实禁用规则。空间层和本地 Canvas Boost 适配器只请求需要的能力。上游快照未修改。

## 可复现对照

```sh
node --test tools/resource-budget.test.mjs tools/resource-budget-io.test.mjs
node tools/resource-budget-compare.mjs
node --expose-gc tools/resource-stalls.mjs
npm run test:assets
```

对照脚本从本地 Git 对象读取主线 `d5ecd1c6e0434b351838d002d15f4b6f971ed172`，校验树后用相同的 Misa 4,062 踏步动作、两个加载器和一个共享 RAM 缓存执行。画布为模拟对象。两块 200 × 256 RGBA 表面的估算合计 409,600 B。检查点目标取踏步缓存大小 218,000 B。基线在该点保留原有资源，新版显式调用 `enforce()`，两侧随后都执行同一个全量压力流程。

| 阶段 | 基线受管字节 | 新版受管字节 |
| --- | ---: | ---: |
| 加载并预取 | 627,600 | 627,600 |
| 预算检查点 | 627,600 | 218,000 |
| 完整压力 | 0 | 0 |
| 恢复并重新加载 | 627,600 | 627,600 |
| 释放完成 | 0 | 0 |

两侧全程主加载器从内存源读取 10 片，同伴离线请求 0 次。把两个加载器的 `cacheBytes` 和同一 store 的 `bytes` 直接相加会误报 654,000 B，实际只有一份 218,000 B。禁用快照后的原生属性读取从 1 次降到 0 次，重入释放由拿不到原 Promise 变为取得同一 Promise。上述数字描述可观测的受管资源，无法据此推算进程 RSS、设备剩余内存或帧率。

本轮 Node 24.14.0 实测覆盖真实 127.0.0.1 HTTP 回环、gzip 与离线命中，原有资产套件另核对 Brotli、原件传输和 1,350 帧逐像素一致性。受控挂起探针保留 12 项未结算宿主操作。首次验证发现 wx 取消后仍能追溯到控制器和加载器，改为在调用原生中止前断开两个回调，随后复测的 44 个被跟踪对象存活数为零。故障注入中的 wx、可控 OPFS 失败和画布均为模拟。

本机已安装 Python Playwright 和独立 Chromium 153 无头程序时，将 `MONO3D_CHROMIUM_153` 指向该 `chrome-headless-shell`，运行 `python3 -B tools/resource-budget-browser.py`。该脚本使用临时资料目录、禁后台联网、禁更新和域名解析，浏览器从启动起离线，页面和分片由本地路由直接提供。Chromium 153.0.8010.12 实测原生 OPFS 中预放一片截短数据后，四片共写入 188,400 B，重开后命中四片，额外请求 0 次，两个无关文件内容保持不变。此处覆盖同一浏览器会话内关闭与重开，不涵盖浏览器重启、断电、系统清盘、Ink 原生宿主或真机。

## 回退

无需调整播放时钟、采样和画面。只需事件转发时可恢复使用 `createResourceLifecycle([slot,loader,read,layer,controller,store],{events})`，只列出本场景拥有的实例。移除预算检查调用后，原有组件限制仍生效。回退会话时应先等待旧组释放，保留原有持久分片。
