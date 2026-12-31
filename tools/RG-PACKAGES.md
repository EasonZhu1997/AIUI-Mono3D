# RG 诊断包的身份复核

这 12 个项目与普通 32 包、原生中英文两包分开。首次生成时沿用底层工具写入的 agent.id，同步保存裸 UUID 到 .aix/agent-id。已有诊断工程可用如下命令重建。保留原目录及隐藏文件。

```sh
node tools/rg-realtime.mjs "$OUT/jog" Jog cycle --identity-from "$ORIGINAL/rg-Jog-cycle"
node tools/check-rg-packages.mjs "$ORIGINAL" --pin
```

ORIGINAL 应为已核实的旧工程根目录，含 rg-Horse-native 到 rg-Open-cycle 的 12 个子目录。以已有 agent.json 为准，不采纳错包 Reader 的随机 UUID。按 matrix 固定顺序计算项目名到 agent.id 的 JSON 摘要。首次人工核对原件并把摘要记入独立证据，后续传固定 PIN，不能每次从待验包重算信任值。编号或模式不匹配、重复身份、缺项会失败。

```sh
export AIX_CLI=/path/to/local/aix
node tools/check-rg-packages.mjs "$ORIGINAL" "$PIN" "$OUT/rg"
node tools/check-rg-packages.mjs "$ORIGINAL" "$PIN" "$OUT/rg" --check
node tools/check-native-3d.mjs "$OUT/native"
node --test --test-concurrency=1 tools/rg-identity.test.mjs tools/example-resume.test.mjs tools/native-3d-identity.test.mjs
```

使用官方 aix-cli 1.0.0 与同一安装中的 Reader，输出到新目录。每次核对 12 项并封装故意错配的临时反例，要求 Reader 严格身份断言失败。--check 不覆盖原件。另复制输出目录并移走、调换任一 AIX，复查副本应返回非零。包版本 UUID 与应用 ID 含义不同，重封不保证整包哈希不变。RG 与原生页面都没有外部数据参数，显式声明 schema.data 为原来 Reader 默认返回的空对象。原生仍限 0.22 及以上。
