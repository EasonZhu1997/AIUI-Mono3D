# 分片加载、切换与断网恢复

当多个角色共用模型，或新旧动作包含相同分片时，可以给 [AssetLoader](../lib/assets.js) 传入 `shareVerified: true`。这个选项默认关闭。换动作时直接调用同一选择槽的 `select`，加载器会先接手正在处理的共用片，即使它排在新资源的末尾。需要放弃慢请求并重新检查原键时，先调用 `slot.cancel()`。最后一位订阅者退出后，旧请求立即失去提交资格。

```js
import {AssetLoader,AssetSlot} from 'aiui-mono3d/assets'
import {opfsStore,webReader} from 'aiui-mono3d/asset-io'

export function openAssets(manifest,version,storage,base,initial){
  const store=opfsStore(storage)
  const read=webReader(base,{timeout:15000})
  const loader=new AssetLoader(manifest,{version,store,read,concurrency:2,shareVerified:true})
  const slot=new AssetSlot(initial)
  return {
    select:(id,options)=>slot.select(loader,id,options),
    current:()=>slot.current,
    cancel:()=>slot.cancel(),
    async close(){
      slot.dispose()
      await loader.dispose()
      read.dispose()
      await store.dispose()
    }
  }
}
```

清单随可信应用交付，宿主独立指定预期版本。一个 OPFS 目录共用一个存储实例。多角色建议共用一个加载器，每个可见位置各用一个选择槽。示例由调用方管理存储和读取器，在所有使用者退出后关闭。

## 哪些工作可以共用

- 同一加载器内，普通并行请求仍可共享正在读取的分片。开启选项后，同一槽直接切换还可移交网络请求、分片校验及已开始的写入。新选择沿用原来的超时和重试进度。只有新范围涉及的分片能转交。原选择收到 `AbortError`，过期进度和候选对象不能覆盖新选择。
- 多个加载器共用同一 [OPFS 存储](../lib/asset-io.js) 时，可以共用同一摘要及长度的在途快照。需要相同的摘要函数和原始存储方法。OPFS 每次都核对实际字节和 SHA-256，写入仍需关闭、取新快照、读回并校验。完成后不缓存验证结论，下一次命中仍会复验。自定义存储、封装过的方法或不同的摘要函数继续走独立复检。
- 完整加载逐次核对拼装顺序和整件摘要。窗口加载校验涉及的每个完整分片。离线调用不会加入网络请求。一般缓存写入失败时，已完整校验的内存结果仍可用，`stats.storageErrors` 会增加。缓存空间不够时计入 `stats.skipped`，离线复开必须另验。单片超过整个缓存预算时，默认路径也会跳过本次写入所需的目录扫描，旧件仍保留。
- Web 和 Ink 的非 200 响应提供 `code === 'ASSET_HTTP'` 和数字 `status`。等长坏片报 `ASSET_DIGEST`。Web 保留原始传输异常，Ink 请求失败报 `ASSET_NETWORK`。自带读取器超时报 `TimeoutError`。自定义读写器应自行约束耗时，尤其是写入回执。已启动的存储提交可以在取消后收尾，旧选择无法据此报告新进度。

## 本机对照

```sh
node --test --test-concurrency=1 tools/assets-handoff.test.mjs tools/assets-interruption.test.mjs
node tools/assets-handoff-bench.mjs
```

[对照脚本](../tools/assets-handoff-bench.mjs) 从本地 Git 对象读取 `5c9950b933758e82e93ead224fefc6e538f344e8` 的两个模块，与当前源码开启选项后的结果比较。基线提交需要在本地可用。macOS arm64、Node 24.14.0，单进程，每个加载器并发 1、无重试，每片 192 KiB，每次拼装 384 KiB。每组预热一对，交替先后次序测六对。表中为一次运行的中位数，从开始加载或首次选择计到完整结果可用。断言检查字节、操作次数、预留和清理，耗时只作观察。

| 合成场景 | 请求次数 | 提交次数 | 文件读取次数 | 摘要次数 | 中位耗时 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 空缓存首次加载 | 2 → 2 | 2 → 2 | 4 → 2 | 11 → 7 | 3.905 → 3.109 |
| 两个加载器同时离线重开 | 0 → 0 | 0 → 0 | 4 → 2 | 10 → 4 | 2.263 → 1.497 |
| 目录中已有 8 片，单片超过新预算 | 2 → 2 | 0 → 0 | 8 → 0 | 11 → 3 | 3.498 → 1.750 |
| 写入共用片时切换，提交等 5 ms | 3 → 2 | 3 → 2 | 0 → 0 | 6 → 5 | 8.265 → 8.335 |
| 同上，每次取片再等 12 ms | 3 → 2 | 3 → 2 | 0 → 0 | 6 → 5 | 45.687 → 35.632 |
| 仅旧写入等 20 ms，新取写立即可用 | 3 → 2 | 3 → 2 | 0 → 0 | 6 → 5 | 10.592 → 33.424 |

前三组使用内存模拟的 OPFS 快照和真实 SHA-256。后三组使用可独立提交的内存适配器，统计实际写入，包含被取消后才结束的旧写。三组切换都从 576 KiB 降到 384 KiB，最后一组等待更久。在旧写可能长时间受阻的宿主上，应保留默认策略，或先取消再选择。

单加载器拼装预留峰值均为 384 KiB，两名离线读者合计为 768 KiB，完成后预留及任务数归零。该口径不含原生缓冲、缓存、交给调用者的结果或临时副本。开启选项后，网络分片会保留独立的校验副本，写入端另取一份，OPFS 共读者各取独立字节。选择并发数时要为这些单片缓冲留出内存。这里没有测量进程常驻内存、真机存储、页面首帧或真实网络加速。

[中断回归](../tools/assets-interruption.test.mjs) 通过回环 HTTP 给三片合成资源的中间片注入 404、等长损坏和连接断开，另用模拟 OPFS 拒绝中间片提交。四种情况下相邻两片都能离线使用，恢复后只重取中间片一次，再次离线重开命中三片。另测慢写收尾、过期响应丢弃和模拟 Ink 回调。更多取消、重入及未收到回执的用例见[切换回归](../tools/assets-handoff.test.mjs)。
