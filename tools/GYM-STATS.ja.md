# 運動館の統計パネルと負荷の再測定

[中文](GYM-STATS.md) · [English](GYM-STATS.en.md) · 日本語 · [Français](GYM-STATS.fr.md)

パネルは初期状態では非表示です。オフライン版の URL 末尾に `#mono3d-stats` を付けて再読み込みします。外して再読み込みすると閉じます。再生中はフレーム送信時に 500 ms 以上の間隔で更新し、一時停止と再開はすぐに反映します。目標 Hz、送信回数、直近の描画時間から実際の画面表示時刻は分かりません。

通常の再生を測るには `#mono3d-stats` を使います。`#mono3d-performance` は描画面の保持と速度調整も有効にし、`dynamic` を表示します。両者の差ではパネル単独の負荷を測れません。`hit` はヒット情報のある要求が分母です。キャッシュの `queries` は実際の検索だけを数えます。検索がないときの検索ヒット率は欠測です。

## 表示の読み方

`/s` は前回の更新からの毎秒の送信成功数です。`p95` は直近の送信成功分（最大 60 回）の描画時間の 95 パーセンタイルです。`fixed`、`adaptive`、`low power` はスケジューリング方式を表します。`hit` はラスタのヒット率、`cache` は素材選択後のモーション用ストアのキャッシュ量とピーク値（バイト）です。`—` は未取得または対象外です。`errors` は再生エラー数で、末尾には直近の失敗箇所が表示されます。`load` はキャラクターまたは動作の読み込み失敗を示します。

リポジトリのルートで Node 22 または 24 とローカルの Chrome か Chromium を使います。必要に応じて実行ファイルを `CHROME_BIN` に指定します。信頼できるローカルファイルだけを開いてください。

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

`check-gym-panel.mjs` は一時ページで仮想時計を使い、ボクシングへの切り替えと幅 360 px での表示を確認します。描画エラーを意図的に 1 回発生させ、失敗分を送信回数に含めず次の描画に成功することも確認します。別に行う性能計測ではエラーがゼロであることが条件です。

分割版の出力先には新しいディレクトリを使います。`check-gym-offline.mjs` は新規ビルドとバイト単位で照合し、対象ファイルを変更しません。日本語の単一ファイルを確認するときは `--lang ja` を追加します。一致しない場合は元のファイルを残し、同じリビジョンから一式を新しいディレクトリに作り直します。

どちらもオフラインで、非表示→表示と表示→非表示を交互に測ります。各回の最初の 24 回の送信は準備に使います。初回の `firstUploadMs` と定常時の `mainThreadMsPerSubmit` は分けて読みます。`live` は実時間で動きます。`replay` は仮想時計で同じ動作を再生し、スケジュール、画素のハッシュ、模擬 3DoF 入力を検証します。`--verify` は一時停止の表示と重複書き込みも検査します。ペア差の 95% 区間の上限と順序別の中央値がすべて 1% 未満の場合だけ、その項目が基準を満たします。[測定例と誤差](../reports/gym-stats.md)も参照してください。

画面が空白の場合や統計が出ない場合は、ファイル、URL 末尾、スモークテストのエラーを確認します。再生検査に失敗したら最初に異なる回数、画素、状態を調べます。区間が 1% をまたぐ場合はバックグラウンド負荷を抑え、ペア数を偶数のまま増やします。元に戻すには検証済みの[テンプレート](../examples/characters/misa-gym/viewer.html.in)を復元し、統合用コピーで `npm run demo`、`npm run check:offline`、スモークテストの順に再実行します。

[今回の計測と再現手順](../reports/gym-stats-1121170.md)

## レイアウト計測とノイズ対照群

上の公開ページを使い、順番に実行します。最初のコマンドは実時間の Chrome でレイアウトと描画を追跡します。同じスレッドの入れ子の描画区間は重複を除いて計算します。ページ側とまとめて処理された更新はパネル単独の記録に含まれないことがあります。追跡結果は 1% の判定から除きます。

```sh
node tools/gym-stats-trace.mjs "$out/gym.html" > "$out/renderer.json"
node tools/gym-stats-control.mjs "$out/gym.html" "$out/pilot"
```

試行は各群 8 組で、片側の提出回数は再生時計で 240 回、実時間で 90 回です。`active` は無効と有効を交互に測り、`noise` は両方とも無効で `on` は順番のラベルです。計測処理は共通です。生データと失敗は `observations.jsonl` に残ります。`summary.json` の `mainThreadMsPerSubmit` で対ごとの中央値、両側区間、両順序、P05/P95 を確認します。ノイズは差し引きません。ノイズ区間が基準をまたぐ場合や高負荷時は判定を保留します。低負荷時に `node tools/gym-stats-control.mjs "$out/gym.html" "$out/confirm" --confirm` で各群 40 組、再生 450 回、実時間 90 回を実行できます。1 分と 5 分の負荷がともに論理 CPU 数以下の時間帯を推奨します。

開発版では `node tools/gym-stats-control.mjs index.html "$out/dev-pilot"` を実行します。比較、対照、追跡の各レポートで `sha256` は入口の値、`files` は入力一覧です。`inputSha256` は再生成した開発版 7 件または旧分割版 4 件の一覧を対象とし、単一ページでは従来の値を使います。各測定の前後にファイルの同一性を確認し、全体の開始時と終了時に内容を照合します。欠落や差し替えで停止します。別の入力の結果を混ぜないでください。
