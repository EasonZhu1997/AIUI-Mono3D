# 电脑版 Ink Web SDK 全量功能检查（可选）

用公开的 `@yodaos-pkg/ink`（npm，Apache-2.0，无需登录）在隔离的无头 Chrome 里运行本仓库能生成的每个 Ink 工程，逐页检查：绘制、动画、按键与 Ring 输入、隐藏再显示、卸载、没有异常和外部请求。**不进 `npm test`**，也不依赖 GitHub Actions，在 CI 停用期间可在本机复跑。

```sh
npm run check:ink-sdk                                  # 0.22.1，工作目录 $TMPDIR/mono3d-ink-sdk
npm run check:ink-sdk -- --sdk-version 0.21.1 --skip-build  # 另一个运行时版本，复用已生成的工程
npm run check:ink-sdk -- --work NEW_DIR --only starter --limit 3  # 只跑一部分
```

选项：`--work DIR`、`--sdk-version X.Y.Z`、`--sdk DIR`（已装好的包目录）、`--only 文本`、`--limit N`、`--skip-build`（复用 `catalog.json` 和 Node 参考帧）。

需要：

- Node 22 或 24，本机 Chrome 或 Chromium（用 `CHROME_BIN` 指定可执行文件，macOS 默认 `/Applications/Google Chrome.app`）。
- 第一次运行时从 npm 安装运行时包（只此一步联网），放在工作目录，不进仓库，也不进 `devDependencies`。之后断网也能跑。浏览器侧所有非回环地址都解析失败，页面产生的外部请求会被记为失败。
- 耗时：95 个工程，空闲机器上约十几分钟；主机负载高时明显更慢。

产物都在工作目录：`catalog.json`、`node-ref/`（Node 端参考帧）、`func-<版本>/`（每页一份 JSON 和首帧 RGBA）、`verdict-<版本>.json`。`verdict.mjs` 的 `compareRuns(a,b)` 逐页比较两次运行（例如 0.22.1 对 0.21.1，或和上一次的结果对比）。

`recording/root` 和 `scenes/recording` 在 Wasm 就绪后有 3 秒准备时间。检查器收到页面的 `MONO3D ready` 后将冻结的虚拟时钟推进 3.1 秒，再取首帧。重新显示后等待 5 秒再检查。两页仍须通过相同的亮像素、异常和外部请求检查。原生示例 `proto/native-zh` 和 `proto/native-en` 需要 Ink 0.22，0.21 只能显示备用文字，隐藏文字的变体会报告空白。

不能证明的：性能和功耗（这个运行时在 Wasm 里解释页面脚本和 Wasm，与眼镜不同），immersive-ar 会话，系统图层，真实传感器。32 个发布工程只生成目录，不打 AIX；封装和回读见 `docs/RELEASE.md`。
