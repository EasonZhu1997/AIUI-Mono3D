# 按需加载角色和动作

[加载器](../../lib/assets.js)和[字节适配器](../../lib/asset-io.js)是两个可选 ES 模块。核心画面、内置数据和现有演示都可以独立离线运行。Node.js 22 或 24 即可生成清单和复验，无需安装依赖。

## 在本机试用

在仓库根目录运行以下命令。第一条只监听本机随机端口，打开终端给出的地址。按 Ctrl+C 退出服务后，再运行测试和基准。

```sh
node examples/assets/demo.mjs
node --test tools/assets.test.mjs tools/assets-http.test.mjs
node examples/assets/bench.mjs
```

1. 打开页面即播放内置挥手。选择踏步和慢跑，浏览器各取两片动作，复用内置网格的三片。
2. 勾选“仅离线读取”，点“重开缓存”，选择“踏步＋慢跑”。缓存可用时，画面会播放 300 帧组合，资源请求数为零。
3. 保持离线，选择尚未缓存的放松动作。页面保留当前动作。取消离线后再次选择即可补齐。刷新同一地址可复验浏览器存储，换端口会换源。

页面通过[动作库会话](session.js)接入[资源预算](../../docs/resource-budget.md)。选择完成时检查受管内存，点击“释放临时缓存”会取消当前读取并保留正在播放的动作。OPFS 已提交文件继续可用。如果宿主拒绝打开 OPFS，页面显示“仅内存缓存”，这时释放或重开都会丢失缓存。页面的峰值取各次采样的最高值，离线文件大小从首次建立索引后显示。画布、正在播放的 Wasm 实例和宿主内部缓冲另计。

[样例构建](misa.mjs)按每片 75 帧切分真实动作。[画面](actor.js)复用原有光栅器，按原始 60 Hz 动作采样，显示由宿主调度。模型、动作和光栅器取自仓库中明确采用 MIT 的 [Misa 4,062](../characters/misa-4062/README.md)，请保留 [LICENSE](../../LICENSE)。导入其他素材前单独确认权利，本工具不会改变素材许可。

## 生成清单

将以下格式保存为本地 `spec.json`。路径相对清单输入文件，使用有权读取的本机文件。私有输入和产物放在仓库外。

```json
{
  "version": "gym-1",
  "chunkBytes": 65536,
  "assets": {
    "a/run": ["a.mesh", "run.bin"],
    "b/run": ["b.mesh", "run.bin"],
    "a/set": ["a.mesh", "run.bin", "rest.bin", "run.bin"]
  }
}
```

```sh
node tools/assets.mjs spec.json new-directory --http
```

- 目标目录必须尚不存在。默认仅生成 `manifest.json` 和 `<sha256>.bin`。加 `--http` 还生成 `.bin.br` 和 `.bin.gz`。每个源单独起片，拼装顺序遵循数组，重复字节只存一份。单个源也可直接写路径。分片默认 64 KiB，最大 512 KiB。
- Node 也可调用 `buildAssets({version,assets,chunkBytes})`，把文件名换成 `Uint8Array`。返回 `{manifest,chunks}`，其中 `chunks` 是摘要到原始字节的 Map。用 `writeAssets(dir,pack,{http:true})` 输出。可直接传入 `misaPack()` 得到本例的完整清单和分片。
- 清单的 `format` 为 1，每个资源含 `id`、`bytes`、`sha256` 和有序 `chunks`，每片均含原始长度和 SHA-256。清单应随可信应用交付，宿主独立指定预期版本。摘要用于校验字节，不能证明清单来源。不要执行下载的任意代码。

## 运动馆接入

先用包内模型建好首个角色。所有角色共享同一加载器和存储实例，每个可见位置用一个 `AssetSlot`。只在切换动作或准备下一段时调用加载器。渲染循环继续绘制 `slot.current`，无需等待网络。以下代码假设模块与仓库示例放在相同的相对位置。

```js
import {AssetLoader,AssetSlot} from '../../lib/assets.js'
import {opfsStore,webReader} from '../../lib/asset-io.js'
import {actor} from './actor.js'

export async function openGym({kernel,hello,manifest,base}){
  const slot=new AssetSlot(await actor(kernel,hello))
  const loader=new AssetLoader(manifest,{
    version:'misa-4062-1',builtin:{Hello:hello},
    read:webReader(base),store:opfsStore(globalThis.navigator?.storage),
    concurrency:2,encodings:['br','gzip','identity'],retries:1
  })
  return {
    draw:(ctx,seconds)=>slot.current.paint(ctx,seconds),
    select:(id,offline=false)=>slot.select(loader,id,{
      offline,prepare:bytes=>actor(kernel,bytes)
    }),
    hide:()=>slot.cancel(),
    reset:()=>slot.reset()
  }
}
```

