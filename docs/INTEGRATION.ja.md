# Canvas と Ink に Mono3D を組み込む

[简体中文](INTEGRATION.md) · [English](INTEGRATION.en.md) · **日本語** · [Français](INTEGRATION.fr.md)

まず描画の担当を決めます。すでにループ、背景、HUD がある場合は描画関数を追加します。専用のコーチやメニューでは 1 つのプレーヤーに時計と画面送信を任せます。[スキル単体](../skills/aiui-mono3d/SKILL.ja.md)でも 4 種類のキャラクターを試せます。以下はローカルのリポジトリのルートで Node.js 22 または 24 を使う手順です。

Ink では `createPlaybackCheckpoint` で再開位置を一度だけ保存し、`createPlayback` が返すプレーヤーの `play` に `startMs` を渡します。フォーカスを失ったときは `SceneCamera.setFocused(false)` を呼びます。`createPlaybackTrace` は診断時だけ有効にします。[再開、計測、検証の手順（中国語）](PLAYBACK-RECOVERY.md)を参照してください。

手元のモデルは[任意の Hyper3D / GLB ツール](HYPER3D.ja.md)で単色緑のメッシュに変換できます。回転表示やスキン付きアニメーションの Ink プロジェクトをオフラインで作成でき、キーは不要です。

## ネイティブ版で始める

最新のソース一式のルートで `npm run build:ink -- ../eye eye --lang=ja` を実行すると、Ink 0.22 のネイティブ版ができます。上下で動作を切り替え、決定で一時停止と再生を切り替えます。厳密な時刻、頭の動き、角度指定には従来版を使ってください。各パッケージの描画方式は一つです。失敗時は別途作成した互換版を手動で開きます。 [移行表](NATIVE-INK.ja.md)

```sh
node tools/create-starters.mjs ./native ja --projects --renderer=auto
node tools/check-starter-projects.mjs ./native/projects
```

`--renderer=auto` で静止モデル、ドラッグで回せる立方体、ジムの動作選択画面を生成します。以下の従来のコマンドでは Canvas、3DoF、メニューを維持します。

## Canvas と従来の操作

以下のコマンドは `v0.21.0` のソース一式から実行します。スキル単体のインストールにはリポジトリのツールが含まれないため、ソース ZIP を展開してください。ファイルの生成と検査には npm パッケージの事前インストール、AIX CLI、ブラウザーは不要です。リリース版 `v0.16.1` には `check-page.mjs`、3 つのテンプレート、[画質設定](../examples/stage-lab/QUALITY.md)、[単体のデバッグパネル](../examples/debug-panel/README.md)は含まれません。

```sh
node tools/create-starters.mjs ./starters ja --projects
node tools/check-starter-projects.mjs ./starters/projects
node skills/aiui-mono3d/scripts/check-page.mjs ./starters/projects/cube/pages/index/index.ink stage
```

未使用の出力先を選びます。`--projects` を省略すると、単独で開ける HTML 3 点と権利表示だけが生成され、後の 2 つの検査は不要です。`zh|en|ja|fr` は Gym の言語です。静止画にはメニューがなく、Cube の Web 版は中国語です。プロジェクト検査の対象は未変更の 3 例です。

| 用途 | Web と Ink | 組み込み |
| --- | --- | --- |
| 静止画 | `static.html` · `projects/static` | [createRunner](../skills/aiui-mono3d/references/pages.md#static) は描画のみ行います。秒数とラジアン単位のヨー角を渡します。 |
| 3DoF 空間ガイド | `cube.html` · `projects/cube` | [bindCube](../skills/aiui-mono3d/references/pages.md#cube) は画面全体を更新します。Web では面の選択を模擬できます。Ink は Enter で停止、R で再調整し、戻る操作はホストに任せます。 |
| Gym | `gym.html` · `projects/gym` | [createGym](../skills/aiui-mono3d/references/pages.md#gym) には同じビルドのカタログ、モデル、動作を使います。既定は stock です。 |

## 既存のページ

1. `check-page.mjs` に自分の HTML または Ink を渡します。canvas が 1 個なら ID は省略できます。静的なタグだけを調べるので、動的な寸法は実行時に確認します。960 × 704 の Gym Web 版でも入力座標は 480 × 352 に換算します。
2. Canvas は既存のループで 1 回消去し、背景と HUD の間で描画して必要な場合だけ 1 回送信します。Ink では[専用 canvas のコールバック](../skills/aiui-mono3d/references/pages.md#ink)を統合します。ページごと追加する場合は、生成した `pages/index/index.ink` を `pages/coach/index.ink` に、必要な素材を `assets/` にコピーします。同名ファイルの衝突を避け、インポート先を調整します。元の `app.json` の `pages` に `pages/coach/index` を追加します。元の `agent.json`、`.aix/agent-id`、ルート、ライセンス表示は残します。
3. 準備済みで表示中のときだけ開始します。非表示ではコールバックを止めるか `hide()` を呼びます。終了時には `dispose()` を呼び、非同期処理の完了時にページが有効か再確認します。入力とエラー処理は[コード例](../skills/aiui-mono3d/references/engine.ja.md)を参照してください。

## 構成、API、ホスト

- [公開 API](../package.json) の `aiui-mono3d/scene` が提供する `defineScene` と `createMono3DPlayer` は 1 層のキャラクターを扱い、`mount` で描画処理を受け取ります。`createGym` は `aiui-mono3d/misa-gym` から読み込みます。JS、Wasm、`AssetLoader` のマニフェストと動作は同じビルドで揃えます。
- `aiui-mono3d/stage` の `defineStage` と `createStage` は複数レイヤーやトリガーに対応します。[2 人の練習](../examples/stage-lab/training.js)と[メニュー](../examples/stage-lab/menu.js)は同じ[接続例](../skills/aiui-mono3d/references/pages.md#stage)で使えます。関数はシーンのデータと分けて渡します。
- [ホストの対応表](HOST-COMPATIBILITY.md)で、ブラウザーの自動画面更新、Ink の任意の `flush` と停止可能な時計を確認します。`SceneCamera` は `fixed` が既定です。デスクトップでは `simulate`、許可を得た場合は `head` を選べます。3DoF はその場での回転のみです。`GazeController` は頭の向きによる滞留を検出し、視線や位置は測定しません。ずれには `recenter()` を使い、信号がないときは固定視点と手動操作を残します。

## 移行と切り戻し

既存の `bindCube` と `createGym` はそのまま使えます。複数レイヤーやトリガーが必要なときに Stage を選びます。[互換性](COMPATIBILITY.md)を参照し、`characterABI`、マニフェストの `format`、素材の `version` の完全一致を確認します。切り戻し用に動作確認済みの一式を残します。0.x の廃止猶予期間は提案段階で、確約はありません。[ローカルビルドと復元](RELEASE.ja.md)
