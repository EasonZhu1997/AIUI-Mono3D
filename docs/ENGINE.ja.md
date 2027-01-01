# Mono3D 描画ガイド

[简体中文](ENGINE.md) · [English](ENGINE.en.md) · **日本語** · [Français](ENGINE.fr.md)

[トップに戻る](../README.ja.md) · [Web と Ink への組み込み](INTEGRATION.ja.md)

コマンドはソースのルートで Node.js 22 または 24 を使って実行します。ブラウザー用モジュールの相対パスもルートが基準です。Ink の例ではページの場所を別途指定します。

## 4 本のリング

[トップの画像](images/orbit.png)は、デスクトップ版 Chromium で[録画比較デモ](../recording.html)を動かして取得しました。視点の自動回転を切り、ヨー角を 0 にして、最初の描画コールバックが開始から 4.6 秒後に来るよう時計を制御しました。一時停止したまま描画方式を切り替えて、480 × 352 の画面を 2 枚、黒い背景の上に並べています。方式名、個数、目盛りは後から加えた注記です。グラスの光学系を通した映像や実機のフレームレートを示すものではありません。

[ページの実装](../examples/lab.html.in)と[両方式に共通の姿勢計算](../examples/orbit.js)を見比べてください。ブラウザーの ES モジュールに Canvas 2D コンテキスト `ctx` と `assets/mono3d.wasm` のバイト列 `bytes` を渡します。2 回目の描画で画面全体が上書きされるので、比較用にそれぞれの出力を保存してください。

```js
import {
  tubeOrbit
} from './examples/tubes.js'
import {
  createOrbit
} from './examples/orbit.js'

const draw = tubeOrbit(ctx, 24)
draw(4.6, 0)

const orbit =
  await createOrbit(bytes)
orbit.draw(4.6, false, 0)
const frame =
  ctx.createImageData(480, 352)
frame.data.set(orbit.pixels)
ctx.putImageData(frame, 0, 0)
```

`orbit.draw(4.6, true, 0)` で「轻量网格」（軽量メッシュ、三角形 1,536 枚）に切り替えられます。右の「精细网格」（高精細メッシュ、6,144 枚）と動きは同じです。リングの太さを変えるには `rings` の各要素の 2 番目の値を編集し、`npm run demo` で再生成してページを開き直します。

「目标帧率」（目標 FPS）には自動調整（上限 40）と固定 30、60 があります。AIUI の単一ページデバッガーでは [recording.ink](../recording.ink) を使います。[計測手順](../reports/recording.ja.md)では描画した回数、ホストへの送信回数、録画されたフレーム数を区別しています。

## Canvas でリングを描く

```js
import {tubeOrbit} from './examples/tubes.js'
import {FramePacer} from './lib/pacing.js'

export function start(ctx) {
  const draw = tubeOrbit(ctx, 24)
  const pace = new FramePacer()
  const clock = () => performance.now()
  const start = clock()
  let job, stopped = false
  function next() {
    if (stopped) return
    const t = clock()
    if (pace.ready(t)) {
      const seconds = (t - start) / 1000
      draw(seconds, .05 * Math.sin(1.4 * seconds))
      if (ctx.flush) ctx.flush()
      pace.submit(clock() - t)
    }
    job = requestAnimationFrame(next)
  }
  next()
  return () => { stopped = true; cancelAnimationFrame(job) }
}
```

`start` に 480 × 352 の Canvas 2D コンテキストを渡します。ページを非表示にするときや閉じるときに、戻り値の関数を呼んで描画を止めます。アプリに描画ループがある場合は、そこで単調増加する時刻を `ready` に渡します。

