# Ink 0.22 への移行

[简体中文](NATIVE-INK.md) · [English](NATIVE-INK.en.md) · [日本語](NATIVE-INK.ja.md) · [Français](NATIVE-INK.fr.md)

最新のソース一式のルートで `npm run build:ink -- ../eye eye --lang=ja` を実行すると、Ink 0.22 のネイティブ版ができます。上下で動作を切り替え、決定で一時停止と再生を切り替えます。厳密な時刻、頭の動き、角度指定には従来版を使ってください。各パッケージの描画方式は一つです。失敗時は別途作成した互換版を手動で開きます。

最新のソース一式を用意し、ルートで Node 22 または 24 を使います。出力先には新しいパスを指定します。パッケージ作成と読み戻しには `@yodaos-pkg/aix-cli@1.0.0` の実行ファイルを `AIX_CLI` に設定します。

本番では衣装を一つに絞り、使う動作だけを指定します。 `npm run dist:ink -- ../jog gym --model=original --actions=jog --lang=ja`

```sh
npm run setup:tests
npm run build:ink -- ../eye eye --lang=ja
node tools/create-starters.mjs ../start ja --projects --renderer=auto
node tools/check-starter-projects.mjs ../start/projects --pack ../proof
npm run demo:gym -- ../gym ja --renderer=auto --pack
npm run demo:misa-eye-v3 -- ../timed ja timed --renderer=auto --pack
npm run dist:ink -- ../stage gym --descriptor=examples/ink/stage.json --stage
npm run dist:ink -- ../hurdle geometry --hurdle
npm run dist:ink -- ../bench eye --bench
npm run dist:ink -- ../control eye --bench --renderer=wasm
npm run dist:ink -- ../old dynamic --host=0.21.1
npm run dist:local -- ../batch all --renderer=auto --no-preview
npm run dist:local -- ../batch all --renderer=auto --no-preview --check
```

## 移行表

| 入口 | ネイティブのプレビュー | 従来版を使う機能 |
|---|---|---|
| スターター | 静止モデル、ドラッグ回転の立方体、Gym の動作選択 | 従来の `--projects` で Canvas、3DoF、メニュー |
| デモ | `misa-eye-v3`、`misa-360`、`gym`、`taichi`、`dynamic`、4 言語の `motion` | 従来のプロファイル、6 秒ごとの切替、45°刻み、フェード、動的メッシュ、軌跡、頭部追跡、再開位置 |
| 形状とモデル | 基本形状、静的メッシュ、不透明で自己完結した GLB、骨格と名前付き動作 | 動的合成、面選択、未対応の材質 |
| Scene と Stage | 固定カメラ、標準配置の単一レイヤー、名前付き動作とキー | マーカー、シーク、外部時計、切り抜き、プラグイン、視点補正 |
| 照明 | `--light=dual` で主光と補助光を近似。黒背景と固定視点での `--native-contact` は描画が 2 回増加 | 正確な輪郭と接地表現は Eye R2 または Gym |
| 配布 | 0.22 で `dist:local` に `--renderer=auto` を指定すると新しい ID で 24 本を生成 | 従来の 32 本は操作と `--identity-from` を維持 |

従来のデモ、スターター、一括生成では対象を省略すると操作を維持します。単純な入力に `--renderer=auto` または `--host=0.22.1` を指定すると動作選択用になります。ネイティブ必須なら `--renderer=native`、互換版なら `--renderer=wasm` を選びます。従来パッケージには安定版のホストが必要です。対応する RC には独立した `dist:ink` を使います。描画禁止時は停止します。各パッケージの描画方式は一つです。実行時に失敗したら終了し、別途作成した互換版を手動で開きます。

Gym は衣装、共有する動作データ、縄を一つの GLB に収め、着替え時の再読み込みを避けます。見えない衣装も GPU へ送られます。Ink Web 0.22.1 の観測では全装備で描画 4 回（10,704 インデックス）、単一衣装のジョギングでは 1 回（3,000）でした。縄跳びを除くと縄のメッシュも外れます。容量だけでは速度は判断できません。`--bench` は 90°から 5 秒静止、毎秒 24°で 15 秒回転、5 秒静止します。`--paused` は開始時の一時停止だけを指定します。太極拳の `--forms` は R で同じ型を最初から再生します。Scene または Stage の記述子がある場合は一時停止を維持します。同一フレーム内で同じ動作を繰り返し指定しても、先頭に戻すのは 1 回です。

## ローカル取り込み

対応する GLB 全体を使う場合は `model --glb=FILE` を指定します。MASK と BLEND は再生中でも表示されないことがあるため、直接のネイティブ生成では拒否します。面数に合わせて prop 300、character 750、coach 1200 を選びます。`--clip` は選んだ動作を別のプロジェクトにします。BIN に未使用のテクスチャや他の動作が残ることがあるため、取り込んだデータは配布しないでください。

```sh
npm ci --ignore-scripts --prefix tools/glb
npm run hyper3d -- sample ../robot.glb
npm run hyper3d -- import ../robot.glb ../orbit --renderer auto --pack
npm run hyper3d -- import examples/characters/misa-360/Misa.glb ../rig --preset coach --clip 6 --renderer native --pack
npm run hyper3d -- import examples/characters/monkey-v3/Honey.glb ../honey-compat --preset character --renderer wasm --clip 0
```

`mesh.json`、`aiui`、`motion-aiui` を確認します。Honey の例に `--pack` を付けると読み戻しもできます。対象ホストで画面、動作、非表示、再表示、一時停止を確認します。読み戻しや再生中の表示だけでは描画は確認できません。

## アプリへの組み込み

上記の Stage と[定義ファイル](../examples/ink/stage.json)を使い、ビルド時にカタログを保存します。ページと従来のアダプターはアプリ側で用意してください。URL だけでは検証できません。未検証の場合は `assetReady:false` にします。動作を最初から再生するには元のサンプラーを共有する検証済み別名が必要です。不足時は最初からアダプターを使うか、作成を拒否します。Scene には `openInkScene` を使います。既存の `createStage` と `createMono3DPlayer` の動作は変わりません。

```js
// Node
import {readFileSync} from 'node:fs'
import {inkModel} from 'aiui-mono3d/ink/build'
const catalog = {original: {src: '/assets/actor.glb',
  ...inkModel(readFileSync('../stage/assets/actor.glb'))}}
```

```js
// Ink
import {openInkStage} from 'aiui-mono3d/stage'
const {decision, player} = openInkStage(descriptor, {
  assets: catalog, write: patch => page.setData(patch),
  wasm: () => mountExistingStage(descriptor)
}, navigator)
player?.show()
```
