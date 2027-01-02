# アニメーション付きモデル · Misa と Honey

[简体中文](README.md) · [English](README.en.md) · **日本語** · [Français](README.fr.md) · [Mono3D に戻る](../../README.ja.md)

**[Misa 松風 · 二十四式太極拳](misa-taichi/README.md)** · [オフライン再生](../../index.html) · [アニメーション付き GLB](misa-taichi/Misa-TaiChi.glb)

**[Misa 360 · 1,000 三角形](misa-360/README.md)** · [GLB](misa-360/Misa.glb) · [360°](misa-360/Misa.png)

[Misa eye-v3](misa-eye-v3/README.md) · 追加サンプル。869 頂点、右手の人差し指に指輪、両手首に時計なし

`r2` はビルド済みの高速カーネルで常に全行を描画します。画素と表示タイミングは従来と同じです。元の R2 カーネルに戻すには `--stock-kernel` を付けます。通常速度で動作する RG1 の少数のサンプルでは、全行の描画時間の中央値が約 19.1 ms から 16.5 ms に短縮しました。RG2 は未検証です。端末全体の速度低下はエンジン側では解消できません。

[滑らかな回転](misa-eye-v3/TURN.md)は初期設定では無効です。全 8 動作を直接表示します。全行描画でも 1 行おきの描画でも回転時のフレームレートに追加の上限を設けないため、CPU 使用率が上がることがあります。`--turn-hz=30` を付けると従来の上限に戻せます。描画が遅い状態が続くと、1 行おきに描画して次の行に複製するため、細い線が途切れたり太く見えたりします。描画時間が安定して短くなると回転中でも全行描画に戻り、回転の停止や一時停止ではすぐに戻ります。常に全行を描くには `--no-half-rows` を追加します。`--turn-threshold-ms=26` で切り替えと復帰のしきい値を調整できます。復帰のしきい値は切り替え時の 60%（初期値 15.6 ms）です。早すぎる復帰を減らすための調整で、各フレームの描画時間は変わりません。

```sh
npm ci --ignore-scripts --prefix examples/characters/misa-live
npm run demo:misa-eye-v3 -- ../eye-smooth ja r2 --smooth-turn
```

**Gym と eye-v3 R2 の照明オプション**

上記の手順で指定版の AssemblyScript 0.27.31 を用意します。リポジトリのルートで、毎回新しい出力先を指定してください。

```sh
npm run demo:gym -- ../gym-light ja --light=enhanced
npm run preview:gym -- ../gym-light.html ja --light=enhanced
npm run demo:misa-eye-v3 -- ../eye-light ja r2 --light=enhanced
```

`enhanced` は主光と弱い補助光、1 ピクセルの輪郭線、足を上げると薄れる足元の光を有効にします。`--light=dual,left,outline=120,contact` のようにカンマで組み合わせます。`dual` は `key` と `fill` を同時に使い、`left` は光の向きを左右反転します。`outline` の強さは 1～255 で、初期値は 160 です。不要な項目はリストから外します。