- `createTubes(capacity, focal)` は線分の作業領域を確保します。毎フレーム `begin()` を呼び、軌道ごとに `path(xyz, matrix, width, light, closed)`、最後に `draw(ctx, shine)` を実行します。座標と線幅は同じワールド単位で、行列は行優先の 3 × 4 剛体変換です。距離 0.14 m の近クリップ面をまたぐ線分は描画しません。Canvas では既定で奥から手前に並べた順に明るさを決めるため、線分を追加または削除すると他の線分の明るさも変わることがあります。
- 色を安定させるには、4 つのリングの例のように `createTubes(capacity, focal, {lightRange: [4, 4.9]})` を使います。`lightRange` には `[near, far]` をメートル単位で指定します。両方が有限の数値で `0 <= near < far` を満たさない場合は `RangeError` が発生します。線分の中点がカメラから遠ざかるにつれて、`light` に掛ける係数は近端の 0.92 から遠端の 0.42 まで滑らかに下がります。範囲外ではそれぞれの端の値を保ちます。深度モードではこの指定は無視されます。
- Canvas で中点の奥行きによる描画順の誤りを減らすには、長い線分をそれぞれ 8 本以上に分け、分割後の総数に合わせて `capacity` を設定します。太い棒が交差する場合は、[深度モードの例（中国語）](../examples/shading-lab/README.md)に沿って `createTubes(capacity, focal, {depth: pass, vertices: reserved})` を使い、同じ `pass.renderPose` の中でメッシュを描き、円管キューの `draw()` を呼びます。`HybridPlayer` は連番画像の再生とリアルタイム 3D を切り替える機能で、前後関係は自動補正しません。
- `new FramePacer()` は 40 Hz で開始し、負荷に応じて 30、20、15、10 Hz に下げます。`{rates:[30]}` で 30 Hz に固定、`{rates:[60,40,30,20,15,10]}` で 60 Hz から自動調整できます。`ready(nowMs)` が真になるたびに `submit(costMs, poseId, warm)` を 1 回呼びます。静止中は姿勢 ID を省き、準備中は `warm=false` を渡します。`idleMs(nowMs, limitMs, reserveMs)` で得られる空き時間に次の動作を少しずつ準備します。ページに戻ったときは `reset()` を呼びます。録画の開始と停止はホスト側で制御します。
- `reducePatch(xyz, indices, targetFaces, {locked:[0,3]})` は、単一の剛体とマテリアルで構成される小さなメッシュをオフラインで簡略化します。`sources` を使って頂点属性をコピーしてください。`indices` は新しい三角形のインデックス、`root` は元の頂点の統合先です。ボーン、マテリアル、UV の継ぎ目を先に分け、重要な頂点は固定します。目標面数は目安です。輪郭と自己交差も確認してください。
- ffprobe に PATH が通っていれば、`node tools/video.mjs local.mp4 4 12` で動画の 4 秒以上 12 秒未満の区間を集計できます。最初の有効な映像タイムスタンプを 0 秒とします。

## 三角形のラスタライズ

このソースツリーの `aiui-mono3d/mono3d.wasm` は従来の 0.16.1 カーネルを公開しています。`aiui-mono3d/mono3d-2x.wasm` の参照先は `assets/mono3d.wasm` で、1× と最適化した 2× の両方に対応します。サンプルが使うのはこちらです。切り戻し用の `assets/mono3d-016.wasm` もインターフェースと出力の仕様は共通です。[ビルドの検証（中国語）](../tools/BUILD-CHECKS.md)

## 立方体を描く

`assets/`、`lib/`、`examples/cube.js` をディレクトリ構成ごと AIUI プロジェクトにコピーします。次の例は `pages/index/index.ink` から呼び出します。

```js
import mono from '../../assets/mono3d.wasm';
import {bindCube} from '../../examples/cube.js';

async function initCube(ctx) {
  const paint = await bindCube(ctx, await mono.arrayBuffer(), 1);
  paint(0);
  return paint;
}
```

戻り値の関数を保存し、既存の描画ループで `paint((Date.now() - start) / 1000)` を呼びます。キャンバス全体を更新するため、文字はその後に描きます。ページ終了時に描画を止めて参照を解放します。2× に切り替えるときは第 3 引数を 2 にして再初期化します。どちらも出力は 480 × 352 です。

