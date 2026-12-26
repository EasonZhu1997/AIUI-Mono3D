# 本地逐档对照

从含示例与已入库 Wasm 的完整源码目录执行。已在 Node 24 的干净源码导出中复跑。无需 Git 历史、网络、构建或安装。可设置 `GITHUB_SHA` 记录版本，省略时该字段为空。每次只跑一项，标准输出为 JSON。快速核对用下面两条命令。

```sh
node --test --test-isolation=none tools/quality-compare.test.mjs
node tools/quality-compare.mjs matrix
```

各项共享 480 × 352 输出。原有 `bench.mjs`、`reuse-bench.mjs`、`playback-bench.mjs` 的固定输入保持原样。下表列出对应的可比范围。

| 档位 | native 参数 | reuse 参数 | 实际路径 |
| --- | --- | --- | --- |
| gym1、gym2 | gym | gym1、gym2 分别执行 | 1×、2× 角色投影，三层 A/B/A 同帧复用对照三个独立实例 |
| stock360、stockEye | stock | 无 | 各自库存 render，无栅格缓存 |
| r2、r2Cache | r2 | r2 | R2 直接输出与打包输出，缓存关闭与 16 MiB |
| b、bCache | b | b | B 直接输出与打包输出，缓存关闭与 16 MiB |

以下为全量串行示例，写入新建的空目录。

```sh
set -eu
mkdir quality-results
for group in gym stock r2 b
do
  node tools/quality-compare.mjs native "$group" > "quality-results/native-$group.json"
done
for group in gym1 gym2 r2 b
do
  node tools/quality-compare.mjs reuse "$group" > "quality-results/reuse-$group.json"
done
for id in gym1 gym2 stock360 stockEye r2 r2Cache b bCache
do
  node --expose-gc tools/quality-bench.mjs "$id" > "quality-results/$id.json"
  node tools/quality-compare.mjs playback "$id" > "quality-results/playback-$id.json"
  node tools/quality-compare.mjs wall "$id" > "quality-results/wall-$id.json"
done
```

- `native` 按正面慢跑每秒取 15 个源样本，三轮各预热 12 次及计时 72 次，跳过宿主上传。R2、B 的打包写出模拟可缓存的未命中路径，不计查询。
- `reuse` 在虚拟 40 Hz 下跑六对交错顺序，逐帧核对输入和输出。按首次启动、后续唤醒、命中、查询未命中和绕过分别读数。后两项按本组固定轨迹的查询前缀划分，均排除首帧，不能推广到任意轨迹。转动相机的样例要求零命中。Gym 报实际绘制次数。
- `playback` 以虚拟 44 Hz 核对提交时刻，Gym 跑单层慢跑，其他档使用切片和转动轨迹。`wall` 以 Node 定时器跑约 5.2 秒固定机位，记录提交间隔。模拟画布只复制像素，无法测出面板刷新或设备功耗。
- 另用现有 `quality-bench` 比较每档六对、每次 192 帧的冷启动与显式准备。启动和后续唤醒分别计时。比较 p95 时保留原始样本、机器负载和首帧成本。不同动作、相机或统计范围的绝对时间不可直接排名。
