# Mono3D 资源与宿主兼容性

本页记录资源加载、离线恢复和 showcase 的边界。原评审基线为 `4f6fe35`，本轮增量对照为 `1121170`。清单沿用 `format: 1`，缓存仍使用原目录和 64 位小写十六进制文件名。默认仍使用 stock，3DoF 依赖朝向。Canvas Boost 保留原接口。

## 接入

若需要聚合内存、分辨共享所有权或按优先级回收，参考[资源预算与生命周期](resource-budget.md)。下方的 `createResourceLifecycle` 仍支持原登记顺序，适合只需要统一转发事件的调用方。

[宿主能力模块](../lib/host-capabilities.js) 无依赖。导入不会打开文件、发起网络请求、申请权限或注册监听。挂载时探测一次，重新挂载时重新探测。

```js
import {probeStorage,probeTiming,createResourceLifecycle} from './lib/host-capabilities.js'
import {createShowcase} from './lib/showcase.js'
import {openAssetStore} from './lib/asset-io.js'
import {AssetLoader,AssetSlot} from './lib/assets.js'

export async function mount({ctx,draw,manifest,version,read,initial,events,onMode,onError,digest}){
  const caps=probeStorage()
  const store=await openAssetStore(caps.opfs?navigator.storage:null,{digest,onMode})
  const loader=new AssetLoader(manifest,{version,read,store,digest})
  const slot=new AssetSlot(initial)
  const scene=createShowcase(ctx,(screen,t)=>draw(screen,t,slot.current),{
    host:probeTiming(),onMode
  })
  const life=createResourceLifecycle([scene,slot,loader,store],{events,onError})
  return {slot,loader,life}
}
```

