# 提交、换姿与图层的同窗复算

[简体中文](README.md) · [English](#english) · [日本語](README.ja.md) · [Français](README.fr.md)

用 Node 22 或 24 在仓库根目录运行。工具只读本地 JSON，向标准输出写表格或 JSON。随附的[两秒示例](data/same-window.json)完全由合成数据构成。

```sh
node tools/rg-trace/same-window.mjs --table tools/rg-trace/data/same-window.json
node tools/rg-trace/same-window.mjs tools/rg-trace/data/same-window.json
node --test --test-concurrency=1 tools/rg-trace/same-window.test.mjs
```

| 示例同窗 | 次数 | 最低固定秒 | 10 ms 网格最低 | 精确最低 | 首次最低起点 µs |
| --- | ---: | ---: | ---: | ---: | ---: |
| 成功提交返回 | 6 | 2 | 2 | 2 | 201001 |
| 与前一次提交相比发生换姿 | 2 | 1 | 1 | 0 | 201001 |
| 映射到页面时钟的图层呈现 | 12 | 4 | 4 | 3 | 600001 |

两次换姿在 201000 和 1206000 µs。`[201001,1201001)` 内没有换姿，但仍有 2 次提交和 7 次图层呈现。查看 `common.changes.exact.sameSecond` 即可核对同一秒的三个计数。图层最低秒从另一个时刻开始。三条流没有逐帧姿态绑定，`presentedPoseChanges` 始终为 `null`。这些记录也不能测量镜片出光和端到端延迟。

### 两倍提交能说明什么

```sh
node --test --test-concurrency=1 --test-name-pattern="2:1 totals" tools/rg-trace/same-window.test.mjs
```

这个合成测试移动提交起点，再把每个姿态连续提交两次。两秒内始终有 48 次提交和 24 次图层呈现，换姿却可以是 48 次或 24 次。图层间隔固定为 83334 µs，12 个间隔比一秒多 8 µs。微秒投影的最低秒内有 24 次提交、11 次图层呈现。改用毫秒投影或仅检查 10 ms 网格，最低图层计数均为 12。原生间隔保持不变。单看总量比无法推断隔帧丢失或哪一姿态已显示。

## 输入和证据

每个 `mono3d-same-window/1` 文件只放一场连续观测。暂停、跳转、读环中断和不同场次须分开。只使用脱敏后的相对时间和数字键。文件上限 16 MiB，每条流最多 200000 个事件，时间范围为 0 至 24 小时。旧版 [RG1 短窗](RG1-WINDOW.md)与 `mono3d-cadence/1` 继续使用各自的采集和核验规则。

| 字段 | 取值和来源 |
| --- | --- |
| `edgesUs` | 实际两次探针的页面相对微秒 `[起点,终点)`。请保留原来的实测边界，另行比较计划窗。 |
| `app.rows` | 每行 `[原始连续序号,进入微秒,成功返回微秒,姿态键]`。序号从 0 开始，前次返回 ≤ 本次进入 ≤ 本次返回，返回严格递增。键来自相邻完整姿态判等，可在 0 和 1 之间切换。提交序号、相机角度和刷新编号都不能代替姿态键。未知填 `null`。 |
| `app.complete` 和 `app.expectedRows` | 分别取自完整性核验和结束记录。先核对原始偏移、缺块、退出原因、采集溢出和姿态来源。不可用整理后的行数倒填应有行数。 |
| `layer.presentRelMs` 或 `layer.presentRelUs` | 只提供一种严格递增的页面映射时间，分别为整数毫秒或微秒。保留边界外的见证帧。 |
| `layer.intervalsUs` | 原生图层时钟每对相邻呈现的纳秒差，逐段向下截断至微秒。共 N−1 项。不能从映射时刻重新生成。 |
| `layer.anchorOffsetUs` | 逐帧列出原采集器实际采用的锚点偏移，方向为页面时钟减图层时钟。可对所有值同减一个常数。单位为整数微秒。已知同一锚点可重复相同数值，缺失填 `null`。不能按两列时间的差值反推。 |
| `layer.clockErrMs` | 采集器报告的时钟误差，取 0 至 500 毫秒。这个值不能解释所有跳变。 |
| `layer.evidence` | 外部核对同一次采集 `sameCapture`、实际呈现列 `column=2`、已去掉挂起及无效值 `sentinelsDropped`、读环连续 `strictChain`、已映射 `mapped`。`overlapLost` 与 `truncatedAtEnd` 须为 `false`。现成数组无法证明这些条件，缺证时不要照抄示例中的布尔值。 |
| `layer.refreshHz` | 可选，已独立确认的固定刷新频率，整数 1 至 240。缺失或变频时留空。 |

从 [RG1 页行](rg1-window.mjs) 转换时先运行原来的 `identity`、`decodeCapture` 与 `digest`。保留原校验结论。对同场已核对的窗口可用 `edgesMs.map(t=>t*1000)`，用 `capture.rows.map(({enter,submit,key},i)=>[i,enter,submit,key])` 转换已验序列，用采集端 `rows.finishFrames` 核对数量。图层逐帧链和锚点须另有直接记录。仅有 `perSecond` 汇总时，仍按原工具给出可能范围，不能据此构造同窗事件。

## 复算边界和拒绝条件

- `page` 取实测边界与首末成功返回的交集。`common` 再与首末已核验图层映射取交集。取首事件作为保守起点，末事件只证明观察到该时刻。右端排除。`observedUs` 列出两条原始跨度。`held` 沿用窗前一帧判等，整场首帧只建立参照。`carryIn` 统计窗前进入、窗内返回，`returnedAfter` 统计窗内进入、到右边界及以后才返回。
- `hz` 按实际时长计算，包含不足一秒的尾段。`fixed` 只看完整固定秒，`grid10ms` 从各自实际左端每 10 毫秒移动。`exact` 按整数微秒检查所有可放下完整一秒的起点，保留首次最低的位置。只有左端刚越过一个事件时计数才可能降低。映射列以毫秒记录时，精确性限于该投影，原生纳秒时间无法还原。
- `gapsUs` 只取两端均在窗内的相邻对，按排序后从零起的 `floor((N−1)×p)` 取分位数。`over50ms` 和 `over100ms` 均用严格大于。`longestPairUs` 定位在页面时钟上。图层的分位数、阈值和 `intervalHz` 来自原生间隔，微秒截断会损失每段不足 1 µs 的余数。`nativeBounds` 另给出只考虑截断时的保守上下界。示例有 8 个图层间隔严格超过 50000 µs，另一个记为 50000 µs，原生超限数在 8 至 9 之间。`layerChainGapsUs` 单列已验证整条链，包含窗外间隔，不能与同窗总数混用。
- `clock` 核对映射差减原生间隔。绝对值超过映射单位加 1 µs 时记录 `jumps`，含独立锚点切换且残差在容差内才可解释。全链偏移极差不得超出两倍 `clockErrMs` 加 1 µs，另推算整条链能否同时满足映射舍入与各段 0 至 999 ns 的截断余量。异常位置 `index` 是右端帧从 0 开始的下标。缺锚、跳变未解释、漂移矛盾、读环失联或尾部证据缺失时，`common` 为 `null`。
- `refresh.model` 只在所有间隔距最近正整数刷新周期均不超过 1 µs 时输出。`one/two/three/fourPlus` 按周期数分组。`emptyInFourPlus` 计算长空档中的空位。总周期数为 K，双周期和三周期间隔分别有 D、T 个。只填满四周期及以上空档可得到 K−D−2T 个间隔，仅保留三周期间隔时上限为 K−2T。乘以刷新率再除以 K 即得两种假设下的频率。`for40Hz` 是达到平均 40 Hz 的必要计数条件。空位模型不能判定丢帧原因、真实提速或最差秒达标。

| 退出码 | 如何处理 |
| --- | --- |
| 0 | `covered` 表示三条流覆盖整个实测范围且有完整一秒。性能和设备验收仍须另行判断。 |
| 2 | `partial` 保留至少一秒的可用交集，列出头尾缺口。`insufficient` 表示证据不足，查看 `reasons`。没有数据、没有可用间隔或不满一秒时对应值为 `null`，表格显示 `-`。已观测到连续重复姿态可以得到真实的零换姿。 |
| 1 | 格式、时间顺序、重复序号、参数或文件有误。先核查原记录，禁止重排、插补或合并场次。 |

可在副本上删除示例的最后一个锚点，预期得到 `missing-anchor` 和空的 `common`。把 `edgesUs` 的右端改为 1199999 会得到 `no-full-second`。将第三行序号改为 1 则直接拒绝输入。

## English

Run the commands at the top with Node 22 or 24. The [synthetic JSON](data/same-window.json) is the input template. Use one uninterrupted capture with relative integer times. Keep private identifiers and logs out. The CLI reads up to 16 MiB, 200,000 events per stream and 24 hours of relative timestamps.

Run the `2:1 totals` test above to compare two submission phases and repeated poses. The same 48 returns and 24 layer events can accompany 48 or 24 changes. Twelve 83,334 µs intervals exceed one second by 8 µs. The worst second has 11 layer events on the µs projection. Rounding to ms or using the 10 ms grid gives 12. Aggregate counts cannot identify dropped frames.

- Set `edgesUs` to the observed probe interval. Keep the complete `app.rows` sequence of `[zeroBasedIndex,entryUs,successfulReturnUs,poseKey]`. Compare full adjacent poses before clipping. A key may alternate between 0 and 1 on change. Use `null` for missing keys. Verify `complete` and obtain `expectedRows` from the independent finish record.
- Supply mapped `layer.presentRelMs` or `presentRelUs` and independently measured `intervalsUs`, each native gap floored to microseconds. Supply the recorded `clockErrMs` and one `anchorOffsetUs` per event, page minus layer, relative to a common offset. Missing anchors remain `null`. Never derive them from adjacent gaps. Confirm the actual presentation column, sentinel removal, ring continuity, full tail, mapping and capture identity independently before setting `evidence`.
- `page` intersects observed bounds and first/last returns. `common` also intersects the mapped layer span. Last samples witness the right edge, which is excluded. The first return seeds comparison. Repeats count toward submissions. A missing series or interval gives `null`. Measured holds can produce zero changes.
- `fixed`, `grid10ms` and `exact` show the earliest lowest full second on fixed, 10 ms and integer µs grids. Partial tails contribute to overall rates and legal sliding starts. `exact.sameSecond` shows the three counts at that start. The example has zero changes alongside two submissions and seven layer events. Without direct bindings, displayed pose changes remain unknown.
- Layer gap statistics use native intervals with both endpoints inside the window. The full chain is separate. Ranks use zero-based `floor((N−1)×p)`. Counts above 50 and 100 ms are strict. `nativeBounds` also allows for 0–999 ns discarded per gap. Mapped timestamps locate gaps but have limited precision. Unexplained jumps, missing offsets, offsets spanning more than twice the reported error plus 1 µs, or cumulative drift block joint analysis.
- Optional `refreshHz` requires known fixed refresh. Intervals within 1 µs of whole cycles yield a conditional slot budget. Filling long gaps or retaining only triples gives hypothetical upper bounds. These do not establish actual drops or their causes.
- Exit 0 means full coverage only. Exit 2 preserves a clipped interval (`partial`) or incomplete evidence (`insufficient`). Check `reasons`. Exit 1 rejects invalid data, including duplicate timestamps or row indices. Removing the final anchor from the example must produce `missing-anchor` and `common: null`.