3DoF を使うときは [orientation.js](../lib/orientation.js) から `Headset` を読み込みます。`start()` を呼んでから頭の向きが安定するまで `lock()` を繰り返します。`view()` の行列を `paint(seconds, matrix)` に渡します。センサーの値がない場合や古い場合は `null` が返り、固定視点で描画できます。`recenter()` の後はもう一度ロックし、終了時は `stop()` を呼びます。視点の位置は固定です。

## ラスタライザを直接使う

同じバージョンの [Wasm カーネル](../assets/mono3d.wasm)、[JS ラッパー](../lib/mono3d.js)、[行列関数](../lib/matrix.js)を組み合わせます。`await asset.arrayBuffer()` でバイト列を取得し、`loadMono3D(bytes, memory, scratch, out)` に渡します。シーンとカーネルは `env.memory` を介して固定サイズの線形メモリを共有します。描画中はメモリを拡張しないでください。[メモリ配置とテスト](../check.mjs)

1. 1 頂点に Float32 を 4 個使い、メートル単位の XYZ と 0～255 の輝度を順に格納します。カメラは Z 軸の負方向を向き、上方向は Y 軸の正方向です。インデックスは Uint16 です。メッシュの範囲とオフセットをあらかじめ検証してください。
2. 1 フレームにつき 1 回、`begin(1)` または `begin(2)` でバッファをクリアします。
3. 物体ごとに `draw(mesh, matrix, focal)` を呼びます。`vertices` と `indices` はバイトオフセット、`count` は頂点数、`length` はインデックス数です。`solid` には先頭から背面カリングの対象にするインデックス数を指定します。閉じていない面の場合は 0 を推奨します。行列は行優先の 3 × 4、焦点距離は出力ピクセル単位です。投影時に作業用の頂点データが上書きされるため、描画前に毎回元のデータをコピーします。
4. `finish()` は点灯ピクセル数を返します。共有 RGBA ビュー `pixels` を ImageData にコピーし、キャンバスに反映します。黒い部分は透明です。1 フレーム内の複数の物体で深度バッファを共有できます。
5. 視点の位置が固定されている場合は、`offAxis` と `reproject` で広めの視野をキャッシュできます。視点の位置、メッシュ、照明、姿勢が変わったら再描画します。馬術アプリでは頭の動きが止まった時点で精細な表示に切り替えます。

各バッファの範囲が重ならないようにします。作業領域、出力、頂点の開始位置は 4 バイト境界、インデックスは 2 バイト境界に揃えます。`length` と `solid` は 3 の倍数で、`0 ≤ solid ≤ length` を満たす必要があります。投影だけを行う場合は `length: 0` を指定します。描画時には範囲と投影パラメーターを検査します。毎フレームの走査を避けるため、各インデックスが `count` 未満、座標が有限、輝度が 0～255 であることを読み込み時に確認してください。

距離 0.14 m より手前に頂点がある三角形は、全体を描画対象から外します。カーネルは投影、輝度、遮蔽を処理します。テクスチャと照明は呼び出し側で扱います。半透明面の並べ替え、物理演算、立体視、位置追跡は対象外です。

## 固定視点の再生とリアルタイム 3D

照明と視点を固定して短い動作を繰り返す場合は、[bakeSequence と SequencePlayer](../lib/sequence.js) を使えます。1 クリップにつき最大 256 色の RGBA を保存し、変化した画素を更新します。`npm run bench:sequence` で馬の 3 つの視点について全フレームをリアルタイム描画と照合できます。[RG の実測結果（中国語）](../reports/sequence.md)

[GLB 変換とハイブリッド再生のガイド](../reports/hybrid.ja.md)では、キーフレーム間隔の自動調整、先読み、視点移動時のリアルタイム 3D への切り替えを説明しています。変換ツールの依存パッケージは `npm ci --ignore-scripts --prefix tools/glb` で別途インストールし、`npm run test:glb` で検証します。

