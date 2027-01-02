<!-- mono3d-report {"date":"未记录","version":"不适用","revision":"不适用","device":"不适用","host":"不适用","clock":"不适用","conditions":"逐份索引","summary":"目录，无测量","reproduced":"不适用","files":[]} -->

# Mono3D 实测与复跑索引

本目录保存历史样本。复算旧记录只能核对统计口径。评价当前提交时，请另存源码版本、宿主环境、场景及原始样本。下方逐份索引把缺失项标为“未记录”。“未复测”表示本轮未重新采样该报告的原始环境。翻译稿共用同一组测量。

| 场景 | 来源与时间 | 结论或用途 | 数据与复算 |
| --- | --- | --- | --- |
| [原生模型面数与同屏人数](rg-native.md) | RG1、RG2、Ink Web，2027-01-02 | 单人转身先试约 20 万面，分开评估多人共享网格与桌面载入 | [单人](rg-native/single.csv)、[同屏](rg-native/scenes.csv)、[模型与包体](rg-native/models.csv)、[桌面](rg-native/ink-web.csv)、[减面对照](rg-native/silhouettes.csv) |
| [离线运动馆面板](gym-stats-1121170.md) | M1 Pro，Chrome 159，0.16.1，2026-12-26 至 27 | 按相同输入核对开关成本、样式重算、滚动 P95 和提交速率 | [复测步骤](../tools/GYM-STATS.md)、[早期样本](gym-stats.md) |
| [动态缓存](dynamic.md) | RG，Misa Live 0.3.1，2026-12-20 | 以实际图层时间计数，区分缓存与转头 | [明细](dynamic-rg.json)、[空间轨迹](spatial-rg.json) |
| [实时热身](rg-live-mesh.md) | 静置 RG，2026-12-21 | 90 秒热身有 6 次帧间隔超过 35 ms | [数据](rg-live-mesh.json) |
| [系统录屏](录屏与帧率.md) | RG，2026-12-18 | 普通录屏与绘制方式选型 | [数据](rg-recording.json) |
| [马术大师](单绿3D引擎实测.md) | i9-13900K，马术大师 0.12.0 | 分离内核开销和应用实测 | [核心](单绿3D引擎.json)、[转头](沉浸转头实测.json)、[同步取样](沉浸转头同步取样.json)，当前实现用 `node bench.mjs --json` 复测 |
| [RG 对照](rg-comparison.md) | 静置 RG，Android 12，合成转头 | 视角变化和实际提交分开分析 | [数据](rg-comparison.json)、[统计口径](rg-comparison.md#统计口径) |
| [实时双缓冲](rg-realtime.md) | RG，Canvas Boost | 同模型比较开关，注意不同运行阶段 | [数据](rg-realtime.json) |
| [单绿画风](rg-style-guide.md) | RG | 风格、逐秒呈现和 CPU 取舍 | [数据](rg-styles/results.json)、[图例](rg-styles/) |
| [序列帧](sequence.md)、[混合渲染](hybrid.md) | 离线构建 | 固定镜头、GLB、关键帧与换镜 | `node tools/sequence-bench.mjs --json` |
| [预渲染跟练](motion.md) | 离线示例 | 切换动作和预渲染限制 | 与动态缓存示例分别验证 |
| [RG 连续记录](../tools/rg-trace/README.md) | 历史采样 | 可重放时间线及最差滑动窗口 | `npm run test:rg-trace`、[构建检查](../tools/BUILD-CHECKS.md) |

## 0.16.1 实验编号与公开复测

当前公开对照固定为 `4f6fe35379a42fa48f1a4736a5bb41790f4efb28`。同一版本号可能对应多组实验，发布标签不能代替源代码或页面摘要。下列编号用于识别历史样本，部分不在公开 Git 历史中。请用[本地构建指南](../docs/RELEASE.md)导出公开对照和当前版本，另记提交、输入、负载及原始数据。

| 实验编号 | 当时的输入 | 现可核对的范围 |
| --- | --- | --- |
| d2068e3 | 0.16.1 集成版，包含换堆、取消、调度与进度修正 | [同帧渲染、性能代价和公开复跑](integration-0.16.1.md)。主线对比与其他历史实验分别列出。 |
| 4255309 | 首轮播放、栅格与资源整合，分片 Promise 优化之前 | [资源原始输入及 SHA-256](../tools/fixtures/resource-control/README.md)可直接复跑。[早期面板](gym-stats.md)仅保留旧页摘要和测量，未附整页。 |
| 1121170 | 第二轮整合，含缓存、面板和独立 Cube 入口 | [同机原始摘要](host-1121170.md)、[运动馆开关](gym-stats-1121170.md)、[静置 RG](rg-1121170.md)各按原始输入解释。设备记录不代表后续源码。 |
| 3d9e317 | 面板样式更新与恢复读数修正 | [马匹和序列对照](host-1121170.md)保留三份原始 JSON。面板页面的摘要另列于其报告。 |
| 27f38f8、90fbd27 | 短片限速初修、再修 | [原生测试块分段](rg-1121170.md)。当前实现另跑 `node --test tools/playback-power.test.mjs`。 |
| 8e50c98、7e8edbe、ef5e335 | Stage 上传故障恢复、宿主整合、交接修订前的整合快照 | [Stage 测量](../examples/stage-lab/MEASUREMENTS.md)和[质量档位](../examples/stage-lab/QUALITY.md)。当前实现跑 `npm run test:stage` 和 `npm run test:quality`。 |
| cf3cdda、76c14b6 | 动作烘焙与显式低功耗调度 | 当前实现跑 `npm run test:authoring` 和 `npm run test:playback`。 |

## 新报告的记录方式

在报告开头列出提交、包版本、日期、设备或模拟器、宿主版本、输入文件摘要、时钟来源、视角和录屏条件。附上复跑命令、对照组、采样数量、误差和未覆盖项。区分绘制、提交、去重后的实际显示时间。缺乏新设备样本时，请标注仅复算历史记录。保留回退路径并脱敏后再共享数据。

复制[本机对照报告](host-1121170.md)源码首行的 `mono3d-report` JSON 注释。日期填 YYYY-MM-DD 或两个日期用斜线连接。复测状态可填“未复测”“仅复算”“本机复测”“真机复测”“不适用”。原始附件只在一份主报告的 `files` 列表声明，路径相对于本目录，原始文件保持原格式。运行 `node tools/report-index.mjs --write`，核对变更后用 `node tools/report-index.mjs --check` 验证。附件哈希用于发现字节变化，采样结论仍需人工复核。

## 逐份索引

<!-- mono3d-report-index -->

| 报告 | 设备 | 版本 | 日期 | 复测 | 结论 |
| --- | --- | --- | --- | --- | --- |
| [dynamic.en.md](dynamic.en.md) | Rokid RG | Misa Live 0.3.1 | 2026-12-20 | 未复测 | 快跑 60 秒平均 59.48 FPS |
| [dynamic.fr.md](dynamic.fr.md) | Rokid RG | Misa Live 0.3.1 | 2026-12-20 | 未复测 | 快跑 60 秒平均 59.48 FPS |
| [dynamic.ja.md](dynamic.ja.md) | Rokid RG | Misa Live 0.3.1 | 2026-12-20 | 未复测 | 快跑 60 秒平均 59.48 FPS |
| [dynamic.md](dynamic.md) | Rokid RG | Misa Live 0.3.1 | 2026-12-20 | 未复测 | 快跑 60 秒平均 59.48 FPS |
| [gym-stats-1121170.md](gym-stats-1121170.md) | Apple M1 Pro | 0.16.1 | 2026-12-26/2026-12-27 | 本机复测 | 样式重算减少，耗时增量低于 1% 未证实 |
| [gym-stats.md](gym-stats.md) | Apple M1 Pro | 0.16.1 | 2026-12-26 | 未复测 | 开关提交数一致，耗时增量低于 1% 未证实 |
| [horse-benchmark.en.md](horse-benchmark.en.md) | i9-13900K / 模拟器 | 马术大师 0.12.0 | 未记录 | 未复测 | 内核计时与整包转头需分别复测 |
| [horse-benchmark.fr.md](horse-benchmark.fr.md) | i9-13900K / 模拟器 | 马术大师 0.12.0 | 未记录 | 未复测 | 内核计时与整包转头需分别复测 |
| [horse-benchmark.ja.md](horse-benchmark.ja.md) | i9-13900K / 模拟器 | 马术大师 0.12.0 | 未记录 | 未复测 | 内核计时与整包转头需分别复测 |
| [host-1121170.md](host-1121170.md) | Apple M1 Pro | 0.16.1 | 2026-12-27 | 本机复测 | 独立样本波动大，交替对照像素一致 |
| [hybrid.en.md](hybrid.en.md) | 构建机型号未记录 / RG | 未记录 | 未记录 | 未复测 | 1,360 帧像素一致，存储与跳转成本需权衡 |
| [hybrid.fr.md](hybrid.fr.md) | 构建机型号未记录 / RG | 未记录 | 未记录 | 未复测 | 1,360 帧像素一致，存储与跳转成本需权衡 |
| [hybrid.ja.md](hybrid.ja.md) | 构建机型号未记录 / RG | 未记录 | 未记录 | 未复测 | 1,360 帧像素一致，存储与跳转成本需权衡 |
| [hybrid.md](hybrid.md) | 构建机型号未记录 / RG | 未记录 | 未记录 | 未复测 | 1,360 帧像素一致，存储与跳转成本需权衡 |
| [integration-0.16.1.md](integration-0.16.1.md) | Apple M1 Pro | 0.16.1 | 2026-12-27 | 本机复测 | 同帧颜色与编码一致，个别尾延迟超出警戒线 |
| [motion.en.md](motion.en.md) | 未记录 | motion-preview-1 | 未记录 | 未复测 | 1,350 个预渲染姿势，转头需实时路径 |
| [motion.fr.md](motion.fr.md) | 未记录 | motion-preview-1 | 未记录 | 未复测 | 1,350 个预渲染姿势，转头需实时路径 |
| [motion.ja.md](motion.ja.md) | 未记录 | motion-preview-1 | 未记录 | 未复测 | 1,350 个预渲染姿势，转头需实时路径 |
| [motion.md](motion.md) | 未记录 | motion-preview-1 | 未记录 | 未复测 | 1,350 个预渲染姿势，转头需实时路径 |
| [recording.en.md](recording.en.md) | Rokid RG | 未记录 | 2026-12-18 | 未复测 | 96 段描边约 29.8 次绘制/秒，遮挡有差异 |
| [recording.fr.md](recording.fr.md) | Rokid RG | 未记录 | 2026-12-18 | 未复测 | 96 段描边约 29.8 次绘制/秒，遮挡有差异 |
| [recording.ja.md](recording.ja.md) | Rokid RG | 未记录 | 2026-12-18 | 未复测 | 96 段描边约 29.8 次绘制/秒，遮挡有差异 |
| [rg-1121170.md](rg-1121170.md) | RG-glasses | 0.16.1 | 2026-12-26/2026-12-27 | 真机复测 | 默认未达双门槛，X8 限速通过，长测两次被打断 |
| [rg-comparison.en.md](rg-comparison.en.md) | Rokid RG | 基线 7533421 / Canvas Boost 0.4.0 | 未记录 | 未复测 | 跟练优先更新视角，真人转头待验证 |
| [rg-comparison.fr.md](rg-comparison.fr.md) | Rokid RG | 基线 7533421 / Canvas Boost 0.4.0 | 未记录 | 未复测 | 跟练优先更新视角，真人转头待验证 |
| [rg-comparison.ja.md](rg-comparison.ja.md) | Rokid RG | 基线 7533421 / Canvas Boost 0.4.0 | 未记录 | 未复测 | 跟练优先更新视角，真人转头待验证 |
| [rg-comparison.md](rg-comparison.md) | Rokid RG | 基线 7533421 / Canvas Boost 0.4.0 | 未记录 | 未复测 | 跟练优先更新视角，真人转头待验证 |
| [rg-live-mesh.en.md](rg-live-mesh.en.md) | Rokid RG | Canvas Boost 0.4.0，应用版本未记录 | 2026-12-21 | 未复测 | 平均 48.73 FPS，6 次间隔超过 35 ms |
| [rg-live-mesh.fr.md](rg-live-mesh.fr.md) | Rokid RG | Canvas Boost 0.4.0，应用版本未记录 | 2026-12-21 | 未复测 | 平均 48.73 FPS，6 次间隔超过 35 ms |
| [rg-live-mesh.ja.md](rg-live-mesh.ja.md) | Rokid RG | Canvas Boost 0.4.0，应用版本未记录 | 2026-12-21 | 未复测 | 平均 48.73 FPS，6 次间隔超过 35 ms |
| [rg-live-mesh.md](rg-live-mesh.md) | Rokid RG | Canvas Boost 0.4.0，应用版本未记录 | 2026-12-21 | 未复测 | 平均 48.73 FPS，6 次间隔超过 35 ms |
| [rg-native.en.md](rg-native.en.md) | RG1, RG2, Ink Web | Mono3D 0.21.0 | 2027-01-02 | 仅复算 | RG1 单人 300,000 面一圈 59.53 FPS，32 个共享实例两机均接近 60 FPS |
| [rg-native.fr.md](rg-native.fr.md) | RG1, RG2, Ink Web | Mono3D 0.21.0 | 2027-01-02 | 仅复算 | RG1 单人 300,000 面一圈 59.53 FPS，32 个共享实例两机均接近 60 FPS |
| [rg-native.ja.md](rg-native.ja.md) | RG1, RG2, Ink Web | Mono3D 0.21.0 | 2027-01-02 | 仅复算 | RG1 单人 300,000 面一圈 59.53 FPS，32 个共享实例两机均接近 60 FPS |
| [rg-native.md](rg-native.md) | RG1, RG2, Ink Web | Mono3D 0.21.0 | 2027-01-02 | 仅复算 | RG1 单人 300,000 面一圈 59.53 FPS，32 个共享实例两机均接近 60 FPS |
| [rg-realtime.en.md](rg-realtime.en.md) | Rokid RG | Mono3D 0.14.0 / Canvas Boost 0.4.0 | 未记录 | 未复测 | 双缓冲收益随场景和阶段变化 |
| [rg-realtime.fr.md](rg-realtime.fr.md) | Rokid RG | Mono3D 0.14.0 / Canvas Boost 0.4.0 | 未记录 | 未复测 | 双缓冲收益随场景和阶段变化 |
| [rg-realtime.ja.md](rg-realtime.ja.md) | Rokid RG | Mono3D 0.14.0 / Canvas Boost 0.4.0 | 未记录 | 未复测 | 双缓冲收益随场景和阶段变化 |
| [rg-realtime.md](rg-realtime.md) | Rokid RG | Mono3D 0.14.0 / Canvas Boost 0.4.0 | 未记录 | 未复测 | 双缓冲收益随场景和阶段变化 |
| [rg-style-guide.en.md](rg-style-guide.en.md) | Rokid RG | 未记录 | 未记录 | 未复测 | 沿用动作，分别比较呈现、录屏和 CPU |
| [rg-style-guide.fr.md](rg-style-guide.fr.md) | Rokid RG | 未记录 | 未记录 | 未复测 | 沿用动作，分别比较呈现、录屏和 CPU |
| [rg-style-guide.ja.md](rg-style-guide.ja.md) | Rokid RG | 未记录 | 未记录 | 未复测 | 沿用动作，分别比较呈现、录屏和 CPU |
| [rg-style-guide.md](rg-style-guide.md) | Rokid RG | 未记录 | 未记录 | 未复测 | 沿用动作，分别比较呈现、录屏和 CPU |
| [sequence.fr.md](sequence.fr.md) | Rokid RG | Ink 0.22.0-rc.20261217151341，引擎版本未记录 | 未记录 | 未复测 | 全身马匹实时 3.91、回放 38.50 次提交/秒 |
| [sequence.md](sequence.md) | Rokid RG | Ink 0.22.0-rc.20261217151341，引擎版本未记录 | 未记录 | 未复测 | 全身马匹实时 3.91、回放 38.50 次提交/秒 |
| [单绿3D引擎实测.md](%E5%8D%95%E7%BB%BF3D%E5%BC%95%E6%93%8E%E5%AE%9E%E6%B5%8B.md) | i9-13900K / 模拟器 | 马术大师 0.12.0 | 未记录 | 未复测 | 内核计时与整包转头需分别复测 |
| [录屏与帧率.md](%E5%BD%95%E5%B1%8F%E4%B8%8E%E5%B8%A7%E7%8E%87.md) | Rokid RG | 未记录 | 2026-12-18 | 未复测 | 96 段描边约 29.8 次绘制/秒，遮挡有差异 |

| 原始文件 | 元数据来源 | SHA-256 |
| --- | --- | --- |
| [dynamic-rg.json](dynamic-rg.json) | [dynamic.md](dynamic.md) | 8627fe19a4fcb536e91d757024b1efd001a64f9d20b54db3460f3cd451e55464 |
| [host-1121170/base-horse.json](host-1121170/base-horse.json) | [host-1121170.md](host-1121170.md) | 57383a11eb2c9376cd11a86a3cc86c596ae76c35e0d3dabb1676a72d768b32a2 |
| [host-1121170/horse.json](host-1121170/horse.json) | [host-1121170.md](host-1121170.md) | fe48777ff4547ccb9ec598d3963414256929bb75b08874c47c10792b6769e58e |
| [host-1121170/paired.json](host-1121170/paired.json) | [host-1121170.md](host-1121170.md) | 24f2197065c6ecad8b371ba8ac3dd1c18f41e70335d67230b9e877c72a661451 |
| [integration-0.16.1.json](integration-0.16.1.json) | [integration-0.16.1.md](integration-0.16.1.md) | 072a3eea23260e102f9df2af0356e2eddb8f980c70fbf01fe972bdca336f4de4 |
| [rg-1121170.json](rg-1121170.json) | [rg-1121170.md](rg-1121170.md) | f9cbf868690814ef9fb382bde780b9e7fee5ee2eb19b32fa4912b2ad57d1f944 |
| [rg-comparison.json](rg-comparison.json) | [rg-comparison.md](rg-comparison.md) | a995e97dc36488ebe46b1f2b4b79c0bf440498e281c7a3974b7f00d11587beaf |
| [rg-live-mesh.json](rg-live-mesh.json) | [rg-live-mesh.md](rg-live-mesh.md) | 7a60b2f948649d9e53126f22d2e040757b73c7341871066d30fdf089d4a97fd1 |
| [rg-live-mesh.svg](rg-live-mesh.svg) | [rg-live-mesh.md](rg-live-mesh.md) | 3045602057d02d8711db3d1022e013e17148ecf9f86f1cdd270b2f360d47ec9d |
| [rg-native/ink-web.csv](rg-native/ink-web.csv) | [rg-native.md](rg-native.md) | e8ae37a6a0620d199f372674957de30b7b9937c1332482fb054dbcdf9d25eafe |
| [rg-native/models.csv](rg-native/models.csv) | [rg-native.md](rg-native.md) | f3a8dc15de907f9a85f4e97c765886f84cc74da1ac69c1514d25cd6c257eaf7a |
| [rg-native/rg1.svg](rg-native/rg1.svg) | [rg-native.md](rg-native.md) | 110b9fb71cff8439e9277e7b3ad8ac6df6ff368d49d6b04d6596beed53e9396f |
| [rg-native/scenes.csv](rg-native/scenes.csv) | [rg-native.md](rg-native.md) | 1e4e872064c3dd8e8011e1205abf49abcc8612de3585bba8d8466778705da311 |
| [rg-native/silhouettes.csv](rg-native/silhouettes.csv) | [rg-native.md](rg-native.md) | 5bdd8668291ea73d69575c1d3ad86352c644361566026d9c4fea5948caa73b20 |
| [rg-native/single.csv](rg-native/single.csv) | [rg-native.md](rg-native.md) | 8bcafd234ef90d139c7b0fbb1e23e375f2696f7ad887efba879e0a06d5de4a5a |
| [rg-realtime.json](rg-realtime.json) | [rg-realtime.md](rg-realtime.md) | 8a6cf288adcea405b33a422951ec16e064a089a56c58669c37aaea56213f41cf |
| [rg-recording.json](rg-recording.json) | [录屏与帧率.md](%E5%BD%95%E5%B1%8F%E4%B8%8E%E5%B8%A7%E7%8E%87.md) | 11071483aad483040b891031a6502c2238d0c2c338b5cf337bf104e9c0710988 |
| [rg-styles/misa.png](rg-styles/misa.png) | [rg-style-guide.md](rg-style-guide.md) | 005cab089f97d112a114c2f8ca951495cf44835a6489b8708430428da7ca5145 |
| [rg-styles/monkey.png](rg-styles/monkey.png) | [rg-style-guide.md](rg-style-guide.md) | 78fe40517ada9331ffbdd1edb38a7f29f6e21685389264be1d83ba1cb9d5e59a |
| [rg-styles/results.json](rg-styles/results.json) | [rg-style-guide.md](rg-style-guide.md) | c55a8a5bbac660453fc1344d5109794b142cc49d47a1a8525d2c9f34a8fddda2 |
| [rg-styles/space.png](rg-styles/space.png) | [rg-style-guide.md](rg-style-guide.md) | 0b82a79060fdf9b10955d91826ebd8b14f390949bfcad7df370aea7f9d70d177 |
| [rg-styles/tianyi.png](rg-styles/tianyi.png) | [rg-style-guide.md](rg-style-guide.md) | ce27f074b3542a4cf54f67a5e25782f1d0703cf4fdb0769da424cd902d8a7878 |
| [spatial-rg.json](spatial-rg.json) | [dynamic.md](dynamic.md) | 127ad2d6cf80a2f35c07e31e2575f43cba98eafdabecdc0e2964144eb97f253a |
| [单绿3D引擎.json](%E5%8D%95%E7%BB%BF3D%E5%BC%95%E6%93%8E.json) | [单绿3D引擎实测.md](%E5%8D%95%E7%BB%BF3D%E5%BC%95%E6%93%8E%E5%AE%9E%E6%B5%8B.md) | a8e1f92aded5624f4fa9c91dac9c51bd759e9e3bbd97e97cd2e37f6ecab833bb |
| [沉浸转头同步取样.json](%E6%B2%89%E6%B5%B8%E8%BD%AC%E5%A4%B4%E5%90%8C%E6%AD%A5%E5%8F%96%E6%A0%B7.json) | [单绿3D引擎实测.md](%E5%8D%95%E7%BB%BF3D%E5%BC%95%E6%93%8E%E5%AE%9E%E6%B5%8B.md) | 7668657b587765d7671066debea91f8987f8d1f517e17ee78634ead79ab0c590 |
| [沉浸转头实测.json](%E6%B2%89%E6%B5%B8%E8%BD%AC%E5%A4%B4%E5%AE%9E%E6%B5%8B.json) | [单绿3D引擎实测.md](%E5%8D%95%E7%BB%BF3D%E5%BC%95%E6%93%8E%E5%AE%9E%E6%B5%8B.md) | fefe3eb6acf3832ad7c4eb71e4e0d3fe7cf0bca7ec62fa23beed05148319f53c |
<!-- /mono3d-report-index -->