- 挂载完成且页面仍可见时调用 `await life.show()`。Web 可传 `events: {document}` 监听可见性变化。Ink Page 的首次 `onShow` 早于 `onReady`，用页面可见标记决定挂载后是否启动。`onHide` 调用 `life.hide()`，再次可见时调用 `life.show()`，`onUnload` 调用 `life.dispose()`。异步挂载返回时若页面已经卸载，直接释放新建对象。直接调用的 Promise 要处理拒绝。
- 只登记本页拥有的对象。相同引用只调用一次，按数组顺序同步发起，等全部结算再返回。某个对象失败仍继续清理其余对象，`onError(error, action)` 和 `life.stats().lastError` 可见失败，直接调用仍拒绝。隐藏优先调用各对象的 `hide()`，没有该方法时使用 `pressure()`。显式内存告警调用 `life.pressure()`，收到应用层可恢复信号才调用 `life.resume()`。仅注册需要该恢复语义的缓存或场景。共享存储由其所有者统一释放。
- `life.stats()` 包含待结算的生命周期调用数、销毁状态、最近错误和按登记顺序排列的各对象状态，优先使用 `resourceStats()`，否则调用 `stats()`。加载器的 `cacheBytes` 包含它所使用的存储，与同一存储自身的 `bytes` 不能相加。持久文件用 `await store.usage()` 单独统计。销毁解除订阅并清空登记表。
- `probeContext(ctx, scope)` 返回 `flush`、`desynchronized`、`createPattern`、`setTransform`、`putImageData`、`imageDataView`。后两项分别表示方法存在、构造单像素 ImageData 时保留了视图。实际提交 Wasm 视图仍要验证。探测不读写可见画布。
- `openContext(canvas, {desynchronized:true,onMode})` 在双参数调用抛错或返回空值时再试单参数。`tryPattern(ctx, source, onMode)` 创建失败时返回 null。两者分别报告 `desynchronized-unavailable` 和 `pattern-unavailable`，调用方可走直接绘制。最终取不到画布时由宿主处理。
- `bindContext(ctx)` 在挂载时返回能力快照和已绑定接收者的 `submit`、`setTransform`、`beginPath`。缺少提交方法时使用 `submit?.()`。原生提交自身抛出的错误仍会传播。`probeTiming(scope)` 提供该绑定器，只暴露可取消的 RAF 和定时器对。时钟按宿主 `now`、`performance.now`、`Date.now` 依次选择。默认环境还支持 Ink Page 的词法定时器和 `Canvas`，显式传入隔离作用域时不会借用外部绑定。
- `bindDisplay(ctx, host)` 优先使用宿主绑定器，兼容旧版掩码。绑定器应遵守第二参数中的禁用项，方法与能力在挂载时确定，重建上下文须重新挂载。`bindSubmission` 只请求当前路径所需的能力。RG 直出和 eye-v3 未绑定时用 `submitContext` 支持逐帧替换，Stage 保留绑定后可替换提交方法的语义。禁用时不读原生提交方法。缺失的可选方法按原自动提交路径处理，真正的提交调用失败交给原错误处理。
- 自有调试程序可在 `trace.surface(ctx, trackFlush, mask)` 第三参数显式传入已知的禁用项。仅将 `trackFlush` 设为 false 会保留透传。创建诊断包装器后才提供的限制无法追溯阻止先前的探测。能力不明时保留原路线，不能从探针、计时或回读成功推断画布独占、内容持久或上传已消费。异步持有上传的 eye-v3 宿主应声明 `retainsUploads:true`。探测不自动开启局部清除、保留画面或借用 Wasm 视图。
- 空间层用 `openTile` 打开局部画布，`tryPattern` 失败时放弃可选快照。选项被拒、无可用快照、首次填充失败、无法预取分别报告 `desynchronized-unavailable`、`pattern-unavailable`、`pattern-failed`、`lookahead-unavailable`。`stats().fallback` 保留最近降级原因。动态页隐藏时关闭当前层，释放姿态缓存、预备画布和快照。压力回调即使发生在创建画布或快照期间，返回的旧对象也不能重新入缓存。解除压力后动态播放器显式调用 `resumeCache()`，独立空间层调用 `resume()`。
- [Canvas Boost 适配器](../lib/canvas-boost-host.js) 把真实画布传给宿主的图案或拷贝方法，保留共用上下文检查。浏览器自动提交、旧版单参数上下文和图案失败时的图像拷贝都有专项覆盖。上游 MIT 快照、许可、调度和摘要保持原样，第三方源码内部仍有独立调用。
- showcase 和 Gym 支持传入 `host: probeTiming()` 或旧版 host。showcase 在自动提交画布上报告 `no-flush`，可选清理操作不完整时报告 `limited-context`，缺少可取消调度器时报告 `no-scheduler` 并只在显示、状态变化和主动失效时绘制。普通暂停不保留定时器或双缓冲。双缓冲的 `bytes`、`peak` 按两块 480 × 352 RGBA 估算，未计原生额外分配。内存告警后即使隐藏再显示也保留直接模式，明确调用 `resume()` 才尝试恢复请求的模式。
- `probeStorage(navigator, scope)` 只检查 OPFS、Web Crypto、流读取与朝向传感器入口。操作时仍要处理权限、配额、无流响应和运行时异常。缺少 Web Crypto 时由应用提供可信的 `digest(bytes)`。无法校验外部字节时拒绝加载。Gym 原有包内降级保留。
- `bindHostEvents(source, handlers)` 可选接入 `onMemoryWarning`、`onVisibilityChange`、`onFocusChange`、`onThermal`、`onLowPower`。由应用适配器提供 `onX(listener)` 并返回退订函数，或提供配对的 `offX(listener)`。可见性传入布尔值，未提供时尝试 DOM 的 `visibilitychange`。焦点事件传入布尔值，缺省尝试 `document.defaultView` 的 `blur` 和 `focus`。失焦时停止方向传感器和确认操作，重新获焦并校准后才接受头部输入。旧 Ink 宿主仍须转发生命周期。参见[播放恢复和头部方向验证](PLAYBACK-RECOVERY.md)。热状态和低功耗事件保持原始载荷，具体响应由应用决定。卸载时调用返回的退订函数。Ink Page 可直接在 `onHide`、`onShow`、`onUnload` 转发这些动作，无需假设设备有事件订阅 API。
- 传给 `createMono3DPlayer` 或 `createEyePlayback` 的 `events.onLowPower` 接收布尔值。手动、宿主与温控各自持有限速，只有全部解除才释放外部上限。可在 `stats().powerHints` 查看各来源。温控适配器接收 `hot/serious/severe/critical/emergency/shutdown` 降档，接收 `normal/nominal/fair/light/none` 解除。Android 热状态枚举按 3–6 限速、0–1 解除、2 保持处理。可传枚举值或 `{androidStatus:3}`，文本可放在 `state` 或 `status`。请勿传入摄氏度、原始传感器数值或其他平台的数字枚举。未知状态不修改现有限制。
- Ink 或 Web 可显式传 `events:{onLowPower:batteryPower(navigator)}`。此适配器订阅 BatteryManager 的 `levelchange` 和 `chargingchange`，未充电且电量 ≤15% 时限速，恢复充电或电量 ≥25% 时解除。阈值可通过 `{enter:.15,exit:.25,onError}` 配置。销毁后忽略迟到的异步结果。无此能力时不轮询。温控仍由应用提供，不从电量推断。详见[持续负载判据和各档预算](../examples/characters/misa-eye-v3/PLAYBACK.md)。

