# 离线性能时间线

在仓库根目录运行。每次写入新文件。下面两种报告都可离线查看，第三个参数可省略。标准输出保留原摘要，完整 JSON 另列各段、各秒和最差滑动秒。

```sh
out=$(mktemp -d)
node tools/rg-trace/timeline.mjs tools/rg-trace/data/continuous-91.json.gz "$out/rg.html" "$out/rg.json"
node tools/rg-trace/timeline.mjs tools/rg-trace/data/seek30-92.json.gz "$out/seek.html" "$out/seek.json"
node tools/rg-trace/gym-capture.mjs "$out/capture.html"
```

在隔离的离线浏览器中打开 `capture.html`。选择动作，播放或暂停，拖动视角。点击页面底部的 **Stop and save trace** 导出 `gym-trace.json`。指定实际保存路径生成报告。

```sh
node tools/rg-trace/timeline.mjs gym-trace.json "$out/gym.html" "$out/gym.json"
node --test tools/rg-trace/timeline.test.mjs
```

诊断页由公开 Gym 单页生成。计时点只注入这份副本，源调用位置不匹配时构建失败。录制使用原调度器、原画布和同一个 `PlaybackMetrics`。边界计时和事件记录会增加开销。正式面板对照沿用未插桩的单页和原配对程序。浏览器观测是经过时间，CPU 基准另看 Node 数据。

## 读数

- 图表从上到下是返回换姿数、最大换姿间隔、所选阶段 p95。点击图表或拖动滑块查某一秒，选择节号看完整一段。最差窗口按钮按精确起止时刻展开，可能跨越两个整秒。
- RG 连续归档按记录的步骤分段。首幅计一次换姿。取样时刻决定提交数、缓存与总工作耗时归属，返回时刻决定课内返回、换姿和间隔归属。跨段间隔计在结束时刻。迟返统计课内取样但课后才返回的换姿。独立跳转窗口各自起算。
- Gym 按选项请求分段，首段包含启动。加载从选择到激活，含读取、准备和等待。等待期间旧动作仍可提交。时间线请求计实际取样，调度计注册下次回调的耗时。唤醒迟到只比较有截止时刻的取样，严格大于零即计一次，不能据此推算丢帧。
- 绘制、角色光栅、像素拷贝、Canvas 写入、提交钩子及提交回调分别计时。Web 的空提交钩子能测其调用耗时。没有调用 `data.set` 时没有拷贝样本。调用按开始时刻分组，包含失败调用。嵌套耗时有重叠，不能相加。工作耗时取成功提交的播放器读数。
- 准备阶段产生的光栅可复用并首次写入。已提交且仍有效的画面可以 `unchanged`，不增加写入和提交。清屏恢复或视角改变可能再次提交相同人物姿态。换姿沿用播放器判等，第一幅仅作参照。仅独立的 `present` 事件可用于图层统计。没有图层信号时不提供显示帧率。
- 栅格命中率只使用明确的完整命中和未命中。角色缓存、已保留的光栅、持帧与局部复用分列。缺少证据用 `null` / Unknown，测得的零值保留。阶段统计给出样本数、失败数、总和、均值、最近秩 p95 和最大值。

## 复核与 CI

`mono3d-gym/1` 保存相对时钟和计数，最多 100,000 个事件。超过容量、运行时计数矛盾或时钟非法时拒绝生成报告。另一个有界缓冲区来自原播放器，其截断标志保留在 `playback.overflow` 中。导出的 HTML 和聚合 JSON 不含原始姿态、输入路径及逐帧事件。

`mono3d-timeline/2` 的 `totals`、`bins`、`segments`、`worstWindow` 使用相同字段。时间单位为微秒，区间左闭右开，完整滑动秒按整数微秒遍历可能的最小值。不足一秒时滑动结果为空。另列的 `playback` 沿用播放器原始毫秒时钟，从首次输入起按左开右闭计算。独立窗口放在 `mono3d-windows/1.windows`。

比较同一历史输入时先核对 `sha256`、模式与时长。`continuous-91` 的 74 段共取样提交 42,415 次，取样换姿 42,355 次，课内返回换姿 42,354 次。一次迟返超出 4,138 微秒。换姿间隔 p95 为 61,381 微秒，最差一秒为 `[453.590253,454.590253)` 内 13 次。历史数据不代表新设备表现。

主机相对回归继续使用 `node bench.mjs --json` 和 `node tools/perf-trend.mjs BASE.json CURRENT.json --enforce`。对照两份同负载的主机基准 JSON。插桩录制与旧归档用于检查归因和计数。
