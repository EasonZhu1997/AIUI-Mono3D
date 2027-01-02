# AIUI Mono3D の使い方

[简体中文](SKILL.md) · [English](SKILL.en.md) · **日本語** · [Français](SKILL.fr.md)

まず、見た目の確認、既存ページへの組み込み、独立したシーンのどれが必要かを決めます。プレビューだけなら配布は不要です。既存のアプリ ID、操作、描画ループを保ちます。

ネイティブ版にはリポジトリ全体が必要です。単体スキルでは従来の Canvas 版を生成します。 `node tools/create-starters.mjs ./native ja --projects --renderer=auto` · [移行表](../../docs/NATIVE-INK.ja.md)

## スキル単体で試す

Node.js 22 または 24 を使い、`<skill>` をこのディレクトリに置き換えます。親が存在する未使用の出力先を指定してください。追加の依存関係はありません。ジェネレーターの UI は `--lang zh`（既定）と `--lang fr` に対応します。

```sh
node "<skill>/scripts/create.mjs" ./mono3d-demo --style misa
node "<skill>/scripts/check-page.mjs" ./mono3d-demo/app/pages/index/index.ink stage
```

`mono3d-demo/preview.html` をオフラインで開き、`misa`、`monkey`、`space`、`tianyi` の見た目、停止、回転、再開を確認します。走る動作は共通です。`mono3d-demo/app` ではタップまたは Enter で切り替えます。既定の目標は 40 FPS で、`--fps` に 1〜240 の整数を指定できます。実際の速度はホストの負荷に左右されます。

## 既存ページに組み込む

[check-page.mjs](scripts/check-page.mjs) に HTML または Ink のパスと、必要なら対象の canvas ID を渡します。`mono3d-runner.js` と `LICENSE` をコピーし、`createRunner(ctx, 'misa')` を一度だけ呼びます。背景の後、HUD の前に `runner.draw(elapsedMs / 1000, 0)` を呼びます。第 2 引数はラジアン単位のヨー角です。`runner.setStyle('space')` で見た目を変更できます。

[静止画のレイヤー](references/pages.md#static) または [Ink 専用の描画面](references/pages.md#ink) を使います。消去と必要な画面送信はホスト側で 1 回ずつ行い、480 × 352 の比率を保ちます。非表示でコールバックを止め、復帰時に時計の基準をリセットします。再入場でも再生が加速せず、元の操作が使えるか確認します。

## リポジトリから作る

ルートで `node tools/create-starters.mjs ./starters ja --projects` を実行し、`node tools/check-starter-projects.mjs ./starters/projects` で確認します。[3DoF の Cube](references/pages.md#cube)、[Gym のコーチ](references/pages.md#gym)、[Stage の練習とメニュー](references/pages.md#stage) を選びます。[エンジン](references/engine.ja.md)と[移行手順](../../docs/INTEGRATION.ja.md)も参照してください。

[3 種類の操作テンプレート](references/interaction-lab.md)でコーチ、空間ガイド、メニューを試せます。頭の向きはローカルで模擬します。書き出す JSON は設定のみで、素材は含みません。

[トップページ](../../index.html) は Gym です。太極拳のみのページは `npm run preview:taichi -- ../Misa-TaiChi.html ja` で作れます。[素材の利用条件](../../examples/characters/misa-taichi/ASSETS.md)と、背面まで表示する [Misa 360](../../examples/characters/misa-360/README.md) も確認してください。

ローカルの AIX CLI がある場合は `aix check ./mono3d-demo/app` で確認します。オフライン、シミュレーション、実機の記録は区別します。[ローカルビルド](../../docs/RELEASE.ja.md)