`--light` を省くか `original` を指定すると、従来の表示に戻ります。R2 は引き続き高速な全行カーネルを使います。元の R2 カーネルには `--stock-kernel` で戻せます。照明は描画負荷を増やしますが、フレーム制御は変わりません。実機の所要時間は未測定です。 [実行時の切り替え](RENDERING.md#misa-light)

[Misa Live Mesh · 1,765 面のウォームアップ](misa-live/README.ja.md)

[Misa 4,062](misa-4062/) は頂点カラーを使い、正面から見た 8 種類の動作を収録しています。[端末内キャッシュ版](../../reports/dynamic.ja.md) と[事前描画版](../../reports/motion.ja.md)を試せます。モデルの背面は一部省略しています。

以下のモデルにはテクスチャとアニメーションが含まれています。対応ビューアに GLB ファイルを 1 つ読み込み、再生したいクリップを選んでください。RG で軽量なランニングキャラクターを試す場合は [AI Skill](../../README.ja.md#ai-skill) から始められます。

| キャラクター | オリジナルカラー | 緑色単色 | 1 体あたりの三角形数 | 動作 |
| --- | --- | --- | ---: | --- |
| Misa V4 | [レトロなスポーツウェア](misa-v4/Misa_Retro.glb) | [Green](misa-v4/Misa_Green.glb) | 3,660 | ジョギング、速歩き、手を振る |
| サル V3 | [黄色の Honey](monkey-v3/Honey.glb) | [Mint](monkey-v3/Mint.glb) | 500 | もも上げ |

## オフラインプレビュー

リポジトリを展開し、WebGL 2 対応ブラウザで以下のページを開きます。ディレクトリ構成と共通の `preview.js` を維持してください。閲覧だけなら追加インストールは不要です。プレビューはモデリング用のソースから直接描画します。漫画風の輪郭線、照明、回転台の演出はブラウザ表示用です。

### Misa V4

![正面の Misa、手を振る姿、緑色単色のランニング](misa-v4/Misa.png)

[Misa のページ](misa-v4/index.html)を開き、ドラッグまたは左右の矢印キーで回転、スペースキーで一時停止します。レトロ、柔らかい照明、緑色単色などの表示を切り替えられます。63 個のメッシュをノード変換で動かし、3 種類の動作を個別にループ再生できます。

| クリップ | 動作 | 1 周の長さ |
| --- | --- | ---: |
| `MisaJog` | ジョギング | 0.80 秒 |
| `MisaWalk` | 速歩き | 1.13 秒 |
| `MisaWave` | 手を振る | 2.10 秒 |

### サル V3

![Honey と Mint の正面、側面、背面、もも上げ](monkey-v3/view.png)

[Honey のページ](monkey-v3/index.html)で「背面」を選ぶと、尻尾と足の動きが確認できます。「并排对比」（並べて比較）で柔らかい照明と漫画風の輪郭線を見比べられます。胴体、脚、尻尾は連続したメッシュです。読み込み時はスキニングを保持し、1 秒で 1 周する `KneeLift` を再生してください。

## RG での実測

2026 年 12 月 19 日、RG 1 台の独立した AIUI テストページで `MisaJog` を再生しました。画面は 480 × 352 で、表示コールバックごとに上限を設けず描画しました。v0.14.0 の Wasm ラスタライザを 1× で使い、別途 UV サンプリング処理を加え、元のテクスチャ 7 枚をすべて使用しました。各条件で 45 秒間の計測を 2 回行い、前後 2 秒ずつを除いた平均値です。

| Misa 緑色単色版 | 実際の表示 FPS | ホスト CPU | 録画プロセス CPU |
| --- | ---: | ---: | ---: |
| 録画なし | 6.85 | 95.6% | — |
| システムの通常録画 | 6.78 | 95.6% | 6.3% |

表示 FPS は SurfaceFlinger の重複を除いた表示タイムスタンプから算出し、CPU は 1 コアを 100% としています。精細なメッシュは造形の参考や性能比較に向いています。glTF の解析、動作の補間、テクスチャのサンプリングはアプリ側で行います。実機テストページはこのディレクトリに含まれません。サルのメッシュは同条件で未計測です。カメラ映像を含む AR 合成録画はどちらも未検証です。

## プレビューの編集と書き出し

[Misa のモデル](misa-v4/misa.js) · [サルのモデルと動作](monkey-v3/main.js) · [胴体と尻尾のスキニング](monkey-v3/lower.js) · [漫画風の輪郭線](monkey-v3/comic.js)

ソースを編集した後、Node.js 22 または 24 を使い、**このディレクトリで**以下を実行します。

```sh
npm install --no-package-lock
npm run build
```

更新されるのは `preview.js` のみです。新しい GLB のバイト配列を取得するには、各プレビューのブラウザコンソールで次の式を実行します。

| ページ | オリジナルカラー | 緑色単色 |
| --- | --- | --- |
| Misa | `await window.exportMisa(false)` | `await window.exportMisa(true)` |
| サル | `await window.exportOne(0)` | `await window.exportOne(1)` |

[プロジェクトのライセンス](../../LICENSE) · [Three.js r164 のライセンス](THREE-LICENSE.txt)