### Canvas Boost 的五个可选调用点

[上游快照](../vendor/canvas-boost/canvas-boost.js) 保留原样。下表只描述 `createShowcase` 经适配器进入的路径，业务直接调用原生画布或独立导入上游库须自行约束。

| 行 | 调用 | 受控路径 |
| --- | --- | --- |
| 22 | 双参数 getContext | 上游得到包装画布。旧 host 明确给出 `desynchronized:false` 时，原生备用画布只收单参数。主画布现有属性为 false 本身不代表禁止创建选项。 |
| 75 | 描边探针 flush | showcase 从未启用 `checkStrokes`，不会执行探针。 |
| 199 | 屏幕 flush | 代理只用绑定的 submit。显式禁用时直接绘制，暂停和失效重绘同样遵守。 |
| 212 | 生成图案 | 明确禁用 createPattern 时跳过，走真实源画布的 drawImage 或原有直接绘制回退。 |
| 365 | 排队的备用画布 flush | 自定义绑定器存在时，每个原生备用上下文仅用一个代理排队，提交只经绑定的 submit，绘图回调仍拿到原生对象。同一画布的两槽仍触发共用检查。禁用或绑定失败走 `no-offscreen`，提交抛错走 `flush-failed`，均回退直接绘制。 |

只提供 `probeContext(ctx)` 的旧宿主可以按画布返回禁用掩码。`bindDisplay` 遇到 `flush:false` 或 `createPattern:false` 时，连相应的原生属性也不会读取。未指定的项仍按画布实际能力探测。若有 `bindContext(ctx)`，以绑定器返回的 submit、canSnapshot 和可选 allowDesynchronized 为准。注册后的能力变化需要重新挂载。定向回归在 `tools/host-scene-adapters.test.mjs`，覆盖主屏和备用画布上读取或调用就抛错的属性。

## 读取和恢复

