<!-- mono3d-report {"date":"2026-12-20","version":"Misa Live 0.3.1","revision":"未记录","device":"Rokid RG","host":"Ink 0.22.0-rc.20261217151341","clock":"SurfaceFlinger 去重呈现","conditions":"480×352，未录屏","summary":"快跑 60 秒平均 59.48 FPS","reproduced":"未复测","files":["dynamic-rg.json","spatial-rg.json"]} -->

# Misa Live · 端上动态缓存

[简体中文](dynamic.md) · [English](dynamic.en.md) · [日本語](dynamic.ja.md) · [Français](dynamic.fr.md) · [GitHub Release](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/dynamic-preview-1)

[打开离线演示的下载页](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/dynamic-preview-1) · [下载中文版 AIX](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live-zh.aix) · [查看真机数据](dynamic-rg.json)

## 先看一次缓存如何工作

1. 保存 [Mono3D-Misa-Live.html](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live.html)，双击打开。默认动作是「小步快跑」。等待进度达到 150 / 150。画面继续动，3D 渲染次数停在 150。
2. 点击「释放缓存，观察实时绘制」。缓存归零，渲染次数继续增加。此按钮调用播放器的内存压力处理函数。重新启用会创建新播放器。
3. 左右键换动作，空格暂停或继续。眼镜端滑动切换，轻点暂停或继续。浏览器显示本机绘制频率，眼镜实显数据见下表。

## 下载与内存

[模型和 8 个动作](../examples/characters/misa-4062/)与代码采用 [MIT](../LICENSE) 许可。4,062 个三角面，26 个关节，背面几何不完整。中文 AIX 从[预渲染版](motion.md)的 11,586,246 字节减到 643,557 字节，减少 **94.4%**。两版界面和调度逻辑有差异，这个数字只比较安装包。

- 下载内容包括渲染代码、123,800 字节的模型、847,800 字节的关节与表情采样。上述原始数据由 AIX 打包。模型文件是带 16 字节 Wasm 自定义段头的 `poses.bin`，不含可执行函数或预渲染帧。
- 眼镜端实时计算投影、光照和深度。每行去掉两侧的整块透明像素，按原始 8 位调色板索引缓存。每个姿势可以独立读取。1,350 个姿势的索引与 RGBA 均和参考绘制一致。
- 初始目标为 40 FPS。按时间选姿势，命中时补算一个缺失姿势。全部备齐后在负载允许时逐档升至 60 FPS。通常要超过一轮才能填满。一次只保存当前动作，切换、隐藏和退出会丢弃缓存。
- 单动作帧数据为 2.95–6.08 MB。预算默认 8 MiB，不含固定 2.625 MiB 的 Wasm 内存、JS 元数据、画布和宿主开销。先按最大帧长检查预算，超预算时仅实时绘制。
- 分配失败或调用 `pressure()` 后丢弃缓存引用，继续实时绘制，当前播放器不再建缓存。实际回收时间由宿主管理。原型在同一 RG 上注入分配失败和主动释放时均可继续播放。该运行时未暴露 `wx.onMemoryWarning`，向 Android 宿主发送 RUNNING_LOW 也未观察到页面回调。未耗尽设备内存，无法保证系统在终止进程前发出通知。

## RG 真机测量

2026-12-20，一台 RG，Ink 0.22.0-rc.20261217151341，480 × 352，关闭录屏。取 SurfaceFlinger 前台图层去重后的实际呈现时间，按帧间隔数除以首尾时间差。中文版小步快跑从观测第 7 秒起取 60 秒，共 3,569 帧，平均 **59.48 FPS**，最低一秒 56 帧，P95 间隔 16.67 ms，最长 66.67 ms，24 个间隔超过 25 ms。

| AIX | 动作 | 初期 FPS | 末段 FPS |
| --- | --- | ---: | ---: |
| 中文 | 8 个动作及切回小步快跑 | 38.06–39.70 | 58.80–60.00 |
| English | 小步快跑、无跳开合 | 38.35–38.96 | 58.80–59.60 |
| 日本語 | 小步快跑、无跳开合 | 38.06–39.40 | 59.20–59.40 |

初期为观测起点后 0.25–2.5 秒，慢踏收操延至第 5 秒。末段为每段结束前 5.2 至 0.2 秒。各语言为独立短测，不足以推断语言差异。早期原型一次连续切换中，部分动作初期曾降至约 20 FPS，原因未定位。数据只适用于此次固定视角示例，未测 AR 混录、长课耗电或温控上限。

## 接入自己的角色

Node 22 或 24，在仓库根目录运行。目标目录必须尚未创建。

```sh
npm run test:dynamic
npm run demo:dynamic -- ../misa-live
aix check ../misa-live/zh
aix pack ../misa-live/zh -o ../misa-zh.aix
```

只需要中文工程时可运行 `node tools/dynamic.mjs ../misa-zh zh`。内核已随仓库提供，可按[编译说明](../examples/dynamic/)重建。

下例由宿主提供 `ctx` 和同步的 `renderRGBA(动作编号, 姿势编号)`，返回 104 × 260 的 RGBA `Uint8Array`。这里按未压缩帧给 16 MiB 预算。Misa 的[真实适配器](../examples/dynamic/player.js)采用行数据，使用默认预算。

```js
import { createDynamicPlayer } from './lib/dynamic.js'

const player = createDynamicPlayer({
  clips: [{ count: 150, fps: 60, maxBytes: 104 * 260 * 4 }],
  limit: 16 * 1024 * 1024,
  clock: () => performance.now(),
  request: fn => requestAnimationFrame(fn),
  cancel: id => cancelAnimationFrame(id),
  open(clip, index) {
    const image = ctx.createImageData(104, 260)
    return {
      render(i) { return renderRGBA(index, i) },
      present(bytes) {
        image.data.set(bytes)
        ctx.putImageData(image, 189, 31)
        if (ctx.flush) ctx.flush()
      }
    }
  }
})
player.show()
```

[createDynamicPlayer](../lib/dynamic.js) 自带单一播放循环。每段指定姿势数 `count`、单帧最大字节数 `maxBytes` 和源采样率 `fps`（默认 60）。`render` 可复用临时缓冲区，`present(bytes, i, fresh)` 只读借用数据。可选的 `change(i, prev)` 返回动作变化量，较小的值优先触发升帧。`close()` 释放适配器资源。

调用 `select(index)`、`move(±1)` 和 `toggle()` 控制动作。绑定 `show()`、`hide()`、`dispose()` 到页面生命周期，内存通知接入 `pressure()`。通过 `stats()` 读取命中数、绘制数和缓存字节数。固定视角或光照改变后调用 `invalidate()`，固定眼点转头可使用[空间动态缓存](../examples/dynamic/SPATIAL.md)，移动眼点或改变遮挡关系时使用实时渲染。已有独立绘制循环可以单独使用 [PoseCache](../lib/pose-cache.js)，按 `start(count,maxBytes)`、`get(i)`、`put(i,bytes)` 访问，用 `reset()` 释放当前动作。
