# Replay RG playback timings offline

[简体中文](README.md) · English · [日本語](README.ja.md) · [Français](README.fr.md)

## Compare returns, adjacent pose changes and layer events in the same second

Run the [synthetic example](data/same-window.json) from the repository root with Node 22 or 24. Omit `--table` for JSON. The 10 ms grid finds a minimum of one change. The exact sweep finds zero in a second with two returns and seven layer events. Displayed pose changes remain unknown without direct frame bindings. See the [input contract and failure cases](SAME-WINDOW.md#english).

```sh
node tools/rg-trace/same-window.mjs --table tools/rg-trace/data/same-window.json
node --test --test-concurrency=1 tools/rg-trace/same-window.test.mjs
```

## Offline interactive report for short RG captures

Set `RG_SHORT_ZIP` to the local 2026-12-27 short capture ZIP. Use Node 22 or 24 and Info-ZIP `unzip` from the repository root. The browser check also needs local Chrome. Output must be new. Open `rg.html` on its own. The tool recomputes and checks the original summaries for 28 app phases and 4 system-only windows. It exports only relative times, fixed labels and aggregates. Short-capture percentiles use zero-based floor((N−1)×p). Independent layer and process clocks cannot establish optical output, end-to-end latency or behavior while worn. Keep the raw ZIP local.

The primary layer rate `layerHz` counts presentations in the half-open 30 or 60 seconds starting at the first new presentation and divides by that duration. `intervalHz` divides the number of gaps by the elapsed seconds from the first to the last in-window presentation. The legacy `layerFps` keeps the latter to three decimal places for comparison with the original records.

```sh
out=$(mktemp -d)
node tools/rg-trace/short-report.mjs "$RG_SHORT_ZIP" "$out/rg.html" > "$out/rg.json"
node tools/rg-trace/check-short-report.mjs "$out/rg.html"
```

## Follow-up runs and opt-in playback

```sh
node tools/rg-trace/analyze.mjs --work tools/rg-trace/data/continuous-91.json.gz
node tools/rg-trace/analyze.mjs tools/rg-trace/data/seek30-92.json.gz
npm run bench:reuse
```

Call `createEyePlayback(ctx, r2Exports, {hz:40, adaptive:true, reuse:true})` on a dedicated 480 × 352 stage. `createPlayback` and `createGym` accept the same adaptive and phase options. The timer path adjusts between 40/30/15 Hz or, starting at 30, 30/15/10 Hz. It accounts for actual work including warm-up. The pulse-driven `FramePacer.ready/submit` retains its previous policy. A 7 ms phase offset targets the interior of native cells at matching 30 or 40 Hz. At 40 Hz a 30/32 Hz source has one extra display opportunity per 3/4 source cells. Holding the same pose does not create another change. `phaseMs:0` disables alignment.

`reuse:{limit:16777216}` retains complete color and depth rectangles by exact pose bytes, same view and render state, looking back at most two segments. At most one next sample is prepared on a cheap local hit if the last miss fits the budget and at least 6 ms remain after the budget. Warming cannot preempt a synchronous draw. An overrun stops further warm-up for this run. `warmMs:0` disables preheating. `pressure()` discards the cache. For the previous behavior omit both options or generate the `timed` profile instead of `adaptive`.

For custom meshes call `renderer.renderPose(cache,frame,state,draw)` with a `RasterCache` and a complete synchronous drawing pass. The renderer runs begin and finish internally. Use `onReset:()=>cache.clear()`, immutable typed pose rows (up to 4,096 bytes) and a fresh version token for any change to `geometry`, `material`, `lighting`, `depthState` or resource `generation`. Include projection in the numeric `camera` array. Invalidate after in-place changes. Use live drawing for shared depth or side effects. Blends and 2× rendering bypass reuse. `AssetSlot.generation` advances on commit and reset. `prepare(load,{preserveTime:true,timeoutMs:5000,signal})` can replace a verified track at the current time with matching segment boundaries. The loader owns cancellation and validation. No new motion is inferred from images.

### Anonymous historical captures

`continuous` is run 87. `continuous-89/90/91` are three further 1,260 s runs at original speed. 87 and 90 used 60/30/32 Hz sources. 89 and 91 substituted prepared 40 Hz tracks for the slower sources. All clocks start at the first callback. Count the initial image, deduplicate adjacent images before binning, and include only returns before the end in `returned`. `full.changes` and top-level `changeHz` keep the selection clock.

| Run | Submits | Selected changes | Returned inside | Late | Seconds below 30 selected | Seconds below 30 returned |
|---:|---:|---:|---:|---:|---:|---:|
| 87 | 46,299 | 40,985 | 40,985 | 0 | 87 | 146 |
| 89 | 39,362 | 39,309 | 39,308 | 1 | 290 | 337 |
| 90 | 36,895 | 35,518 | 35,517 | 1 | 453 | 484 |
| 91 | 42,415 | 42,355 | 42,354 | 1 | 152 | 157 |

91 averaged 33.61 visible changes per course second at the application boundary. Its final return was 4,138 µs late. For 89 and 90 there were 6,574 and 8,748 gaps over 50 ms inside the course, one more each including the late tail. Optional `carried` entries are [one-based submission, segment distance]. Run 91 had 1,120 hits one segment back and 146 two back. `FramePacer.sample(now,cost,position,sourceHz)` reproduces every observed tier in these four captures. Omitting position feedback gives 105 disagreements on run 89. Two repeated source positions in the window ending at 29.531 s delay recovery. Expected holds on slower sources are excluded. Historical timings cannot predict the performance of this engine or optical refresh.

`seek30-91/92` each contain four separately decoded windows, [442,466), [622,650), [704,744), [1130,1212) s, 174 s total per run. Original 216 and 220 blocks were reblocked at seeks. `firstUs` preserves the initial callback offset. There are no cross-seek gaps. Both use native tracks at an explicit 30 Hz target without screen recording. Changes inside the windows total 3,879 and 3,946. The final 92 return is 4,825 µs late. The four inner ranges [450,462), [631,643), [720,735), [1149,1204) yielded 358/358, 360/358, 264/449 and 825/825 respectively. Both missed half the 1,650 final targets. No continuous warm-up history was available. The experimental variant is only a comparison.

### Host benchmark

The [benchmark](../reuse-bench.mjs) uses virtual 40 Hz deadlines, a memory canvas and actual R2 calls. A separate pass checked 3,840 full color and depth outputs against the public stock kernel. Six alternating pairs per scenario, each with a fresh cache and 384 submissions on Node 24 arm64, gave the following wall medians. Percentages are medians of pairwise changes.

| Scene | Off → on ms | Paired delta | Hits | Peak bytes on |
|---|---:|---:|---:|---:|
| Two alternating clips | 99.82 → 68.17 | −30.35% | 352 | 11,273,336 |
| Three disjoint clips | 89.78 → 90.96 | +0.50% | 0 | 0 |
| Different rows | 94.01 → 104.66 | +13.11% | 0 | 16,568,070 |
| Occasional warm-up | 87.46 → 99.69 | +13.46% | 4 | 16,291,920 |
| Orbit | 118.07 → 118.09 | +0.14% | 0 | 0 |

One of six alternating-clip pairs got slower. Foreground P50/P95 in µs for this case was 238.62/396.21 off, 151.42/286.67 on hits, 368.94/581.33 on misses. Retained bytes include keys and a per-entry allowance, excluding fixed surfaces, Wasm and GC overhead. After two cuts and at least 96 attempts, below 10% useful hits the eye adapter drops this cache until the next play. Measure representative sequences before enabling it.

Use Node.js 22 or 24 at the repository root. No install, network, motion files or glasses required. `npm test` includes the focused suite.

```sh
npm run test:rg-trace
node tools/rg-trace/analyze.mjs --work tools/rg-trace/data/continuous.json.gz 690 735 1150 1260
node tools/rg-trace/analyze.mjs tools/rg-trace/data/fixed30.json.gz 120 180
node tools/rg-trace/analyze.mjs tools/rg-trace/data/fixed30-later.json.gz 120 180
node tools/rg-trace/analyze.mjs tools/rg-trace/data/auto-later.json.gz 120 180
```

## What the trace measures

A downstream application ran a matching offline page at normal speed on first-generation RG glasses. The page timed returns from submitting the character layer. Offline fixed front-view image comparisons supplied adjacent equality. Only that relationship survives, so the data cannot reconstruct or verify the artwork. **These historical measurements do not benchmark a Mono3D release.** Full application behavior, optical refresh and wearer experience remain unmeasured. Work time includes waits. It measures neither CPU utilization nor power.

The continuous run ended naturally after 1,260.002 wall seconds. Rates use the 1,260-second playback clock starting at the first callback. In 74 steps and 2,573 blocks, 46,299 submissions (36.75/s) included 5,305 holds and nine new positions with unchanged images. Counting the initial image once gives 40,985 changes (32.53/s). Neither 40 nor 30 changes/s held throughout.

| Source Hz | Seconds | Changes | Reference at target 40 |
|---:|---:|---:|---:|
| 60 | 360 | 14,329 | 14,400 |
| 32 | 480 | 15,087 | 15,360 |
| 30 | 420 | 11,569 | 12,600 |
| Total | 1,260 | 40,985 | 42,360 |

Sum duration × min(source, target) per span. The target already omits 7,200 of 49,560 native positions. Of 8,566 unseen positions, one is at the tail. Grouping by sample time, `[690,735)` yields 931/1,380 and `[1150,1260)` yields 2,598/3,300. They account for (449 + 702) / 1,375 = 83.71% of the deficit after rounding. Grouping by return time (`byReturn`) adds one change in the latter range.

| Return gaps | P50 / P95 / P99 ms | Maximum ms | Strictly over 50 / 100 ms |
|---|---|---:|---:|
| Submissions | 25.821 / 44.331 / 66.538 | 269.881 | 1,472 / 1 |
| Changes | 30.013 / 46.251 / 66.723 | 269.881 | 1,555 / 3 |

By return time, 146 whole seconds fell below 30, with the longest run at `[1171,1203)`. The minimum aligned count was 14, first at second 722. Across all complete one-second windows on the microsecond grid the minimum was 13 at `[721.914288,722.914288)`. Moving the origin forward 40.816 ms leaves 1,259 complete seconds, 87 below 30, or 88 including the partial tail. The longest gap involved callbacks 251.768 ms apart and 22.221 ms of work on the latter callback. The cause remains unknown.

### Independent short runs

Each timed page targeted 195.5 seconds. `capture` retains every callback, `full` restricts sampling to `[0,195.5)` and `outside` counts the extra rows (2, 1 and 2). Fixed 30 exercised the scheduling mode with screen recording off.

| Capture | All submissions / changes | Fixed-window changes | Changes / reference in [120,180) |
|---|---:|---:|---:|
| fixed30 | 5,867 / 5,567 | 5,565 | 1,500 / 1,800 |
| fixed30-later | 5,866 / 5,866 | 5,865 | 1,800 / 1,800 |
| auto-later | 7,575 / 7,572 | 7,570 | 2,400 / 2,400 |

On the same 30 Hz source, repeated samples went from 300 to zero in that interval. The later fixed run still had 56 change gaps over 50 ms overall. The later automatic run used a 40 Hz source there and downshifted twice in the first minute. A separate diagnostic jumped from 360 to 630 seconds and skipped warm-up. None of these runs contributes to the continuous result.

## Analyze your own recording

[The CLI](analyze.mjs) accepts UTF-8 JSON or gzipped JSON. It prints JSON. Optionally append pairs of start and end times in seconds, rounded to microseconds. `shareOfDeficit` requires ordered, disjoint ranges and a positive overall deficit. Save this example as `trace.json`, then run `node tools/rg-trace/analyze.mjs trace.json 0 0.2`. Expect four submissions and two changes.

```json
{
  "durationUs": 1000000,
  "targetHz": 40,
  "sources": [[1000000, 30]],
  "rows": 4,
  "blockSize": 2,
  "blocks": [
    [0, [[0,1000,1500,1,0,40,0,1], [25000,1000,1500,0,0,40,2,0]]],
    [1, [[25000,1000,1500,1,1,40,1,0], [100000,1000,1500,3,1,40,1,0]]]
  ]
}
```

Use a contiguous, normal-speed interval. Split seeks and pauses into separate traces. `durationUs` is the analysis horizon and optional `wallUs` is elapsed wall time. Each `sources` entry is `[endUs,hz]`, covering an integral number of positions starting at the previous end or zero. `rows` is the recorded row count. Blocks are `[zeroBasedIndex,rowsArray]`. Only the last block can have fewer than `blockSize` rows.

| Eight integers per row, in order | Meaning |
|---|---|
| Callback delta | Microseconds, zero initially, strictly increasing starts, no overlapping work |
| Submission lag | Microseconds from callback start until the character submission returns |
| Work | Total microseconds including the submission and any later UI work |
| Source advance | Start at 1, unwrap loops, use 0 for a hold and >1 for a skip. Allow microsecond boundary rounding |
| Adjacent image key | Compare actual images. Keep the key for equality or toggle 0/1 for a change |
| Scheduling rate | Positive integer Hz up to the target, independent of source rate |
| Cache path | 0 miss, 1 hit, 2 hold, 3 partial reuse. Only 0 and 1 count as full lookups |
| Step start | 1 on the first row of each step, including the initial row, otherwise 0 |

Equality carries across window boundaries. Nearest ranks use the sorted gap at one-based index `ceil(p × n)`. Missing gaps and unavailable complete sliding windows return `null`.

Use `--work` only for the continuous automatic reference. The first callback seeds the clock. After 650 ms a mean work cost above 78% of the current period steps down. Normal windows close at 1,500 ms. Mean work strictly below 71% of the next faster period for at least 1,800 ms allows recovery. This work-only model agrees with all 839 closed windows, 17 downshifts and 15 recoveries here. It omits other factors such as late callbacks and warm-up. The measured times at 40, 30 and 15 Hz were 979.973, 205.895 and 74.133 seconds respectively, using the first sample at each new rate.

## Scope of the tests

- [Analysis](analyze.test.mjs) checks counts, corruption, boundaries, thresholds and gaps. The earlier run retains 244 aggregate windows as `[spanUs,count,meanWorkInTenthsOfUs]`. Synthetic uniform spacing preserves the averages. After two downshifts all 242 complete windows exceeded the recovery budget.
- [Playback](playback.test.mjs) exercises [PlaybackMetrics](../../lib/playback-metrics.js), [createPlayback](../../lib/playback.js) and [FramePacer](../../lib/pacing.js). The library seeds its comparison with the first image, yielding one fewer change. In a separate cache trace, 55 of 56 slow draws followed hits. A 217.4 ms submission gap between hits and a 233.9 ms compositor gap came from independent clocks. Another 17 measured waits drive synthetic timer tests.
- [Preparation and cache](assets.test.mjs) separates verification, the 350 ms guard and confirmation. The first two groups ended at the guard. Three later trials reached the gate in 6,553 / 6,564 / 6,564 ms and first submission in 35 / 30 / 33 ms after confirmation. A separate installed application timed readiness from key dispatch at 480.169 s (65 requests), 0.693 s on reopen and 0.983 s after an update and restart (both zero requests). It did not establish fully offline playback. Fresh Node processes exercise synthetic cold loading, offline reopen, missing and corrupted chunks and selective repair. Cancellation, retry limits and resume complement the [asset](../assets.test.mjs) and [loopback HTTP](../assets-http.test.mjs) suites. Simulated delays cannot measure download speed.
- [Existing renderer tests](../rg-cpu.test.mjs) check the public R2 and B kernels against original color and depth, occlusion boundaries and rollback. For full coverage use `MONO3D_ALL=1 node --test tools/rg-cpu.test.mjs`. The unpublished C experiment, original programs, motion tracks and art are excluded. C was not retested.