1. `webReader` 的流式与整包路径、`inkReader` 都检查 HTTP 200、二进制类型、解码后长度和 SHA-256。单片上限 `maxChunkBytes` 默认 512 KiB，若自定义更大的片长，要为加载器、传输和 OPFS 同时配置。默认超时 15 秒。可单独为读取器注入 `digest`。
2. 无流时，明确为原件且编码头可见的超长响应会在读取前拒绝。压缩响应的 Content-Length 和跨域隐藏的编码信息不能用于推断原始长度。无流与 wx 的宿主仍可能先缓冲整个响应。只使用可信来源和小分片，应用层无法限制这部分原生分配。
3. 一个缓存目录使用一个写入实例。首次写入或 `usage()` 建索引时，逐片核验旧文件，清理空文件与确认摘要不符的分片。保留其他文件，超过单片上限的旧文件按实际大小计入预算且不读入内存。无法读取或校验时保留原件。拒绝清理时索引报错，下一次操作重新尝试。
4. 同一摘要下的完好文件直接复用，写入前重新检查目标。创建写入流、写入或关闭失败时，尝试中止写入并清理未提交的目标。关闭成功后，回读失败会保留无法核实的文件。清理失败不能覆盖最初错误。加载器仍可返回已验证的在线字节，通过 `stats.storageErrors` 和 `stats.writes` 区分持久化结果。传入 `managedKeys` 可将核验、读写和清理限制在清单列出的摘要内。
5. `offline:true` 禁止网络请求。失败保留 slot 的上一个可用对象。再次选择时只取缺失或损坏的片，编码顺序和重试轮数沿用原设置。旧请求被取消后返回 `AbortError`，即使外部 Promise 不结算也能切换。宿主必须自行终止不响应取消的原生工作。
6. `slot.pressure()` 取消待处理选择并保留当前对象。`await loader.pressure()` 取消加载并释放自有 RAM 缓存。显式传入的共享存储由所有者调用 `await store.pressure()`，内存存储清空，OPFS 仅丢弃索引。`dispose()` 后不可再选取或加载。`loader.stats` 保持原对象接口，`resourceStats()` 单独返回拼装、RAM 缓存、峰值、队列、阻塞和最近加载错误。已交付对象、Wasm、宿主传输和持久化大小另计。
7. `webReader` 可传 `onMode(mode,reason)` 区分 `stream` 和 `buffered`，也可用 `requireStream:true` 在宿主只支持整包读取时提前拒绝。默认继续兼容整包。已消费或已锁定的响应拒绝复用。取消后才送达的响应和 HTTP 错误响应会尝试取消未锁定的响应体。已取得的 reader 只由本次读取负责释放。
8. `openAssetStore(storage, options)` 是显式选择的持久化入口。只探测能否打开目录和必要方法，首次写入或查询用量时才扫描。打开失败返回有上限的 RAM 缓存，并用 `onMode('memory',reason)` 报告。默认 RAM 上限取持久预算和 4 MiB 中较小者，可用 `memoryBytes` 单独指定。原 `opfsStore` 仍按需打开，失败后允许重试。两类存储的 `dispose()` 都等待已有写入，清空内存和句柄引用，不删除已提交的持久数据。

### 运动馆的隐藏与恢复

用 `readChunk` 启动，依次执行 `await gym.show()`、`await gym.select(2,0)` 后，当前动作慢跑有 4 片。对照版本隐藏时保留了 201,600 字节自有 RAM 副本和两个角色，受预算与角色容量限制。本轮隐藏时只保留当前角色及其可播放动作，释放其他角色和可选分片缓存。空闲 RAM 立即清空，有排队写入时以 `await gym.hide()` 为完成边界。恢复和同动作换装继续使用当前动作，不增加这 4 次请求。隐藏期间不提交帧。

隐藏时中断的目标在下次显示时重试。显式 `pressure()` 放弃待切换意图，保留已显示的角色。旧异步结果不得发布，即使在取消回调中再次选择也由最新选择生效。销毁后角色数为 0，`report().assets` 为 null，表示已无加载器可查询。上层持有的文件、当前姿态与过渡源、宿主尚未结束的读取都不能用 `cacheBytes` 推算。

## 兼容矩阵

以下逐行对应 `2342870` 之后的本地候选回归。全部采用离线替身或静态检查，未启动设备、浏览器、SDK 或 AIX。每行只证明链接断言的边界。真实宿主状态见下方历史记录。用 `node --test tools/host-matrix.test.mjs` 可核对行、源码位置和测试名，执行断言还需运行链接的测试文件。

