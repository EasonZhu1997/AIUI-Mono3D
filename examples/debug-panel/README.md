# Mono3D 播放调试台

从仓库根目录用 Node.js 22 或 24 生成单页。打开生成的 HTML 即可离线使用。目录必须存在，文件名不能已被占用。默认示例使用 stock。显式加 `--r2` 可查看光栅缓存命中、释放和恢复。两者使用仓库已有的 Eye v3 内核，只把所选内核内联到本地文件，产品页面和默认包保持原样。

```sh
out=$(mktemp -d)
node examples/debug-panel/build.mjs "$out/debug-panel.html"
node examples/debug-panel/build.mjs "$out/debug-r2.html" --r2
```

等到首个完整窗口，暂停并切换动作，按低功耗键对照当前档位与目标 Hz，再恢复播放。关闭面板只停止诊断采样。R2 可在播放中点「释放缓存」，检查当前值清零、峰值保留，再点「恢复缓存」。加载或提交失败时查看页面提示和最近错误。

## 嵌入现有页面

给面板一个独立的 `<dl id="diagnostics" hidden></dl>`。以下 ESM 从仓库根目录解析，沿用已有的 `ctx`、Wasm 导出 `kernel` 和播放器选项 `options`。仅在开发入口导入面板。单页发行时通过现有构建器内联模块，勿让 `file://` 页面依赖外部脚本。

```js
import { createDebugPanel } from './examples/debug-panel/panel.js'
import { createEyePlayback } from './examples/characters/misa-eye-v3/playback.js'

let player
const panel = location.hash === '#mono3d-stats'
  ? createDebugPanel(document.getElementById('diagnostics'), () => ({
      runtime: player?.stats(), cache: player?.cacheStats
    }))
  : null
player = createEyePlayback(ctx, kernel, panel ? {
  ...options,
  onSubmit(frame, info) {
    options.onSubmit?.(frame, info)
    panel.onSubmit(frame, info)
  },
  onError(error, info) {
    panel.refresh()
    options.onError?.(error, info)
  }
} : options)
```

- 在现有播放入口调用 `player.play(id)`。暂停、切换、重试和压力事件处理后调用 `panel?.refresh()`，立即刷新状态并开始新窗口。隐藏时调用 `panel?.setEnabled(false)` 和 `player.hide()`，恢复时按用户开关重新启用面板并调用 `player.show()`。卸载时调用 `panel?.dispose()`，播放器和资源仍由原宿主释放。
- 同一回调也可接 `createPlayback` 或 `createGym`。在快照中按需提供 `assets: loader.resourceStats()` 和来自实际故障的 `error`。面板无需逐帧调用 `gym.report()`。完整接线见 [demo.js](demo.js)。
- [面板](panel.js) 从第一次成功提交起，在之后至少 1 秒的 `(起点, 终点]` 窗口按实际时长计算提交次数/秒。时间取自 `info.at`，直接复用 [PlaybackMetrics](../../lib/playback-metrics.js) 的 `p95DrawMs` 和 `hitRate`。绘制耗时取自 `info.costMs`，命中率只统计布尔命中信号。每窗容量 256，超限时标出截断，无法给出的 P95 留空。宿主提交无法证明屏幕呈现率。
- 光栅缓存、资源缓存和加载组装的当前量及峰值分别计字节，不相加。内置资源可绕过缓存，因此缓存为 0 与组装峰值非零可以同时成立。无摘要接口时只用随页内置的可信内核，标明降级并留空资源统计。摘要校验失败会停止加载。
- 面板不创建定时器、动画回调或第二个渲染循环。没有数据时显示 `—`。本示例只检查功能，主线程开销须另做配对测量。

## 本地验证

浏览器步骤需要已有 Chrome 或 Chromium，可用 `CHROME_BIN` 指定路径。[检查脚本](check.mjs) 在离线浏览器中操作按钮并写入新截图，不限制最低帧率。

```sh
node --test tools/tooling-debug-panel.test.mjs
node examples/debug-panel/check.mjs "$out/debug-panel.html" "$out/stock.png"
node examples/debug-panel/check.mjs "$out/debug-r2.html" "$out/r2.png"
```