- `kernel` 是包内光栅器的 ArrayBuffer，`hello` 是包内完整挥手动作的 Uint8Array。不同模型自行传入对应的 `prepare(bytes,signal)`。在新实例中准备，完成前不要写入正在显示的角色。成功后宿主将动作时钟归零。捕获 `select` 拒绝，忽略 `AbortError`，其他失败可提示重试。切换版本时先取消旧请求，再使用新版本的加载器。只替换加载器也可以复用同一个 slot。
- Ink Page 可用 `import wx from 'wx'` 和 `import {inkReader} from '../../lib/asset-io.js'`，将 `read` 换为 `inkReader(base,wx)`。隐藏或卸载时调用 `hide()`，按原页面逻辑停止帧回调。Web 和 Ink 均可用支持流的 fetch。Ink Web 0.21.1 本机实测了两条路径、Web Crypto 和 OPFS，设备端的存储保留、网络和耗时仍需实测。
- 长动画可调用 `loader.load(id,{offset,length,signal,offline,onProgress})`，只读取与字节窗口相交的完整分片。切分时可按帧大小调整片长。窗口仍校验每片，完整读取还校验拼装后的摘要。进度回调收到 `{id,loaded,total}`，最终以 Promise 成功为准。省略 `read` 或设置 `offline:true` 均禁止发起请求。
- `slot.cancel()` 保留当前角色，`slot.reset()` 退回内置。取消单个订阅不会终止其他角色共享的请求。失败后重复同一调用即可，仅重新请求缺失或损坏的片，前提是先前成功的片仍在缓存中。

## 适配器和预算

| 选项 | 契约 |
| --- | --- |
| `read({sha256,bytes,encoding,signal})` | 返回原始 Uint8Array 或 ArrayBuffer，支持异步。应响应取消并约束超时。自带读取器默认 15 秒。 |
| `digest(bytes)` | 返回小写十六进制 SHA-256，可异步。默认调用 Web Crypto。在无此能力的环境注入经过验证的实现，校验失败不会放行。 |
| `store` | `get(hash,length)` 返回 Uint8Array 或空值，`put(hash,data)` 写入，返回 false 表示跳过。可提供 `remove(hash)`。写入后回读校验，错误计入 `storageErrors`。传 null 关闭。 |
| `builtin` | 可选的资源 ID 到完整字节的映射。宿主持有并保持只读。按片核验后复用，不复制到持久存储。 |
| `maxBytes`、`maxChunkBytes`、`concurrency` | 默认同时拼装 8 MiB、单片 512 KiB、并行两片。超出拼装预算时拒绝，可分窗口读取。已交给宿主的结果、Wasm、缓存和传输缓冲另计。 |

默认 `memoryStore()` 为 4 MiB，进程退出即失效。`opfsStore(storage,{directory,maxBytes})` 默认使用独立的 `mono3d-assets` 目录和 16 MiB 预算，首次写入前统计已有内容。一个目录只用一个写入实例，`await store.usage()` 可查看已占字节。超额时保留旧片并跳过新写入，已校验的数据仍可供本次播放。没有持久存储或系统清理缓存后，不保证离线复开。

传输默认只读 `.bin`。显式列出多个编码时按顺序回退，最后必须为 `identity`，`retries` 控制额外轮数。服务器对 `.br`、`.gz` 须分别设置 `Content-Encoding: br`、`Content-Encoding: gzip`，并保留原件路径。宿主负责自动解压。字节流读取器按解压后的长度限流，wx 和非流式宿主会先缓冲整条响应，请只使用受控来源。缓存始终使用校验后的原件，不依赖压缩文件的 Content-Length。

基准里 `wireBodyBytes` 是本机服务器实际写出的正文长度，`receivedBytes` 是读取器返回的字节总数。`peakBytes` 只统计在途拼装缓冲区，`peakActive` 包括本地读取和校验。冷启、后续共享、离线复开、等长损坏、缺片重试和已有内置网格分别计数。耗时是本机单次样本，不含页面启动、建模、绘制和 HTTP 头。
