# Mono3D のローカルビルドと移行

[中文](RELEASE.md) · [English](RELEASE.en.md) · [日本語](RELEASE.ja.md) · [Français](RELEASE.fr.md)

[ABI、アセットのバージョンとオフライン移行（中国語）](COMPATIBILITY.md) · [既存の Canvas と Ink に組み込む](INTEGRATION.ja.md)

リポジトリのルートで Node 22 または 24 を使います。すべて同じシェルで実行し、エラーが出たら停止してください。作業中の変更を守るため、一時コピーを推奨します。Chrome または Chromium が見つからない場合は、実行ファイルを `CHROME_BIN` に指定します。

## ネイティブ版の生成と読み戻し

最新のソース一式のルートで `npm run build:ink -- ../eye eye --lang=ja` を実行すると、Ink 0.22 のネイティブ版ができます。上下で動作を切り替え、決定で一時停止と再生を切り替えます。厳密な時刻、頭の動き、角度指定には従来版を使ってください。各パッケージの描画方式は一つです。失敗時は別途作成した互換版を手動で開きます。 [移行表](NATIVE-INK.ja.md)

二つの `dist:local` コマンドの両方に `--renderer=auto` を追加すると、4 言語で新規 ID の 24 パッケージを生成して再検査できます。従来の 32 パッケージと公開済み ID には以下の互換版を使います。

## コピーして使える 3 つのテンプレート

```sh
out=$(mktemp -d)
node tools/create-starters.mjs "$out/native" --projects --renderer=auto
node tools/check-starter-projects.mjs "$out/native/projects"
node tools/create-starters.mjs "$out/start" --projects
node tools/check-starters.mjs "$out/start"
node tools/check-starter-projects.mjs "$out/start/projects"
```

最初の Node コマンドの末尾に `zh`、`en`、`ja`、`fr` のいずれかを加えると、ジムの言語を固定できます。既定は自動選択です。出力先には新しいディレクトリを指定します。各 HTML は単独で開けます。ライセンスと素材に関する注意書きも保管してください。

任意の `--projects` を付けると、`projects/static`、`projects/cube`、`projects/gym` に Ink プロジェクトも作成します。各プロジェクトに `agent.json`、`app.json`、`.aix/agent-id`、素材、ライセンスが含まれます。ジムのプロジェクトは既定で中国語です。隠しファイルごとコピーし、編集前に確認してください。立方体は回転のみの 3DoF で、センサーがなければ視点を固定します。Enter で一時停止と再開、R で再調整します。戻る操作はホストに任せます。オプションを省いた場合はプロジェクトの検証と梱包も省きます。実機での動作確認は別途必要です。

- `static.html` は [createRunner](../skills/aiui-mono3d/assets/mono3d-runner.js) を一度だけ呼び出します。`actor.draw(0.2,0)` の秒数とヨー角（ラジアン）で姿勢を変更できます。[AIUI スキル](../skills/aiui-mono3d/SKILL.ja.md)
- `cube.html` は[立方体のシーン](../examples/cube-lab/scene.js)です。注視モードでドラッグして 3DoF を模擬し、タップ操作に戻してから退出、再入場します。画面は元の中国語版です。
- `gym.html` は[ジムのテンプレート](../examples/characters/misa-gym/viewer.html.in)を使い、固定視点で始まります。URL 末尾の `#mono3d-stats` でデバッグ表示を有効にし、削除して再読み込みすると閉じます。[パネルの再検証](../tools/GYM-STATS.ja.md)

## ビルドと検証

```sh
unset MONO3D_LOCAL_GYM AIX_ONLY
npm run setup:tests
npm run demo
npm run check:offline
npm run build:gym -- --check
npm test
npm run test:tooling
node tools/report-index.mjs --check
npm run test:browser
node tools/demo.mjs --split "$out/dev" --manifest
node tools/gym.mjs --html "$out/single.html"
node tools/check-gym-offline.mjs --single "$out/single.html" --split "$out/dev" --development .
node tools/check-gym-entry.mjs "$out/single.html" . --development
npm run check:release
npm run check:ink-budget -- --all --layers
node tools/check-gym-panel.mjs "$out/dev/index.html"
```

通常は `npm run check:ink-budget` で主要 35 ページを確認できます。全件検査ではプロジェクト版 42 ページ、単体版 60 ページ、分割読み込み版 240 ページの UTF-8 バイト数、128 KiB までの残り容量、SHA-256 を出力します。

`npm run demo` は生成ファイルを更新します。初回のテスト用パッケージの導入にはキャッシュかレジストリへの接続が必要です。`Stale` が出たらリビジョンを確認し、一式を再生成します。分割版は `index.html`、`index.js`、`engine.js`、`engine.js.map` を同じ場所に置きます。単一ファイルで渡す場合は `single.html` を使います。オフラインで一時停止、再開、視点切替、旧ビューアからの復帰を確認します。同一環境の結果を `node tools/perf-trend.mjs base.json current.json` で比較します。描画の送信頻度と実際の画面表示は別々に記録します。[レポート一覧](../reports/README.md)

## ローカルでのパッケージ作成

