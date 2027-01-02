<div align="center">
  <a id="aiui-mono3d--緑色単色ディスプレイ向け-3d-エンジン"></a>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/mono3d-dark.svg">
    <img src="assets/brand/mono3d.svg" alt="AIUI Mono3D" width="196">
  </picture>

[简体中文](README.md) · [English](README.en.md) · **日本語** · [Français](README.fr.md)

**AIUI Mono3D** を使えば、Rokid グラスの緑一色の画面でも、陰影と重なりで奥行きの伝わる 3D シーンを描けます。

[![同じ姿勢の 4 本のリング。左は Canvas の線描、右は陰影と奥行き判定を加えた Wasm のメッシュ。](docs/images/orbit.png)](examples/lab.html.in)

[PC プレビュー · 4.6 秒](docs/ENGINE.ja.md#4-本のリング) · [Canvas](examples/tubes.js) / [Wasm](examples/orbit.js)

</div>

**Ink 0.22**　最新のソース一式のルートで `npm run build:ink -- ../eye eye --lang=ja` を実行すると、Ink 0.22 のネイティブ版ができます。上下で動作を切り替え、決定で一時停止と再生を切り替えます。厳密な時刻、頭の動き、角度指定には従来版を使ってください。各パッケージの描画方式は一つです。失敗時は別途作成した互換版を手動で開きます。 [移行表](docs/NATIVE-INK.ja.md)

本番では衣装を一つに絞り、使う動作だけを指定します。 `npm run dist:ink -- ../jog gym --model=original --actions=jog --lang=ja`

**三角形の数はどのくらい？** RG1 で 1 人を回転させるなら、まず約 20 万面で試してください。30 万面での 15 秒間の実測は 1 回で 59.53 FPS でした。長時間の性能は未確認です。複数人でメッシュを共有する場合は別に測ります。[RG1・RG2・Ink Web の実測と手元の GLB の確認方法](reports/rg-native.ja.md)

<a id="録画比較デモ"></a>

## クイックスタート

1. **v0.21.0** の[ソース ZIP](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-source.zip) を展開し、直下の [`recording.html`](recording.html) をブラウザーで開きます。4 本のリングがそれぞれ異なる軸で回転します。インストールもグラスも不要です。
2. リングが交差したら「暂停」（一時停止）を押し、「原生线段」（線描）から「精细网格」（高精細メッシュ）に切り替えます。交差点でどちらのリングが手前に見えるでしょうか。
3. 左右にドラッグすると視点が変わり、ダブルクリックで正面に戻ります。3 つの描画モードで[リングの動き](examples/orbit.js)は共通です。

<a id="立方体を描く"></a>

**立方体の面を選んでみましょう。** ソースのルートで Node.js 22 または 24 を使って実行します。

```sh
node check.mjs
node examples/cube-lab/build.mjs
```

`PASS` が 3 行、その後に `Built cube-lab.html` と表示されます。生成された `cube-lab.html` をオフラインで開き、「点选」（クリック選択）モードで手前の面を選ぶと、展開図の同じ面が光ります。[シーンの実装](examples/cube-lab/scene.js) · [操作方法（中国語）](examples/cube-lab/README.md)

## 描画方式の選び方

<a id="canvas-でリングを描く"></a>

**軌跡やリング、骨格には Canvas が向いています。** [`createTubes`](lib/tubes.js) は各線分の中点の奥行きで描画順を決めます。リング 4 本を 96 本の線分で描けますが、太い線が交わると前後が逆に見えることがあります。左の画像を再現するには、480 × 352 の Canvas 2D コンテキスト `ctx` を用意し、ソースのルートに置いたブラウザー用モジュールで次のコードを実行します。

```js
import {
  tubeOrbit
} from './examples/tubes.js'

const draw = tubeOrbit(ctx)
draw(4.6)
```

中点の奥行きによる描画順の誤りを減らすには、長い線分をそれぞれ 8 本以上に分けてみてください。太い棒が交差する場合は、`createTubes` の第 3 引数に `{depth: pass, vertices: reserved}` を明示し、円管とメッシュで[深度バッファを共有します（中国語）](examples/shading-lab/README.md)。

<a id="ラスタライザを直接使う"></a>

**面のある立体には MoonBit / Wasm を使います。** [`loadMono3D`](lib/mono3d.js) で読み込むソフトウェアラスタライザは、右の画像の 6,144 個の三角形を描く際にサンプルごとに奥行きを比較します。[12 個の三角形で作る立方体](examples/cube.js)から始めて、[メッシュと線で深度を共有する例（中国語）](examples/shading-lab/README.md)も試せます。サンプリングが 1× でも 2× でも、出力は 480 × 352 ピクセルです。

<a id="固定視点の再生とリアルタイム-3d"></a>

視点と照明が固定なら、[短いループを事前に描画する方法（中国語）](reports/sequence.md)もあります。視点が動いたら[リアルタイム描画に戻します](reports/hybrid.ja.md)。

## Web と AIUI Ink への組み込み

[Hyper3D / GLB インポーター](docs/HYPER3D.ja.md)で手元のモデルを緑単色で回転表示したり、収録されたアニメーションを Ink プロジェクトに書き出したりできます。どちらもオフラインで使え、API キーは不要です。

1. **画面に描く。** [組み込みガイド](docs/INTEGRATION.ja.md)に沿ってページを生成するか、既存のループに描画関数を組み込みます。モデルの後にラベルを描き、[`FramePacer`](lib/pacing.js) で描画の間隔を調整します。ページが非表示になったらコールバックを止めます。
2. **入力を受け取る。** [キー、タップ、一定時間の注視（中国語）](docs/INTERACTION.md)を使えます。デスクトップでは頭の回転を手動で再現できます。グラスの 3DoF はセンサーの利用許可が必要で、その場での回転だけを検出します。眼球の動きや位置は追跡できません。固定視点と手動操作も残してください。音声やジェスチャーの認識はホスト側で行います。
3. **実装を調べる。** [描画 API とメモリ配置](docs/ENGINE.ja.md#ラスタライザを直接使う) · [ホスト互換性（中国語）](docs/HOST-COMPATIBILITY.md) · [デバッグパネル（中国語）](examples/debug-panel/README.md) · [ビルドと切り戻し](docs/RELEASE.ja.md)

<a id="描画負荷の目安"></a>

描画、送信、実際の表示を分けて計測します。[シーンごとの目安と過去の実測値](docs/ENGINE.ja.md#描画負荷の目安)を参考に、手元の端末で確認してください。[録画比較デモ](reports/recording.ja.md)が表示するのはブラウザー内の描画時間です。

## [Misa スポーツジム](index.html)

展開したソースの `index.html` を開き、種目を選びます。ドラッグで視点を回し、スペースキーで一時停止します。何も表示されなければ、同じフォルダーに `gym-*.js` が 5 ファイルと `gym-engine.js.map` があるか確認してください。単独で開くなら [Misa Gym](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-Gym.html) をダウンロードするか、[デモ集の ZIP](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-showcase.zip) にある `web/Misa-Gym.html` を使います。

<a id="misa-松風--二十四式太極拳"></a>

「従来のデモ」から松風の[二十四式太極拳](examples/characters/misa-taichi/README.md)を開くと、好きな型に移動できます。[単体の HTML](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-TaiChi.html) でも再生できます。

[ジムの API](examples/characters/misa-gym/README.md) · [4 言語の AIX](DOWNLOADS.md) · [SHA256SUMS](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/SHA256SUMS)

## [Misa 360 · 1,000 三角形](examples/characters/misa-360/README.md)

<a id="キャラクターモデル"></a>
<a id="キャラクターの選び方"></a>

[Misa 360](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-360.html) または [eye-v3](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-eye-v3.html) をダウンロードし、オフラインで開きます。ドラッグして後ろ姿を確かめ、[軽量な骨格表現](reports/rg-style-guide.ja.md)と[全身のメッシュ](examples/characters/README.ja.md)を比べて、キャラクターにどれだけの描画負荷を割けるか考えてみましょう。

<a id="misa-3dof--空間フレームキャッシュ"></a>
<a id="misa-live--端末内フレームキャッシュ"></a>

視点や動きに応じて、[固定視点のキャッシュ](reports/dynamic.ja.md)、[3DoF による再投影](examples/dynamic/SPATIAL.md#日本語)、[事前描画したクリップ](reports/motion.ja.md)を使い分けます。[実装例と計測](docs/ENGINE.ja.md#実装例と計測)で各方式の制約を確認できます。

<details>
<summary>再生、描画間隔、キャッシュの上限</summary>

`createEyePlayback` で[事前準備と再利用（中国語）](examples/characters/misa-eye-v3/PLAYBACK.md)を設定します。ローカルの `index.html` の URL 末尾に [`#mono3d-performance`](index.html#mono3d-performance) を付けると、負荷に応じて描画間隔が変わります。通常のページの動作は変わりません。メモリが不足したら `createResourceBudget` でリソースを解放します。[設定と切り戻し（中国語）](docs/PERFORMANCE.md)

</details>

<a id="npm-でインストールして-misa-を試す"></a>
<a id="misa-live-mesh--毎フレーム-3d-描画"></a>

<details>
<summary>npm で Misa Live Mesh のウォームアップ用プロジェクトを作る</summary>

[npm 版の CLI](https://www.npmjs.com/package/aiui-mono3d)はエンジンとは別に `0.14.0` として配布しています。自分のプロジェクトで新しい出力先を指定してください。リングと立方体のデモには不要です。

```sh
npm install aiui-mono3d@0.14.0
npx aiui-mono3d ./misa-live ja
```

`zh`、`en`、`ja` のいずれかを選びます。省略すると 3 言語分が生成されます。フランス語版はソース一式のルートで `npm run demo:live-mesh -- ../misa-fr fr` を実行します。[AIX の検査とシミュレーターでの確認](examples/characters/misa-live/README.ja.md) · [RG の実測結果](reports/rg-live-mesh.ja.md)

</details>

<a id="ai-skill"></a>

<details>
<summary>AI スキルでサンプルを生成する</summary>

[スキルガイド](skills/aiui-mono3d/SKILL.ja.md)でキャラクターの種類と組み込み方を確認できます。バージョンを固定するには、Codex に `$skill-installer` で [v0.21.0 のスキル](https://github.com/EasonZhu1997/AIUI-Mono3D/tree/v0.21.0/skills/aiui-mono3d)をインストールするよう依頼します。次の [Skills CLI](https://skills.sh/docs/cli) コマンドはバージョンを固定しません。

`npx skills add EasonZhu1997/AIUI-Mono3D --skill aiui-mono3d`

</details>

<a id="カーネルのビルド"></a>

## 開発に参加する

初めて全テストを実行するときとロックファイルが変わったときは、ソースのルートで次の 2 行を実行します。描画の確認だけなら `node check.mjs` で十分です。

```sh
npm run setup:tests
npm test
```

エンジンを変更したら、[カーネルのビルド手順](docs/ENGINE.ja.md#カーネルのビルド)に従ってオフラインページも更新します。問題を報告するときは再現手順、ホスト環境、録画の有無を添えてください。

[貢献ガイド](CONTRIBUTING.ja.md) · [変更履歴](CHANGELOG.ja.md) · [録画比較デモの課題](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/1) · [性能の報告](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/new?template=performance.md) · [不具合の報告](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/new/choose)

## 謝辞とライセンス

本プロジェクトで作成したエンジンとサンプルのコードには [MIT ライセンス](LICENSE)が適用されます。素材の利用条件は個別に確認してください。松風のメッシュ、振り付け、派生素材、ブランドは本プロジェクトのデモ用です。再配布や他の用途での利用は、事前に[利用条件（英語・中国語）](examples/characters/misa-taichi/ASSETS.md)を読み、権利者に確認してください。他のキャラクター、衣装、動作についても各素材の記載に従ってください。

[CC0](https://creativecommons.org/publicdomain/zero/1.0/) の対象は Mint の [Black Stallion Horse](https://mint.gg/free-3d-models/black-stallion-horse) のベースメッシュだけです。[謝辞と参考実装](docs/ENGINE.ja.md#謝辞とライセンス) · [Canvas Boost のライセンス](vendor/canvas-boost/LICENSE)