<!-- host-matrix:start -->
| 编号 | 宿主与范围 | 如何探测 | 降级或拒收条件 | 本版验证 | 离线断言 |
| --- | --- | --- | --- | --- | --- |
| API-PROBE | 共用能力入口 | 六项画布和四项存储、传感器入口 | 探针异常时报告不可用，不主动写画布或启动传感器 | 模拟，待实测真实 API 和权限 | [host-capabilities:16](../tools/host-capabilities.test.mjs#L16) |
| RG-SENSOR | Rokid AI glasses · 3DoF | 校验方向传感器、焦点和校准状态 | 失焦停传感器并拒绝输入，恢复后重新校准 | 模拟，待实测权限和焦点 | [head-direction:72](../tools/head-direction.test.mjs#L72) |
| RG-INK | Rokid · Ink Canvas | 屏幕禁用提交、图案和备用面 | 报告 no-flush，播放、暂停及失效重绘均不调用禁用方法 | 模拟，待实测原生呈现 | [host-scene-adapters:194](../tools/host-scene-adapters.test.mjs#L194) |
| RG-UPLOAD | Rokid · ImageData | 独占、同步、构造器别名及实际 put | 只有明确授权才可借用，拒绝视图则用原生图片 | 模拟，待实测异步读取及合成器所有权 | [eye-live-upload:76](../tools/eye-live-upload.test.mjs#L76) |
| RG-UNKNOWN | Rokid · 未声明上传寿命 | 由绑定器核查实际申请的选项 | 不申请别名，不自动启用共享视图或保留画面 | 模拟，待实测合成器所有权与读取寿命 | [host-mount:108](../tools/host-mount.test.mjs#L108) |
| RG-CLOCK | Rokid · 直绘截止时间 | 模拟 performance.now 接收者和缺取消函数的 RAF | 回退至配对定时器，按时钟推进，隐藏后旧回调失效 | 模拟，待实测实际唤醒间隔和节拍抖动 | [host-window:9](../tools/host-window.test.mjs#L9) |
| RG-RAF | Rokid · RAF 配对 | 分别提供完整和不完整的请求与取消对 | 只启用成对 RAF，句柄 0 也须释放，拒绝隐藏后的旧回调 | 模拟，待实测系统取消语义 | [host-window:53](../tools/host-window.test.mjs#L53) |
| RG-TRACE | Rokid · 诊断计时 | 交叉测试显式开关和是否计时 | 禁用不读，允许时实际提交一次，仅启用计时才累计钩子时长 | 模拟，待实测实测扰动和合成延迟 | [host-window:73](../tools/host-window.test.mjs#L73) |
| RG-OPFS | Rokid · OPFS | 注入写打开、写入、关闭、短片与等长损坏 | 拒绝坏片并保留邻片，故障解除后手动重写成功 | 模拟，待实测实际断写和重启 | [resource-boundaries:166](../tools/resource-boundaries.test.mjs#L166) |
| RG-AIX | Rokid · AIX 源页 | 检查静态和 Cube 页导入清单、UTF-8 字节 | 接收 131072 B，拒绝多 1 B 或未知导入 | 源码静态检查，待实测打包、安装和冷启动 | [host-templates:30](../tools/host-templates.test.mjs#L30) |
| INK-WEB | Ink Web 0.21.1 | 注入词法定时器、取消函数及 Canvas | 句柄 0 可取消，隔离作用域不借用外部定时器和画布 | 模拟，待实测本版 SDK | [host-resource-lifecycle:92](../tools/host-resource-lifecycle.test.mjs#L92) |
| INK-PARK | Ink · 缺少可取消调度器 | 仅提供 RAF 请求，不提供任何完整调度对 | 报告 no-scheduler，显示和主动失效各绘制一次，隐藏时不绘制 | 模拟，待实测Ink 事件循环 | [host-resource-lifecycle:125](../tools/host-resource-lifecycle.test.mjs#L125) |
| WV-READ | 旧 Android WebView · 无流 | 模拟响应体缺 getReader、解码字节长度及摘要 | 回退整包，短读、超长、等长损坏均拒收，要求流时提前失败 | 模拟，待实测旧版原生响应 | [host-window:98](../tools/host-window.test.mjs#L98) |
| WV-CANVAS | 旧 Android WebView · 画布 | 模拟拒绝双参数上下文、图案访问异常或快照为空 | 单参数重开，降级到直接拷贝，记录原因并释放可选缓存 | 模拟，待实测旧版原生画布 | [host-scene-adapters:77](../tools/host-scene-adapters.test.mjs#L77) |
| WV-MASK | 旧 Android WebView · 画布禁用项 | 旧掩码禁止图案和 desynchronized | 不读图案，备用面仅传一个参数，从首个源画布拷至原点 | 模拟，待实测旧版限制 | [host-window:114](../tools/host-window.test.mjs#L114) |
| CHROME | 桌面 Chrome | 检查显式提交方法及暂停后的失效 | 没有 flush 时直接绘制，恢复时重画 | 模拟，待实测正式客户端 | [resource-boundaries:93](../tools/resource-boundaries.test.mjs#L93) |
| SAFARI | 桌面 Safari | 尝试打开已声明的 OPFS 目录 | 拒权时报告原因，回退至有上限的会话内存 | 模拟，待实测正式客户端与隐私模式 | [host-resource-lifecycle:274](../tools/host-resource-lifecycle.test.mjs#L274) |
| FIREFOX | 桌面 Firefox | DOM 可见性和加载任务的取消 | 隐藏时取消未发布工作，丢缓存，保留当前对象 | 模拟，待实测正式客户端 | [host-capabilities:106](../tools/host-capabilities.test.mjs#L106) |
<!-- host-matrix:end -->

全文搜索仍能在锁定的 Canvas Boost 内看到原生调用，独立安装的技能模板也保留本地单次读取。基准夹具的提交计数、浏览器诊断包装、应用代理与生成物中的副本需分别核对。上游文件未修改。不能据自有运行层的封装宣称全仓仅剩一个调用点。

### 既有引擎和模拟记录

以下为 2026-12-26 至 27 日的本机验证，平台为 macOS arm64。WebKit 为 Playwright 引擎。Ink Web 为 Chromium 中运行的 SDK。无流路径使用实际 fetch 响应配合隐藏 body 的适配器。残片场景在测试目录写入摘要不符的单字节文件，再核对索引。受控残片不等同于设备断电。

| 宿主 | 能力与回退 | 验证状态 |
| --- | --- | --- |
| Chromium 148 | 无 flush，直接提交。ImageData 保留视图 | 播放、暂停、重绘、恢复，gzip、无流、OPFS 残片清理和重开通过 |
| WebKit 26.4 持久会话 | 无 flush，直接提交。无朝向传感器入口 | 同上。两个浏览器均实跑 Misa 4,062 示例，踏步与慢跑各 2 次请求，离线组合与刷新后均 0 次，缺片保留上一动作 |
| WebKit 26.4 临时会话 | OPFS 入口存在，打开目录报 UnknownError | 新入口报告 RAM 回退，在线读取成功，隐藏释放后离线明确报缺片，请求 0 次 |
| Ink Web 0.21.1 | 显式 flush、词法 Canvas 与定时器，ImageData 视图探测为假。OPFS 同步迭代 | showcase、流式、gzip、无流和 wx 均通过。双缓冲估算用量按告警、恢复、隐藏依次为 1,351,680 → 0 → 1,351,680 → 0 字节。残片清理后用量 0，写入 3 字节，重开命中且请求 0 次 |
| 旧 Android WebView | 可能无流、无 pattern、拒绝双参数上下文 | 两个专用测试文件覆盖模拟回退，未测设备 |
| Chrome、Safari、Firefox 正式客户端 | 按实际画布与存储能力选择路径 | 未逐一实测，Chromium 和 WebKit 结果仅覆盖上列引擎 |
| Rokid 眼镜与原生 Ink | 保留 stock、包内动作和 3DoF 降级。按宿主事件回收资源 | 尚需实机断写重启、跨进程缓存、传感器权限、温控与 1 小时和 4 小时运行验证 |

### 23b5b81 的 OPFS 跨会话补测

| 真实引擎 | 隔离条件与结果 |
| --- | --- |
| Chromium 148 | Playwright 1.60.0 强制离线，内存应答唯一空文档。四次串行启动通过，关闭测试页后正常退出浏览器。 |
| WebKit 26.4 | 强制离线时原生文件读回失败，未通过。另在仅允许回环空文档、拒绝其余请求且不启用强制离线模拟的对照中，关闭专用上下文后重启，四次启动通过。不能据此判断真实 Safari 断网表现。 |

两组通过的持久会话均复用各自全新资料目录。真实 `write()` 完成、尚未调用原生 `close()` 时中断，重启后目录有 7 项。目标为零字节占位，离线只命中邻片，目标明确报缺片，动作请求 0。首次 `usage()` 只计邻片 31,664 B 和独立有效键 24 B，共 31,688 B。仅清除占位并补写目标一次，四个未知文件（含临时后缀）和父目录见证文件均保留。另一个目录在原生关闭完成、读回摘要尚未交给索引时中断，重启后无需补写。两目录分别仅凭清单命中两片、动作请求 0、写入 0，整动作 97,200 B 的 SHA-256 一致，用量各 97,224 B。等长损坏和截至 1,234 B 为外部注入，各仅回填坏片一次。WebKit 用显式 `truncate(1234)` 制造短文件。

两个引擎均无原生 `flush`，报告 `desynchronized: true`，图案、带偏移的 ImageData 和不可扩展上下文写入均经像素读回。仍以实际宿主能力与操作结果决定回退。拒权、旧式单参数画布为模拟。真机停测，未验证原生 Ink 或断电。

最小复核无需动作数据。在隔离 WebKit 持久上下文打开回环空文档，拒绝其他请求。用 `context.set_offline()` 依次设置真、假、真。在首轮以 OPFS 的 `createWritable()` 写入 UTF-8 文本 `independent OPFS witness` 并关闭。每轮对同一文件重新 `getFile()`，确认 `size === 24`，再调用 `arrayBuffer()`。结果依次为 `NotReadableError`、24 B 内容一致、`NotReadableError`。

## 复验与集成

```sh
node --test tools/host-contract.test.mjs tools/host-mount.test.mjs tools/host-templates.test.mjs tools/host-matrix.test.mjs
node --test tools/head-direction.test.mjs tools/eye-live-upload.test.mjs
node --test tools/host-resource-lifecycle.test.mjs tools/gym-resource-cycle.test.mjs tools/host-scene-adapters.test.mjs
node --expose-gc tools/host-resource-soak.mjs
node --expose-gc tools/playback-soak.mjs
node --test tools/resource-boundaries.test.mjs tools/host-capabilities.test.mjs
npm run test:assets
node examples/assets/bench.mjs
node examples/assets/demo.mjs
```

- 基线无流读取接受了声明 3 字节、实际 11 字节或 2 字节的回复，也接受等长损坏。无 flush 时启动与暂停重绘都会报错。将 `resource-boundaries.test.mjs` 单独放入基线副本执行，19 项中 1 项通过、14 项失败、4 项超时。
- `test:assets` 已包含边界、能力、运动馆资源循环、宿主生命周期和场景适配器测试。能力模块经 `aiui-mono3d/host-capabilities` 和根入口导出。重新构建独立 showcase 页面时须同时列入 `lib/host-capabilities.js`、`lib/canvas-boost-host.js`、原始 Canvas Boost 和 `lib/showcase.js`。仓内专用构建器已接线。
- Gym 继续以 `// Optional HTTP transports` 为裁剪边界，离线包不引入联网权限。回退时同步撤销源码、集成接线和离线页，保留原有缓存目录。
- 资源分支三个专项在 Node 22.24.0 和 24.14.0 各通过 25 项。运行 `npm run soak:resources` 可复测真实慢跑分片与模拟 OPFS 快照，暖机 100 轮，再做 1,000 轮。每轮核对选择槽、缓存、队列、监听、持久用量 201,600 字节和离线 0 请求。每批显式 GC 后相对暖机采样的峰值增长门槛为堆 4 MiB、数组缓冲 1 MiB、RSS 64 MiB，仅用于本地回归。
- `spatial`、RG 直出、eye-v3、showcase、sequence、hybrid、dynamic、motion、cube-lab 和 RG 对照页使用能力层。旧 replay 与 Gym 独立打包的共享模块清单均包含 `lib/host-capabilities.js`，分别使用 `submitContext` 和 `bindDisplay`。统计自有调用点时区分实际调用、注释、浏览器空操作的接口定义和上游快照。
- Ink Web 0.21.1 本轮检查的 wx 模块未提供 `onMemoryWarning`、`onThermal` 或 `onLowPower`。仅消费应用明确提供的事件，未据电量猜测温控状态。设备端中断写入重启、1 小时与 4 小时续跑、温耗、AIX 体积及冷启动对比需单独验收。

## 播放器的可选显示回调

`createPlayback` 将可选的请求和取消端分开处理。挂载时只读取一次各自的访问器，Ink 词法绑定也遵守这个规则。直接传入的普通方法支持在同一挂载期内替换，包括实例覆盖原型。访问器或已绑定的 `probeTiming` 适配器需要销毁并重新挂载来切换来源。请勿在运行中将普通属性改写成单读访问器。请求端缺失或禁用时不读取消端。取值抛错或只有一端时只用定时器。注册调用抛错则通过原错误回调报告一次，定时器继续运行。直接传入宿主时，必需的时钟与定时器仍在调用时读取。

同一请求方法可以更新配对的取消方法。请求方法一旦替换，旧句柄仍由注册时的取消方法释放。两端一起撤回时也遵守这个边界。过期回调仅凭私有票据进入，不能干扰新一代同号句柄。

### Playback ownership and failure rules

A visible running player owns one deadline and at most one rescue pulse.
Hidden and paused players hold their clock. A paused cut/invalidation may
paint once. Disposed is terminal. After three consecutive foreground
failures both handles stop until an explicit play. A replacement, hide or
disposal during a callback supersedes that callback and any later error.
onError(error,{phase,frame,consecutive,fatal}) is optional. Reset/end/input
are notifications, warm is speculative (disabled until reset on failure).
A failed draw retries on the next tick. A failed submission observer cannot
undo an already painted frame. An end notification never restarts the loop.
Dispose fences callbacks before the final reset (the cache release hook).

### Playback deadlines

The player keeps one budget across cuts and timer replacements. A cut before
the next slot replaces the pending frame and preserves the source clock.
Repairing a lost surface and manually repainting a paused scene both remain
synchronous. Neither operation may launch a second automatic drawing loop.

On the power grid, a timer rounded up by less than 1 ms keeps the original
deadline. A later wake buys one sample. A slow draw followed by a quick return
can otherwise put 16 uploads in a rolling second even at exactly 15 Hz.
Completion times can delay the next grid slot, never advance it.

Keep small jitter on the old grid and rebase after a missed tick. Avoid a
catch-up callback for each skipped row. A display-only host can wake one
refresh late. Clamping each pulse to a fraction of a tick loses the original
phase, so 44 Hz on a 60 Hz display can fall towards every second pulse.
A performance ceiling must leave slower static sources alone after a cut.
Keep the explicit power-hint grid. A single looping pose has no cut at each
source period. Capping a live 40 Hz view at those cuts could raise it to
60 Hz on a 60 Hz still.

### Synchronous draw results

The player checks ownership after reading each custom result field. It reads
each requested value once. A cut while reading hit, poseKey or unchanged
supersedes the old frame before the player records a submission. The draw
itself may already have changed the host surface. The player cannot undo that
write. A submission already reported to tracing or metrics stays counted
when a later observer changes clips or disposes the player.

An onSubmit observer receives the original distance value. Failure to read
that value follows the existing observer failure policy. Distance required
only for speculation and warmed belong to the warm path. Failure there disables
speculation until reset and leaves the foreground clock running.