公式 `@yodaos-pkg/aix-cli@1.0.0` の実行ファイルの絶対パスを `AIX_CLI` に設定し、同じ版の Reader を使います。CI では公開素材のビルドと検証だけを行います。非公開素材の処理とパッケージ作成はローカルに限定します。

```sh
test -x "$AIX_CLI"
export GITHUB_SHA=$(git rev-parse HEAD)
AIX_CLI="$AIX_CLI" node tools/check-starter-projects.mjs "$out/native/projects" --pack "$out/native-readback"
AIX_CLI="$AIX_CLI" node tools/check-starter-projects.mjs "$out/start/projects" --pack "$out/readback"
(cd "$out/readback" && shasum -a 256 --check SHA256SUMS)
AIX_CLI="$AIX_CLI" npm run dist:local -- "$out/dist" all --no-preview
AIX_CLI="$AIX_CLI" npm run dist:local -- "$out/dist" all --no-preview --check
(cd "$out/dist/aix" && shasum -a 256 --check SHA256SUMS)
node tools/inspect/assets.mjs "$out/dist/motions" "$(node -p 'require("./package.json").version')" --http
node tools/check-gym-offline.mjs --single "$out/dist/web/Misa-Gym.html"
```

開発時はトップページ、5 個の gym-*.js と gym-engine.js.map を同じフォルダーに置きます。配布用の HTML は単独で動作します。--no-preview は SDK のプレビューとバージョン照会を省きます。--check を追加すると元データを変えずに一時領域でソース、公式 Reader の結果、HTML とマニフェストを検証できます。

8 構成 × 4 言語で 32 個の AIX、4 個の独立した HTML、プロジェクト、動作データの分割ファイル、`AIX.json` が生成されます。`checks/` の各 `aix check` の診断が空であること、読み戻し、`aix/SHA256SUMS`、素材の使用権を確認します。再作成時に UUID が変わる場合があります。失敗したら CLI、Reader、言語を確認して新しいディレクトリで再試行します。

### 公開済みアプリの識別子を引き継ぐ

通常のローカルビルドでは、新規プロジェクトごとに識別子を生成します。Mono3D の公開版を更新する場合に限り、[v0.16.1 AIX.json](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.16.1/AIX.json) を変更せずに `$out/v0.16.1-AIX.json` として保存します。SHA-256 は `3aea10c1ca14cd7e4a4c05260118538851011d0f99bd6ec488596a85cdacb8ac` です。上記の 2 つの `dist:local` コマンドには同じ新規ディレクトリを指定し、どちらも `all` と `--no-preview` の間に `--identity-from "$out/v0.16.1-AIX.json"` を追加します。2 番目の末尾は `--check` のままにします。

ツールはマニフェスト全体を検証し、ファイル名、言語、構成、カーネルが一致するプロジェクトに元の `agent.id` を適用します。新版のバージョン、内部 UUID、パッケージ ID、ハッシュ値は別々に確認します。パッケージ作成と Reader による検査で確認できるのはパッケージ内の識別子です。更新後の状態保持は実機で別途検証してください。

## ローカルレポートと再計算

4 コマンドとも `-- --help` で使い方を確認できます。一時ディレクトリの `reports/` に保存し、リポジトリの索引を維持します。ベンチマークは指定したローカル基準版のコードを実行します。信頼できる版を使い、空いているホストで順番に実行してください。`--check` は保存済みデータを読み取って検証します。過去の記録には出所を明記します。日時、CPU、OS は再計算したホストの情報です。

`inspect:all` では分割素材と動作を別々に検証します。素材ディレクトリと期待する版を指定してください。`--http` はローカルの圧縮ファイルを検証します。合成例 `--sample`、公開モデル `--misa`、自分のセッション JSON から選びます。合成例だけで本番動作の合否は判断できません。パッケージの対象は `all`、`legacy`、`taichi`、`gym` で、完了時に `build.json` が保存されます。パスの重複、入力不足、版の不一致、検証失敗時は元の出力を残し、引数を確認して新しいパスで再実行します。ダウンロードや公開は行いません。

```sh
mkdir "$out/reports"
export BASELINE_SHA=4f6fe35379a42fa48f1a4736a5bb41790f4efb28
mkdir "$out/original"
git archive "$BASELINE_SHA" | tar -xf - -C "$out/original"
npm run bench:all -- "$out/reports/bench" "$out/original"
npm run bench:all -- --check "$out/reports/bench"
npm run trace:analyze -- --report "$out/reports/trace.json" historical-fixed30 tools/rg-trace/data/fixed30.json.gz 120 180
npm run inspect:all -- "$out/reports/review" "$out/dist/motions" "$(node -p 'require("./package.json").version')" --sample --http
```

## CHANGELOG のひな形

- 互換性。旧 API、既定の stock、固定視点、3DoF、センサーなしのフォールバックの検証範囲を記載します。
- 移行。変更するファイルとコマンドを列挙します。既存の呼び出しは変更不要です。分割版に移行するときは 4 ファイルを一緒に更新します。
- 切り戻し。以前の対応するソースと生成物一式を戻し、デバッグ用のフラグメントを削除してオフライン検証を繰り返します。ローカル、リモート CI、実機の未検証項目を区別します。