## 描画負荷の目安

動く立体を作るときは **1 フレーム合計 1,500 三角形以内**から始めてください。録画用には **750 三角形以内**の軽量版も用意することをお勧めします。750 は今後検証する目標値です。どちらも 30 FPS を保証する値ではありません。背面カリング前に、描画するインスタンスすべての三角形を合計します。四角形は 2 枚分です。

| シーン | 三角形の配分例 | 負荷が高いときの調整 |
| --- | --- | --- |
| コーチ 1 体 | 人物 1,200、背景と小物 300 | 顔、関節、輪郭を残し、服のしわは明暗で表現します。 |
| 人物 3 体 | 1 体 400、コースと小物 300 | 遠くの人物を簡略化します。正面を省くのは視点が背後に固定される場合だけです。 |
| 録画用 | 主役 600、その他 150 | 装飾を減らし、軌道やリングを Canvas の線に置き換えます。 |

まず 1× サンプリングで試します。RGBA 出力に 660 KiB、作業領域に 1× で 825 KiB、2× で 3,300 KiB を使用します。メッシュ、キャッシュ、ホストのメモリは別途必要です。画面に占める面積や重なりも負荷に影響します。最も近い視点で、端末が温まった状態と録画中の両方を測ってください。静止した展示物は必要なときだけ描画できます。

過去の計測では、同じ RG で 4 本のリングを 1×、上限 30 Hz で通常録画しました。録画は 2 回行い、各バージョンとメッシュの組み合わせについて、10 秒間の区間を 4 本ずつ取り、中央の 8 秒間を集計しました。CPU 使用率は 1 コアを 100% とします。

| 三角形の数 | 描画 FPS（0b4e9b8 → v0.14.0） | ホスト CPU | 区間ごとのフレーム間隔 P95 の平均（v0.14.0） |
| ---: | ---: | ---: | ---: |
| 1,536 | 5.84 → 19.57 | 97.96% → 93.60% | 66.84 ms |
| 6,144 | 5.31 → 14.91 | 98.17% → 96.76% | 84.62 ms |

連続負荷テストはページが非表示になったため中断しました。30 FPS の継続動作とカメラを使った AR 合成録画は未検証です。500、750、1,000、1,500 三角形での比較結果を歓迎します。画面占有率、録画方式、P95 を添えてください。

**v0.14.0 への更新時**は `assets/mono3d.wasm` と `lib/mono3d.js` を一緒に更新してください。JS API に変更はありません。Wasm を直接呼び出す場合は `begin(scratch, scale, out)` の第 3 引数に `finish` と同じ出力アドレスを渡します。

## 実装例と計測

リポジトリのルートで `npm run setup:tests` を実行してから `node bench.mjs --tubes --phases --jog --json` を実行します。従来の馬のベンチマークに加え、深度テストを使う 4 つのリング（合計 96 本または 192 本の線分、1× と 2×）を描き、準備、クリア、描画、合成の所要時間を計測します。Jog は仮想の 48 Hz クロックで側面表示、回転、その後の固定表示を再現し、同期メモリコピーでキャンバスへの転送を模擬します。この計測値からグラスの表示フレームレートは推定できません。

生成先には新しいパスを指定してください。ブラウザーでの再生、入力のシミュレーション、過去の RG の計測では条件が異なります。測定時には端末、視点、録画モード、サンプリング倍率を記録しましょう。松風の実機性能は未測定です。

