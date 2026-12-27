# 运动馆调试面板与开销复测

中文 · [English](GYM-STATS.en.md) · [日本語](GYM-STATS.ja.md) · [Français](GYM-STATS.fr.md)

面板默认关闭。在离线运动馆地址末尾添加 `#mono3d-stats` 并重新加载。移除标记后重新加载即可关闭。运行时每隔至少 500 ms 随提交更新，暂停和恢复会即时反映。Hz 是目标频率，提交计数和最近一次绘制耗时无法测出屏幕呈现时间。

仅看统计时用 `#mono3d-stats`。选择 `#mono3d-performance` 会同时启用保留画布和动态限速，面板显示 `dynamic`。这两种页面不能直接用于估算面板开销。播放报告的 `hit` 按带命中标记的请求计算。缓存的 `queries` 只计查表，未查表时查询命中率缺样本。

## 读数含义

`/s` 表示相邻两次刷新之间每秒成功提交数，`p95` 是最近最多 60 次成功提交的绘制耗时第 95 百分位。`fixed`、`adaptive`、`low power` 指调度方式。`hit` 是栅格命中率，`cache` 只显示动作资源存储缓存的当前和峰值字节数，随资源选择完成更新。`—` 表示暂无样本或该指标不适用。`errors` 计播放错误，后缀标出最近的出错阶段，`load` 提醒动作或角色加载失败。

从仓库根目录运行，使用 Node 22/24 与本机 Chrome 或 Chromium，可用 `CHROME_BIN` 指定可执行文件。仅测试可信的本地文件。

```sh
out=$(mktemp -d)
env -u MONO3D_LOCAL_GYM node tools/gym.mjs --html "$out/gym.html"
node tools/demo.mjs --split "$out/dev" --manifest
node tools/check-gym-offline.mjs --single "$out/gym.html" --split "$out/dev" --development .
node tools/offline-smoke.mjs "$out/gym.html" "$out/gym.html#mono3d-stats" "$out/dev/index.html#mono3d-stats"
node tools/check-gym-panel.mjs "$out/gym.html" "$out/dev/index.html" index.html
node tools/gym-stats-bench.mjs "$out/gym.html" --mode live --pairs 12 --frames 90 > "$out/live.json"
node tools/gym-stats-bench.mjs "$out/gym.html" --mode replay --pairs 12 --frames 240 --verify > "$out/replay.json"
```

`check-gym-panel.mjs` 在临时页用虚拟时钟切换到拳击，检查 360 像素宽度下的显示并故意触发一次绘制错误。预期每页恰好记录一次错误，失败帧不计提交，随后能恢复绘制。性能样本独立运行，要求零错误。

拆分目录须为新目录。`check-gym-offline.mjs` 只读核对预览文件和源代码重新生成的字节。单独检查指定语言的单文件时加 `--lang zh` 等选项。文件不一致时保留原件，在新目录从同一版本重新生成全部文件。

两个模式都在断网浏览器里交替按关→开、开→关配对，预热 24 次提交。先看 `firstUploadMs`，再看稳态 `mainThreadMsPerSubmit`。`live` 使用真实时钟。`replay` 用固定时钟驱动相同动作，检查调度、画面哈希和模拟 3DoF 输入。`--verify` 另外检查暂停状态和重复写入。配对差的 95% 区间上界和两种顺序的中位差都低于 1% 才将该项记为达标。见[样本和误差](../reports/gym-stats.md)。

页面空白或面板缺失时，核对文件、地址标记和冒烟脚本报错。回放失败时，先定位第一处计数、像素或状态差异。区间跨过 1% 时减少后台负载并增加偶数对数。要回退代码，恢复上次验证的[模板](../examples/characters/misa-gym/viewer.html.in)，在集成副本执行 `npm run demo`、`npm run check:offline` 并复跑冒烟。

[本轮开销与复现](../reports/gym-stats-1121170.md)

## 单独追踪布局并测量噪声

沿用上面的公开单页，串行运行。第一条命令在实时 Chrome 中追踪排版和绘制。绘制事件可能嵌套，工具在同一线程内按区间并集计时。仅归于面板节点的时间不包含与页面合并的更新。这个追踪不参与 1% 判定。

```sh
node tools/gym-stats-trace.mjs "$out/gym.html" > "$out/renderer.json"
node tools/gym-stats-control.mjs "$out/gym.html" "$out/pilot"
```

试测按每组 8 对运行，回放每侧 240 次提交，实时每侧 90 次。`active` 交替关闭和开启，`noise` 的两侧都关闭，`on` 只用作配对标签，测量先后仍交替。每侧使用同一探针。原始行与失败保留在 `observations.jsonl`。按 `summary.json` 的 `mainThreadMsPerSubmit` 查看配对中位、双侧区间、两种顺序及 P05/P95，不扣除噪声。噪声区间跨越门槛或负载过高时，证据不足。安静窗口可用 `node tools/gym-stats-control.mjs "$out/gym.html" "$out/confirm" --confirm`，每组 40 对，回放 450 次，实时 90 次。建议 1 和 5 分钟负载均不超过逻辑核数再启动。

开发版可直接执行 `node tools/gym-stats-control.mjs index.html "$out/dev-pilot"`。在配对、控制和追踪报告中，`sha256` 保留入口摘要，`files` 列出精确输入。开发版的 `inputSha256` 覆盖同源构建的七件清单，旧拆分版覆盖四件清单，单页沿用原摘要。每侧采样前后核验文件身份，整轮首尾重算摘要。缺件或中途换件会中止，不可混用不同输入的样本。
