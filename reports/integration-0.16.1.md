<!-- mono3d-report {"date":"2026-12-27","version":"0.16.1","revision":"4f6fe35 / sample d2068e3","device":"Apple M1 Pro","host":"Darwin 27.3.0 arm64 / Node 24.14.0","clock":"performance.now、进程 CPU 和模拟时钟","conditions":"480×352，低优先级串行，另有三个浏览器长测","summary":"同帧颜色与编码一致，个别尾延迟超出警戒线","reproduced":"本机复测","files":["integration-0.16.1.json"]} -->

# 0.16.1 集成版复核

**主线与集成样本的 2,880 对马术画面和 2,400 对 GLB 画面逐字节相同。** 这是 Mac 上的 CPU 绘制。没有测新版眼镜的显示帧率、温度或耗电。

对照为公开主线 `4f6fe35379a42fa48f1a4736a5bb41790f4efb28`。下文的短编号标记历史实验，可用[输入文件 SHA-256 与聚合记录](integration-0.16.1.json)核对 d2068e3 的素材、模块和输出。其他实验号不要求在公开历史中可检出。

### 配对测量

两臂用同一姿态和相机，逐帧交替先后，下一轮交换首帧顺序。每路 5 轮。马术 4 个视角 × 2 档，每轮预热 12 帧后测 72 帧。GLB 每轮预热 8 帧后测 Honey 40 帧、两个 Misa 各 100 帧，每种均测 1×、2×。另对 3 个站位各编码 10 次，每次 40 帧，核对编码字节、每帧解码及回环。下表为单臂耗时，单位 ms，P50 和 P95 按各臂全部正式样本的最近秩取值。马术及编码用原命令，GLB 用另一次附带逐帧记录的同一比较器。两者均在计时后核对输出。

| 场景 | 主线 P50 | 样本 P50 | 主线 P95 | 样本 P95 |
| --- | ---: | ---: | ---: | ---: |
| body 1× | 2.1370 | 2.1350 | 2.6297 | 2.6400 |
| body 2× | 4.5026 | 4.5717 | 6.7522 | 6.3479 |
| shoulder 1× | 2.7195 | 2.7015 | 4.1642 | 4.3130 |
| shoulder 2× | 5.5821 | 5.5101 | 6.9580 | 6.9711 |
| head 1× | 2.4650 | 2.4284 | 3.2641 | 3.3811 |
| head 2× | 5.0253 | 5.0472 | 6.5443 | 6.6049 |
| hoof 1× | 1.1974 | 1.1986 | 1.9127 | 2.0200 |
| hoof 2× | 2.0188 | 1.9961 | 2.8634 | 2.9469 |
| body 编码 | 35.6040 | 36.1342 | 44.3530 | 41.2145 |
| shoulder 编码 | 41.2290 | 41.7413 | 46.9336 | 45.1020 |
| head 编码 | 45.5242 | 47.2773 | 48.6470 | 50.3707 |
| Honey 1× | 3.1343 | 3.1079 | 4.0724 | 3.9130 |
| Honey 2× | 8.3995 | 8.4322 | 11.1319 | 11.4965 |
| Misa 1× | 0.8467 | 0.8470 | 1.3355 | 1.4572 |
| Misa 2× | 1.8206 | 1.8370 | 2.2641 | 2.4224 |
| Misa-eye-v3 1× | 0.8064 | 0.7983 | 1.2309 | 1.1583 |
| Misa-eye-v3 2× | 1.9623 | 1.9413 | 2.5842 | 2.4320 |

保留首轮异常。附加采样中 head 2× 的一次墙钟为 41.08 ms，同帧进程 CPU 为 5.50 ms，复跑最慢 9.34 ms。Misa 1× 的 P99 首轮从 1.816 升至 2.245 ms，复跑从 1.571 变为 1.518 ms。后台另有三个浏览器长测，不能由单次极值确定原因。

独立的 **1121170 → d2068e3** 趋势比较先测一整版再测另一版，首次 shoulder 1× P95 从 3.070 升至 3.410 ms，+11.07% 触发警告。另跑 4 对，轮换先后，该项变化中位数 +1.52%，中位绝对偏差 1.56 个百分点。第三对 head 1× 和 hoof 2× P95 分别 +12.85% 和 +13.26%，另三对无警告。按原有 10% 警告与 20% 失败线，未观察到持续同项越线。

### 其他输入与代价