- [馬のデモ](../demo.html)には専用の[シーン](../examples/horse.js)があります。[照明の比較（中国語）](../examples/shading-lab/README.md)では同じ姿勢で輪郭、線、メッシュを比べられます。オフラインでの簡略化には [reducePatch](../lib/lod.js) を使います。[初期のベンチマーク](../reports/horse-benchmark.ja.md)
- [2 人のステージ](../examples/stage-lab/README.md)と[メッシュの一括描画](../examples/stage-mesh/README.md)を試せます。ジムの[画質設定](../examples/stage-lab/QUALITY.md)には 1× と 2× があります（この 3 件の解説は中国語）。eye-v3 と 360 は 1× です。2× のサンプルキャッシュは明示的に有効にします。
- [ジム](../examples/characters/misa-gym/README.md)と Dynamic は標準で入力処理を共有します。ビルド時に `MONO3D_STAGE_INPUT=0` を指定すると従来のキー設定に戻ります。`MONO3D_STAGE_INPUT=1` で、ホストが認識したジェスチャーを受け取る Ink コールバックを組み込めます。関連資料（中国語）には[再生位置の復元](PLAYBACK-RECOVERY.md)、[動作データの分割](../examples/assets/README.md)、[交差の検査](../tools/inspect/README.md)があります。
- [描画設定と切り戻し](../examples/characters/RENDERING.md)では同一フレームの再利用、ダブルバッファ、[eye-v3](../examples/characters/misa-eye-v3/README.md) の R2 キャッシュを扱います。実験 B は標準では無効です。`createPlayback` に `performance:true` を渡すと[負荷に応じて描画間隔を調整](PERFORMANCE.md)します。Eye の `adaptiveCache:true` はミスが続くとキャッシュへの書き込みを減らします。`npm run test:performance` で復帰を検査し、`npm run bench:performance` で仮想時計を使って再生します。秒ごとの負荷は[タイムライン](../tools/rg-trace/TIMELINE.md)で確認できます（負荷制御とタイムラインの解説は中国語）。
- [Live Mesh](../examples/characters/misa-live/README.ja.md) は毎フレーム照明と可視面を計算します。[計測データ](../reports/rg-live-mesh.json)と比べてみてください。[空間キャッシュ](../examples/dynamic/SPATIAL.md#日本語)を試すには `npm run demo:spatial -- ../misa-spatial` を実行します。[RG での比較](../reports/rg-comparison.ja.md) · [秒ごとのデータ](../reports/rg-comparison.json) · [リアルタイム描画](../reports/rg-realtime.ja.md)
- `npm run demo:trajectory -- ../misa-replay` では頭の回転を再生できます。`npm run demo:showcase -- ../mono-showcase` では[直接描画とダブルバッファ](../lib/showcase.js)を比較できます。シーン別に計測してください。

`npm run test:rg-trace` で [RG の単独ページの記録を再集計し、再生とキャッシュを検証](../tools/rg-trace/README.ja.md)できます。実機やモーション素材がなくても、自分の計測データをオフラインで解析できます。

`createEyePlayback(ctx, wasm, {adaptive:true, reuse:true})` で負荷に応じた描画間隔の調整、直前 2 区間の色と深度の再利用、余裕のあるときの先読みを有効にできます。初回描画に保存の負荷が加わります。`npm run bench:reuse` で比較できます。[API と切り戻し（中国語）](../examples/characters/misa-eye-v3/PLAYBACK.md)

### オフラインページと Ink プロジェクトの生成

まず[組み込みガイド](INTEGRATION.ja.md)を開きます。[スキル](../skills/aiui-mono3d/SKILL.ja.md)には同じモーションでその場を走る軽量キャラクターが 4 種類あります。`node skills/aiui-mono3d/scripts/create.mjs ./mono3d-demo --style monkey` を実行すると `preview.html` と `app` が生成されます。生成画面は標準で中国語、`--lang fr` でフランス語です。`--fps 60` を追加すると目標値を標準の 40 から 60 に変更できます。組み込むときはホストのループから `runner.draw(elapsedSeconds)` を呼びます。[スタイル別の計測](../reports/rg-style-guide.ja.md) · [秒ごとのフレーム数](../reports/rg-styles/results.json)

```sh
npm run preview:gym -- ../Misa-Gym.html
npm run demo:gym -- ../Misa-Gym-ja ja
npm run preview:taichi -- ../Misa-TaiChi.html ja
npm run demo:taichi -- ../Misa-TaiChi-ja ja
npm run preview:misa-360 -- ../Misa-360.html
npm run demo:misa-360 -- ../misa-360-ja ja
```

[太極拳の Ink 完全版](../examples/characters/misa-taichi/README.md)では、手動で一時停止した後にホストがページを閉じると、次回に一度だけ停止位置を復元できます。バージョン、言語、動作データが同じで、アプリ専用ストレージが必要です。視点は正面に戻ります。自分で「戻る」を選ぶと進捗は消去されます。

### 過去の作例

- [Misa 360 v0.15.1](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/v0.15.1) · 松風 v0.15.2 の[録画](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.2/Misa-TaiChi.mp4)と[アニメーション付き GLB](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.2/Misa-TaiChi.glb) · [素材の利用範囲（英語・中国語）](../examples/characters/misa-taichi/ASSETS.md)
- [端末内キャッシュ](../reports/dynamic.ja.md#rg-実測)は [createDynamicPlayer](../lib/dynamic.js) と [PoseCache](../lib/pose-cache.js) で、動作を切り替えるまで固定視点のフレームを再利用します。`npm run demo:dynamic -- ../misa-cache` でブラウザー用デモと 4 言語のプロジェクトを生成できます。[当時のリリース](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/dynamic-preview-1) · [HTML](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live.html) · [日本語版 AIX](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live-ja.aix)
- [クリップの比較](../reports/motion.ja.md)では、事前準備と描画間隔を自動調整と 60 Hz 固定で比べます。`npm run demo:motion -- ../misa-preview` でプロジェクトを生成できます。[Misa 4,062 の個別の利用条件](../examples/characters/misa-4062/README.md)も確認してください。

[アニメーション付き GLB、モデリング用コード、オフラインプレビュー](../examples/characters/README.ja.md)を用意しています。[Misa 4,062](../examples/characters/misa-4062/) は頂点カラーを使い、正面から見た 8 種類の動作を収録しています。以下の 2 モデルにはテクスチャを埋め込んであります。

| モデル | オリジナルカラー | 緑色単色 | 動作 |
| --- | --- | --- | --- |
| Misa V4 · 三角形 3,660 枚 | [Retro](../examples/characters/misa-v4/Misa_Retro.glb) | [Green](../examples/characters/misa-v4/Misa_Green.glb) | ジョギング、速歩き、手を振る |
| サル V3 · 三角形 500 枚 | [Honey](../examples/characters/monkey-v3/Honey.glb) | [Mint](../examples/characters/monkey-v3/Mint.glb) | もも上げ |

保存済みのプレビュー画像で、[松風](../examples/characters/misa-taichi/preview-ja.png)、[Misa 360](../examples/characters/misa-360/Misa.png)、[Misa 4,062](../examples/characters/misa-4062/Misa.png) のシルエットを見比べられます。軽量モデルの作例もご覧ください。[Misa](../reports/rg-styles/misa.png) · [Monkey](../reports/rg-styles/monkey.png) · [Space](../reports/rg-styles/space.png) · [Tianyi](../reports/rg-styles/tianyi.png)

## カーネルのビルド

[MoonBit のソース](../moon/)は [Wasm 線形メモリバックエンド](https://docs.moonbitlang.com/en/latest/toolchain/moon/package.html)でコンパイルします。初期のビルド環境は moon 0.1.20261207 と moonc v1.0.0-rc2 です。リポジトリのルートで PowerShell から実行します。

```powershell
moon -C moon build --target wasm --release
node tools/kernel.mjs
npm run demo
npm run setup:tests
npm test
```

シーンとメモリを共有する場合は、処理済みの `assets/mono3d.wasm` を使います。中間ファイルを直接初期化するとオフセット 10000～10023 にアロケーターの情報が書き込まれ、馬の尾が変形することがあります。[パッケージ作成スクリプト](../tools/kernel.mjs) は確認済みの初期化データだけを除去し、未知のデータがあれば停止します。コンパイラの変更時は、カーネルが呼び出し側の用意した作業領域だけを使うことを再確認してください。

## 謝辞とライセンス

SmartRun と Mono3D の開発にあたり、次の実装を参考にしました。各プロジェクトにはそれぞれのライセンスが適用されます。

| プロジェクトと開発者 | 参考にした点 |
| --- | --- |
| [Steven](https://github.com/1977744311) 氏の [AIUI Canvas Boost](https://github.com/1977744311/aiui-canvas-boost) | [描画タイミングとオフスクリーン画像の転送](https://github.com/1977744311/aiui-canvas-boost/blob/main/canvas-boost.js)、[RG での Mono3D の比較手法](https://github.com/1977744311/aiui-canvas-boost/blob/main/reports/mono3d.md) |
| [Steven](https://github.com/1977744311) 氏の [AIUI Chuzhao3D](https://github.com/1977744311/aiui-chuzhao3d) | [小さな画像を再利用し、投影変換を個別に更新する仕組み](https://github.com/1977744311/aiui-chuzhao3d/blob/main/src/paint.js)とメモリ使用量の制御 |
| Google の [Filament](https://github.com/google/filament) チーム | [描画前に視野外の物体群を除外する](https://github.com/google/filament/blob/main/filament/src/Culler.cpp) |
| [Guillaume Blanc](https://github.com/guillaumeblanc) 氏らの [ozz-animation](https://github.com/guillaumeblanc/ozz-animation) | [アニメーションのサンプルを再利用する](https://github.com/guillaumeblanc/ozz-animation/blob/master/src/animation/runtime/sampling_job.cc) |
| [Arvind Singh](https://github.com/vindar) 氏らの [TGX](https://github.com/vindar/tgx) | [陰影を計算する前に可視性を判定する](https://github.com/vindar/tgx/blob/main/src/Renderer3D.inl) |
| [Branimir Karadžić](https://github.com/bkaradzic) 氏らの [bgfx](https://github.com/bkaradzic/bgfx) と [bx](https://github.com/bkaradzic/bx) | [描画順序](https://github.com/bkaradzic/bgfx/blob/master/src/bgfx.cpp)と[基数ソート](https://github.com/bkaradzic/bx/blob/master/include/bx/inline/sort.inl) |
| [Arseny Kapoulkine](https://github.com/zeux) 氏らの [meshoptimizer](https://github.com/zeux/meshoptimizer) | [位置に基づくインデックス生成](https://github.com/zeux/meshoptimizer#shadow-indexing)と頂点統合時の法線の確認 |

展示用モジュールに Steven 氏の [Canvas Boost 0.4.0](../vendor/canvas-boost/canvas-boost.js) と[元の MIT ライセンス](../vendor/canvas-boost/LICENSE)を収録しています。Misa Live Mesh のダブルバッファにも使っています。キャッシュ版の Misa と軌道再生用アプリには含まれません。Chuzhao3D は比較に使用し、同梱していません。

本リポジトリ独自のコードには [MIT ライセンス](../LICENSE)が適用されます。Mint の [Black Stallion Horse](https://mint.gg/free-3d-models/black-stallion-horse) のベースメッシュは [CC0](https://creativecommons.org/publicdomain/zero/1.0/) です。CC0 の対象はベースメッシュのみです。元のデモのブランドアイコンはコードのライセンス対象外です。馬術アプリのレッスン、業務フロー、アカウント設定、AIX パッケージは含まれていません。

[ブランド](../assets/brand/)、松風のメッシュ、振り付け、派生素材の利用範囲は [ASSETS.md（英語・中国語）](../examples/characters/misa-taichi/ASSETS.md) に記載されています。他の素材も個別の条件を確認してください。