- **缓存命中**。主线与 d2068e3 交替 6 轮。每轮预热 5000 次后测 10 万次 `draw`，4×3 色深平面，4 个 648 B 姿态键轮流命中。整轮耗时 P50 从 337.812 降到 197.387 ms，P95 从 379.363 降到 201.871 ms。每臂另起一个进程，在两次显式 GC 之间测一轮，V8 堆分配估算为 752,767,040 → 5,014,288 B。未包含数组缓冲区，不能外推为设备内存降幅。
- **独立描边实验**。后续 b2b0da1 只调整显式 `rasterOnly:true` 的不透明 1× 路径。光照组分三个周期测四个视角，12 个 P95 均低于 6 ms，旧版本批次也达标。肩颈有一组墙钟中位数比旧版高 0.3932 ms。两臂逐帧一致，仍保留共享、透明和 2× 的原路径。此项独立于上表的默认渲染。
- **调度**。与 d3497a3 的旧句柄比较，每种 16 对，每臂 15 万次唤醒，模拟步长 25 ms，不绘制。Dynamic、Direct 再投递同一回调从各多画 1 帧降到 0。Node 24 每步中位墙钟代价分别 16.03、12.88 ns，Node 22.14.0 为 21.91、14.39 ns。独立 V8 GC 分配估算每步多约 152、112 B，不能推算完整渲染的耗时百分比。
- **资源**。12 路模拟宿主一直挂起，显式 GC 后跟踪的 44 个弱引用均清，数组缓冲增量为零。七种负载的 Promise 次数均低于 [4255309 固定夹具](../tools/fixtures/resource-control/README.md)。模拟 OPFS 重开每轮从夹具的 330 降到取消修复前 9aee932 的 293，再增至 305。7 片的外部异步隔离增加 14 个，整轮净增 12。相对 9aee932，三批各 16 对，每臂 96 轮，重开与逐片重选首批中位 +2.01% 和 +3.14%，48 对合计中位 +0.34% 和 +0.58%，中位绝对偏差 2.84 和 3.50 个百分点。
- **进度**。与 563de37 对照，面板关、开各模拟 360 次提交和 10 次选择。状态快照 370→10，时间控件查询 1125→7，时间格式化 362→28，监听赋值 35→7。开启时读取统计 108 次、报告 4 次、更新面板文字 35 次，关闭均为零。不能据此断言开销低于 1%。原版和只减少读取的版本在 15 Hz 换片时均曾把旧画面显示为 `0.55 / 0.50 s`，请求进度 1100。修正后等待和上传失败均保持 `0.55 / 1.50 s`、367，新帧成功后才切换。
- **另一次 Chromium 153 实验**。398f9ed → 2cc3620 只在明确独占且持久、成功原生裁切后、新矩形覆盖旧墨迹时减少拷贝。480×352、1.025×，模拟 40 Hz，60 Hz 源，400 ms 一段，混合片段 0/1/0/2，偏移 110/0/45/0 行，预热 4 ms。384 次提交中的前 96 次查询有 4 次命中，随后退出，暂存写入 94→37 次，总提交和清屏次数不变。12 轮各 4 个命中的合并 P95 从 0.5 升至 0.7 ms，整段线程 CPU 配对比中位数 0.993。单独从头测到 96 次的 12 轮 P95 从 0.6 升至 0.8 ms。另测无预热的 0/1 连续热轨，6 轮共 960 个独占命中，P95 均为 0.2 ms。保留默认 stock。

### 公开复跑

**核对历史输入。** 仅在持有历史样本或内容相同的源码副本时运行下段。`2911df3` 的文件与下列摘要一致。旧式宿主禁用属性的修复改变了内联的 `lib/host-capabilities.js`，`index.html` 从 9,739,692 B 增至 9,739,840 B。历史首页的测试结果只适用于原摘要。请保留原始记录，给新页面单独记录版本和摘要。

```sh
node --input-type=module <<'JS'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const {sha256}=JSON.parse(readFileSync('reports/integration-0.16.1.json'))
for(const [path,sum] of Object.entries(sha256))
  assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),sum,path)
JS
```

**复测当前版本。** 在当前源码根目录使用 Node 24，备好可信的公开主线 Git 对象。先校验当前离线页与源码一致，再导出对照目录。公开主线的单轮 `bench.mjs` 只有文本，不能与三轮 JSON 合并做趋势。下方命令不要求任何本地实验提交。

```sh
node tools/demo.mjs --check --manifest
node --test --test-concurrency=1 tools/host-scene-adapters.test.mjs tools/gym-inline.test.mjs recording.test.mjs
out=$(mktemp -d)
export BASELINE_SHA=4f6fe35379a42fa48f1a4736a5bb41790f4efb28
export GITHUB_SHA=$(git rev-parse HEAD)
mkdir "$out/base"
git archive "$BASELINE_SHA" | tar -xf - -C "$out/base"
npm run bench
npm run bench:compare -- "$out/base"
npm run bench:all -- "$out/bench" "$out/base"
npm run bench:all -- --check "$out/bench"
node tools/raster-bench.mjs "$out/base"
node --test tools/playback.test.mjs tools/reuse.test.mjs tools/shading/outline.test.mjs
node tools/resource-promises.mjs trace --base 4255309
node tools/resource-promises.mjs timing --base 4255309
node --expose-gc tools/resource-stalls.mjs
node --test tools/jobs-handoff.test.mjs tools/tooling-gym-frame-sync.test.mjs tools/raster-transfer.test.mjs
```

可选 GLB 复测需要两侧均已具备 [GLB 工具](../tools/glb/package.json)的锁定依赖。沿用上面的目录，确认两份锁文件相同后执行。

```sh
cmp tools/glb/package-lock.json "$out/base/tools/glb/package-lock.json" &&
  cp -R tools/glb/node_modules "$out/base/tools/glb/" &&
  node tools/compare-runtime.mjs "$out/base" --json --glb > "$out/glb.json"
```

复跑可重新测主线与当前代码、固定资源夹具、挂起和行为反例。[光照实验](../examples/shading-lab/README.md)可独立测默认与特效开关。描边旧版、旧句柄分配、9aee932、控件计数和 Chromium 混合轨的历史差值仅供查阅。
