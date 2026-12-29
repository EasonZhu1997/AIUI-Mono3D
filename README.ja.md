<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/mono3d-dark.svg">
  <img src="assets/brand/mono3d.svg" alt="Mono3D" width="224">
</picture>

# AIUI Mono3D · 緑色単色ディスプレイ向け 3D エンジン

[简体中文](README.md) · [English](README.en.md) · **日本語** · [Français](README.fr.md)

**v0.21.0** · MIT · 480 × 352 · JavaScript / Canvas / MoonBit / WebAssembly

[ソース ZIP](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-source.zip) を展開し、ルートの `index.html` を開きます。[GitHub リリース](DOWNLOADS.md)の[デモ一式](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-showcase.zip)は `index.html` から、運動館だけなら `web/Misa-Gym.html` から開けます。Misa Live Mesh の CLI は npm で `aiui-mono3d@0.14.0` として別に配布しています。

## [Misa スポーツジム](index.html)

太極拳、ボクシング、ジョギング、縄跳びの 4 種目から選び、衣装と視点を切り替えられます。Web では頭の動きを再現し、眼鏡では姿勢センサーを選べます。

ローカルの[負荷制御デモ](index.html#mono3d-performance)では、ジムの同期描画とコールバックにかかる時間に応じて描画頻度を段階的に調整します。動作の速さ、姿勢のサンプリング規則、解像度は変わりません。通常の入口では従来のタイミングを維持します。`npm run test:performance` で復帰を検証し、`npm run bench:performance` で仮想時計による負荷を再現できます。実機の消費電力とレンズ上の表示は未測定です。

`createPlayback` に `performance:true` を渡すと有効になります。Eye の画質設定で `adaptiveCache:true` を使うと、ヒット率が低いときの書き込みを抑えられます。`createResourceBudget` は所有するリソースを集計し、予算に応じて解放します。[導入と切り戻し](docs/PERFORMANCE.md)も参照してください。

開発ページはスクリプトとソースマップを同じフォルダーに置いてください。配布用の単一ファイルは `npm run preview:gym -- ../Misa-Gym.html` で生成します。[タイムライン](tools/rg-trace/TIMELINE.md)で秒ごとの処理時間を確認できます。`npm run check:release` はビルドと API を検証します。性能の傾向は別に報告します。

[インタラクティブなシーン](docs/INTERACTION.md)では 3DoF の向き、キー入力、注視を共通の手順で扱います。動作マーカーでクリップを切り替え、オフラインの例でシーンを JSON として保存し、読み込めます。ジムの固定視点と手動操作は引き続き使えます。

Gym と Dynamic は標準で共通の入力処理を使います。以前のキー設定に戻すには `MONO3D_STAGE_INPUT=0` で再ビルドします。 ホストで認識済みのジェスチャーを受け取る Ink コールバックは `MONO3D_STAGE_INPUT=1` で明示的に追加します。

[メッシュステージ](examples/stage-mesh/README.md)で複数のキャラクターを Wasm で一括描画できます。単体のバリアントは事前準備も可能です。[照明の例](examples/shading-lab/README.md)ではメッシュ、線分、チューブが深度バッファを共有します。2× サンプルの再利用は明示的に有効にします。既存のステージと標準の照明は変わりません。

**[オフライン版](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-Gym.html)** · [AIX 全 32 本](DOWNLOADS.md) · [SHA256SUMS](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/SHA256SUMS)

ソース一式には[オフライン用の 3 つのテンプレートと Canvas の検査手順](docs/INTEGRATION.ja.md)、英語と日本語のスキルガイド、画質設定、単体のデバッグパネルが含まれます。

経過時間で姿勢を選び、描画の送信と姿勢の変化を別々に記録します。ジムはオフラインで動作し、必要に応じて分割した動作データを読み込んで検証できます。従来のデモから同一フレームの比較と交差の検査を開けます。 比較基準は R2 で、B は実験用です。実機でのフレームレートと頭部追跡は未検証です。

[API · AIUI · Web](examples/characters/misa-gym/README.md) · [再生](examples/characters/misa-eye-v3/PLAYBACK.md) · [素材](examples/assets/README.md) · [検査](tools/inspect/README.md) · [MIT](LICENSE) · [Assets](examples/characters/misa-taichi/ASSETS.md)

```sh
npm run preview:gym -- ../Misa-Gym.html
npm run demo:gym -- ../Misa-Gym-ja ja
```

## Misa 松風 · 二十四式太極拳

**[HTML をダウンロード](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-TaiChi.html)** · [デモ一式](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-showcase.zip) · [16 秒の映像 · v0.15.2](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.2/Misa-TaiChi.mp4) · [4 言語のダウンロードと 32 本の AIX](DOWNLOADS.md)

ダウンロードした `Misa-TaiChi.html` はオフラインで開けます。

太極拳の完全版 Ink アプリでは、手動で一時停止した後にホストがページを閉じると、同じバージョン・言語・動作データで次回開いたときに一度だけ停止位置を復元できます。視点は正面に戻ります。戻る操作で記録を消去します。アプリ専用ストレージが必要です。

[ローカル版](index.html) · [サンプルのソース](examples/characters/misa-taichi/README.md) · [アニメーション付き GLB](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.2/Misa-TaiChi.glb) · [ロゴ素材](assets/brand/)

ジムの「従来のデモ」から松風の二十四式を選んでください。 起勢から収勢までの 5 分 15 秒を繰り返し再生します。ドラッグで視点を変え、型の名前から各動作に移動できます。スペースキーで一時停止、左右キーでコマ送り。右上で言語を変更したり、Misa 360 と eye-v3 を開いたりできます。

[![Misa 松風 · 二十四式太極拳](examples/characters/misa-taichi/preview-ja.png)](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-TaiChi.html)

```sh
npm run preview:taichi -- ../Misa-TaiChi.html ja
npm run demo:taichi -- ../Misa-TaiChi-ja ja
```

コードは MIT ライセンスです。キャラクター、動作、ロゴの利用範囲は次の資料で確認できます。 [ASSETS.md](examples/characters/misa-taichi/ASSETS.md)

松風の実機性能は未測定です。以下の過去の測定値は別の作例のものです。

Mono3D は、Rokid の AIUI 搭載グラスで 3D シーンを描画するためのエンジンです。ランニングコーチや軌道、リングは Canvas の線で軽快に描けます。物体の前後関係をピクセルごとに判定する場合は、ソフトウェアラスタライザを使います。4 本のリングを使ったデモでは、同じ動きと視点で両方の描画方式を比較できます。

[クイックスタート](#クイックスタート) · [キャラクターモデル](#キャラクターモデル) · [描画負荷の目安](#描画負荷の目安) · [実装例](#canvas-でリングを描く) · [開発に参加する](CONTRIBUTING.ja.md) · [変更履歴](CHANGELOG.ja.md)

馬の尾が地面まで伸びる不具合を修正しました。Misa の両モデル、8 種類の動き、標準画質はそのままです。[描画設定と戻し方](examples/characters/RENDERING.md)で、同一フレームの再利用、ダブルバッファ、eye-v3 の R2 キャッシュを試せます。実験 B は初期状態で無効です。今回はローカルとシミュレーターで確認しました。以下のグラス実測値は過去の検証結果です。

## [Misa 360 · 1,000 三角形](examples/characters/misa-360/README.md)

[Misa 360 · HTML](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-360.html) · [eye-v3 · HTML](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-eye-v3.html) · [AIX · v0.21.0](DOWNLOADS.md)

[旧版 v0.15.1](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/v0.15.1)からダウンロードするとオフラインで全方向から確認できます。GLB とグラス用デモは 27 個のジョイントと 8 種類の動作を共有します。以下はリポジトリのルートで実行します。

```sh
npm run preview:misa-360 -- ../Misa-360.html
npm run demo:misa-360 -- ../misa-360-ja ja
```

[![Misa 360](examples/characters/misa-360/Misa.png)](examples/characters/misa-360/README.md)

[Misa eye-v3](examples/characters/misa-eye-v3/README.md) · 追加サンプル。869 頂点、右手の人差し指に指輪、両手首に時計なし

## npm でインストールして Misa を試す

Node.js 22 または 24 を使い、自分のプロジェクトで [aiui-mono3d](https://www.npmjs.com/package/aiui-mono3d) をインストールします。新しいディレクトリに日本語の AIUI プロジェクトを生成します。

```sh
npm install aiui-mono3d@0.14.0
npx aiui-mono3d ./misa-live ja
```

AIX CLI で検査とパッケージ化を行い、シミュレーターで 90 秒のウォームアップを確認します。

```sh
aix check ./misa-live
aix pack ./misa-live -o ./misa-live.aix
aix preview ./misa-live.aix
```

npm 版 `0.14.0` は `zh`、`en`、`ja` に対応しています。言語を省略すると 3 言語のサブディレクトリが生成されます。フランス語版はこのリポジトリのルートで `npm run demo:live-mesh -- ../misa-fr fr` を実行してください。出力先には毎回新しいパスを指定します。

## Misa Live Mesh · 毎フレーム 3D 描画

`npm run demo:live-mesh -- ../misa-live` で 4 言語のグラス用プロジェクトを生成します。1,765 面の Misa が肩回し、上体ひねり、かかと上げを実演し、毎フレーム照明と深度を計算します。静置した RG でアプリの 90 秒間のウォームアップを計測した結果、平均 **48.73 FPS**、毎秒の表示数は最小 44 回でした。

[組み込みと再測定](examples/characters/misa-live/README.ja.md) · [RG 実測結果](reports/rg-live-mesh.ja.md) · [JSON](reports/rg-live-mesh.json)

## Misa 3DoF · 空間フレームキャッシュ

`npm run demo:spatial -- ../misa-spatial` で 4 言語の AIUI プロジェクトを生成します。端末で描画したポーズを再利用し、動作の一時停止中も頭の向きに合わせて再投影します。[使い方と制限](examples/dynamic/SPATIAL.md#日本語)

[RG 実機比較とテスト手順](reports/rg-comparison.ja.md) · [秒ごとのデータ](reports/rg-comparison.json) · [フレームを再利用しない 3D 比較](reports/rg-realtime.ja.md) · [展示用 API](lib/showcase.js)

トレーニングでは最新の視点を使い、スナップショットが使えない場合はポーズの先読みも停止します。`npm run demo:trajectory -- ../misa-replay` で軌道再生用のテストアプリを生成できます。`npm run demo:showcase -- ../mono-showcase` では直接描画とダブルバッファを比較できます。四重リングは 19.92 から 53.86 FPS、馬は 4.03 から 4.21 FPS になりました。シーンごとに実測してください。

## Misa Live · 端末内フレームキャッシュ

[日本語ガイド](reports/dynamic.ja.md) · [オフライン体験版](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live.html) · [日本語版 AIX](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live-ja.aix) · [ダウンロード一覧](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/dynamic-preview-1)

グラス側でモデルと関節データから Misa を描画し、現在の動作のフレームを再利用します。中国語版 AIX は約 0.64 MB です。RG 1 台、録画なしで「小走り」を測定したところ、キャッシュ完了後の 60 秒間は平均 59.48 FPS でした。動作を切り替えるとキャッシュを解放します。固定視点専用です。[測定条件と制限](reports/dynamic.ja.md#rg-実測)

`npm run demo:dynamic -- ../misa-cache` でブラウザー用デモと 4 言語の AIUI プロジェクトを新しいディレクトリに生成します。[事前描画版](reports/motion.ja.md)を試すには `npm run demo:motion -- ../misa-preview` を実行します。既存のデモの初期値は 40 FPS のままです。

![Misa · 4,062 三角形 · 手振り、小走り、ステップジャック](examples/characters/misa-4062/Misa.png)

## クイックスタート

リポジトリをダウンロードして展開し、ディレクトリ構成を保ったままお試しください。

| やりたいこと | 最初に開くファイル |
| --- | --- |
| オフラインで動かす | ブラウザで [4 本のリング](recording.html) または [馬のデモ](demo.html) を開きます。 |
| 走るキャラクターを追加する | Node.js 22 または 24 で[プレビューと AIUI プロジェクトを生成](#ai-skill)します。 |
| グラスで比較する | AIUI の単一ページデバッグ機能で [recording.ink](recording.ink) を開きます。[計測手順](reports/recording.ja.md) |
| 立体を描く | [立方体](examples/cube.js)から始めて、[馬のサンプル](examples/horse.js)と[初期のベンチマーク](reports/horse-benchmark.ja.md)を参照してください。 |
| 描画の頻度やポリゴン数を調整する | [フレーム制御](lib/pacing.js)と[メッシュの簡略化](lib/lod.js)を使います。 |
| ステージと画質の選択 | [ステージ](examples/stage-lab/README.md)と[画質設定](examples/stage-lab/QUALITY.md)は任意です。Gym は 1× と 2×、eye-v3 と 360 は 1× に対応します。既定は stock です。[照明と遮蔽](examples/shading-lab/README.md)も選べます。 |

Node.js 22 または 24 を使い、リポジトリのルートで実行します。描画の確認だけなら、パッケージを追加せずに `node check.mjs` をオフラインで実行できます。全テストを初めて実行するときとロックファイルの更新後は、`npm run setup:tests` で Ink 単一ページと Misa Live のテスト用パッケージをキャッシュまたはレジストリからインストールしてください。

```sh
npm run setup:tests
npm test
npm run bench
```

`npm run test:rg-trace` で [RG の単独ページの記録を再集計し、再生とキャッシュを検証](tools/rg-trace/README.ja.md)できます。実機やモーション素材がなくても、自分の計測データをオフラインで解析できます。

`createEyePlayback(ctx, wasm, {adaptive:true, reuse:true})` で負荷に応じた調速、直前 2 区間の色と深度の再利用、余裕のあるときの先読みを有効にできます。初回描画に保存の負荷が加わります。`npm run bench:reuse` で比較できます。[使い方と元に戻す方法](tools/rg-trace/README.ja.md)

`lib/` や比較デモのサンプルを変更したら、`npm run demo` で再生成してから `npm test` を実行してください。生成した `recording.html` と `recording.ink` は両方コミットします。馬のデモ `demo.html` にも同じカーネルを埋め込みます。

## 固定視点の再生とリアルタイム 3D

照明と視点を固定して短い動作を繰り返す場合は、[bakeSequence と SequencePlayer](lib/sequence.js) を使えます。1 クリップにつき最大 256 色の RGBA を保存し、変化した画素を更新します。`npm run bench:sequence` で馬の 3 つの視点について全フレームをリアルタイム描画と照合できます。[RG の実測結果（中国語）](reports/sequence.md)

[GLB 変換とハイブリッド再生のガイド](reports/hybrid.ja.md)では、キーフレーム間隔の自動調整、先読み、視点移動時のリアルタイム 3D への切り替えを説明しています。変換ツールの依存パッケージは `npm ci --ignore-scripts --prefix tools/glb` で別途インストールし、`npm run test:glb` で検証します。

## キャラクターの選び方

小さく表示するキャラクターは、手足の端を丸くし、手前と奥の明るさを変えると動きが読み取りやすくなります。画像は同じ RG グラスの通常画面録画から切り出したものです。数値は**録画中に AIUI レイヤーで実際に表示された平均フレームレート**です。

| Misa · コーチ | サル · マスコット | 宇宙の仲間 · ガイド | Tianyi · 表情 |
| :---: | :---: | :---: | :---: |
| [![膝を上げる Misa](reports/rg-styles/misa.png)](reports/rg-styles/misa.png) | [![横向きに走るサル](reports/rg-styles/monkey.png)](reports/rg-styles/monkey.png) | [![ヘルメットとアンテナ](reports/rg-styles/space.png)](reports/rg-styles/space.png) | [![前髪を横に流した Tianyi](reports/rg-styles/tianyi.png)](reports/rg-styles/tianyi.png) |
| **59.53 FPS** | **59.53 FPS** | **59.70 FPS** | **59.30 FPS** |

軽量な骨格モデルを 1 体だけ表示し、各 10 秒または 15 秒間を集計した結果です。最も少ない 1 秒間では 56 フレームでした。メッシュ、ボクセル、複数のキャラクター、カメラ映像を合成する AR 録画は別途計測が必要です。[描き方と実測値](reports/rg-style-guide.ja.md) · [1 秒ごとの記録](reports/rg-styles/results.json)

## AI Skill

このブランチの[日本語ガイド](skills/aiui-mono3d/SKILL.ja.md)を参照してください。次の [Skills CLI](https://skills.sh/docs/cli) コマンドではバージョンを固定せずにリポジトリからインストールします。

```sh
npx skills add EasonZhu1997/AIUI-Mono3D --skill aiui-mono3d
```

リリース版を使う場合は、Codex に `$skill-installer` で [v0.21.0 のスキル](https://github.com/EasonZhu1997/AIUI-Mono3D/tree/v0.21.0/skills/aiui-mono3d)をインストールするよう依頼します。この版には 4 言語のガイドと `create.mjs`、`fr.mjs`、`check-page.mjs` が含まれます。インストール後の依頼例です。

> $aiui-mono3d を使って、4 種類のキャラクターを切り替えられるオフラインプレビューを作ってください。最初にサルを表示し、既存のプロジェクトはそのままにしてください。

ジェネレーターを直接使う場合は、既存の親ディレクトリの下に、まだ存在しない出力先を指定します。

```sh
node skills/aiui-mono3d/scripts/create.mjs ./mono3d-demo --style monkey
```

- `mono3d-demo/preview.html` を開くと、キャラクターの切り替え、一時停止、視点の調整、組み込み用コードのコピーができます。
- AIX CLI で `mono3d-demo/app` をプレビューします。タップまたは Enter キーでキャラクターが切り替わります。
- 既存アプリには `mono3d-runner.js` と `LICENSE` をコピーします。`createRunner(ctx, 'monkey')` で一度だけ初期化し、背景の後、HUD の前に `runner.draw(elapsedSeconds)` を呼びます。`runner.setStyle(name)` には `misa`、`monkey`、`space`、`tianyi` を指定できます。4 種類とも同じ足踏み走の動きを使います。

生成されるグラス用サンプルとブラウザプレビューの目標値は、初期設定で **40 FPS** です。60 FPS にするには生成コマンドの末尾に `--fps 60` を追加します。1～240 の整数を指定できます。生成後は `app/pages/index/index.ink` と `preview.html` の `TARGET_FPS` でも変更できます。キャラクターだけを組み込む場合はアプリ側で描画のタイミングを制御します。実際の画面構成で再計測してください。

## キャラクターモデル

[アニメーション付き GLB、モデリング用コード、オフラインプレビュー](examples/characters/README.ja.md)を用意しています。[Misa 4,062](examples/characters/misa-4062/) は頂点カラーを使い、正面から見た 8 種類の動作を収録しています。以下の 2 モデルにはテクスチャを埋め込んであります。

| モデル | オリジナルカラー | 緑色単色 | 動作 |
| --- | --- | --- | --- |
| Misa V4 · 三角形 3,660 枚 | [Retro](examples/characters/misa-v4/Misa_Retro.glb) | [Green](examples/characters/misa-v4/Misa_Green.glb) | ジョギング、速歩き、手を振る |
| サル V3 · 三角形 500 枚 | [Honey](examples/characters/monkey-v3/Honey.glb) | [Mint](examples/characters/monkey-v3/Mint.glb) | もも上げ |

テクスチャ付きの Misa のメッシュを RG の単独テストページで計測したところ、平均表示フレームレートは録画なしで 6.85 FPS、通常録画中は 6.78 FPS でした。サルのメッシュは同条件で未計測です。前の節の軽量な Canvas キャラクターとは描画方式が異なります。

## 描画負荷の目安

動く立体を作るときは **1 フレーム合計 1,500 三角形以内**から始めてください。録画用には **750 三角形以内**の軽量版も用意することをお勧めします。750 は今後検証する目標値です。どちらも 30 FPS を保証する値ではありません。背面カリング前に、描画するインスタンスすべての三角形を合計します。四角形は 2 枚分です。

| シーン | 三角形の配分例 | 負荷が高いときの調整 |
| --- | --- | --- |
| コーチ 1 体 | 人物 1,200、背景と小物 300 | 顔、関節、輪郭を残し、服のしわは明暗で表現します。 |
| 人物 3 体 | 1 体 400、コースと小物 300 | 遠くの人物を簡略化します。正面を省くのは視点が背後に固定される場合だけです。 |
| 録画用 | 主役 600、その他 150 | 装飾を減らし、軌道やリングを Canvas の線に置き換えます。 |

まず 1× サンプリングで試します。RGBA 出力に 660 KiB、作業領域に 1× で 825 KiB、2× で 3,300 KiB を使用します。メッシュ、キャッシュ、ホストのメモリは別途必要です。画面に占める面積や重なりも負荷に影響します。最も近い視点で、端末が温まった状態と録画中の両方を測ってください。静止した展示物は必要なときだけ描画できます。

同じ RG で 4 本のリングを 1×、上限 30 Hz で通常録画しました。録画は 2 回行い、各バージョンとメッシュの組み合わせについて、10 秒間の区間を 4 本ずつ取り、中央の 8 秒間を集計しました。CPU 使用率は 1 コアを 100% とします。

| 三角形の数 | 描画 FPS（0b4e9b8 → v0.14.0） | ホスト CPU | 新版の各区間のフレーム間隔 P95 の平均 |
| ---: | ---: | ---: | ---: |
| 1,536 | 5.84 → 19.57 | 97.96% → 93.60% | 66.84 ms |
| 6,144 | 5.31 → 14.91 | 98.17% → 96.76% | 84.62 ms |

連続負荷テストはページが非表示になったため中断しました。30 FPS の継続動作とカメラを使った AR 合成録画は未検証です。500、750、1,000、1,500 三角形での比較結果を歓迎します。画面占有率、録画方式、P95 を添えてください。

**v0.14.0 への更新時**は `assets/mono3d.wasm` と `lib/mono3d.js` を一緒に更新してください。JS API に変更はありません。Wasm を直接呼び出す場合は `begin(scratch, scale, out)` の第 3 引数に `finish` と同じ出力アドレスを渡します。

## 録画比較デモ

「暂停」（一時停止）を押し、「原生线段」（線分 96 本）、「轻量网格」（三角形 1,536 枚）、「精细网格」（三角形 6,144 枚）を切り替えてみてください。ドラッグで視点を変え、ダブルクリックで正面に戻せます。「目标帧率」（目標 FPS）は自動調整（上限 40）、固定 30、固定 60 から選べます。

RG で Canvas の線分を使って通常録画した 2 区間では、いずれも 10 秒間に 298 フレームを描画しました。動画の中央 8 秒間はそれぞれ 29.80、30.05 FPS でした。線分の前後関係は中点の奥行きで近似しています。厚みのある物体の交差、布の重なり、接写には三角形の描画をお試しください。[録画の手順と制約](reports/recording.ja.md)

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

- `createTubes(capacity, focal)` は線分の作業領域を確保します。毎フレーム `begin()` を呼び、軌道ごとに `path(xyz, matrix, width, light, closed)`、最後に `draw(ctx, shine)` を実行します。座標と線幅は同じワールド単位で、行列は行優先の 3 × 4 剛体変換です。距離 0.14 m の近クリップ面をまたぐ線分は描画しません。
- `new FramePacer()` は 40 Hz で開始し、負荷に応じて 30、20、15、10 Hz に下げます。`{rates:[30]}` で 30 Hz に固定、`{rates:[60,40,30,20,15,10]}` で 60 Hz から自動調整できます。`ready(nowMs)` が真になるたびに `submit(costMs, poseId, warm)` を 1 回呼びます。静止中は姿勢 ID を省き、準備中は `warm=false` を渡します。`idleMs(nowMs, limitMs, reserveMs)` で得られる空き時間に次の動作を少しずつ準備します。ページに戻ったときは `reset()` を呼びます。録画の開始と停止はホスト側で制御します。
- `reducePatch(xyz, indices, targetFaces, {locked:[0,3]})` は、単一の剛体とマテリアルで構成される小さなメッシュをオフラインで簡略化します。`sources` を使って頂点属性をコピーしてください。`indices` は新しい三角形のインデックス、`root` は元の頂点の統合先です。ボーン、マテリアル、UV の継ぎ目を先に分け、重要な頂点は固定します。目標面数は目安です。輪郭と自己交差も確認してください。
- ffprobe に PATH が通っていれば、`node tools/video.mjs local.mp4 4 12` で動画の 4 秒以上 12 秒未満の区間を集計できます。最初の有効な映像タイムスタンプを 0 秒とします。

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

3DoF を使うときは [orientation.js](lib/orientation.js) から `Headset` を読み込みます。`start()` を呼んでから視線が安定するまで `lock()` を繰り返します。`view()` の行列を `paint(seconds, matrix)` に渡します。センサーの値がない場合や古い場合は null が返り、固定視点で描画できます。`recenter()` の後はもう一度ロックし、終了時は `stop()` を呼びます。視点の位置は固定です。

## ラスタライザを直接使う

同じバージョンの [Wasm カーネル](assets/mono3d.wasm)、[JS ラッパー](lib/mono3d.js)、[行列関数](lib/matrix.js)を組み合わせます。`await asset.arrayBuffer()` でバイト列を取得し、`loadMono3D(bytes, memory, scratch, out)` に渡します。シーンとカーネルは `env.memory` を介して固定サイズの線形メモリを共有します。描画中はメモリを拡張しないでください。[メモリ配置とテスト](check.mjs)

1. 1 頂点に Float32 を 4 個使い、メートル単位の XYZ と 0～255 の輝度を順に格納します。カメラは Z 軸の負方向を向き、上方向は Y 軸の正方向です。インデックスは Uint16 です。メッシュの範囲とオフセットをあらかじめ検証してください。
2. 1 フレームにつき 1 回、`begin(1)` または `begin(2)` でバッファをクリアします。
3. 物体ごとに `draw(mesh, matrix, focal)` を呼びます。`vertices` と `indices` はバイトオフセット、`count` は頂点数、`length` はインデックス数です。`solid` には先頭から背面カリングの対象にするインデックス数を指定します。閉じていない面の場合は 0 を推奨します。行列は行優先の 3 × 4、焦点距離は出力ピクセル単位です。投影時に作業用の頂点データが上書きされるため、描画前に毎回元のデータをコピーします。
4. `finish()` は点灯ピクセル数を返します。共有 RGBA ビュー `pixels` を ImageData にコピーし、キャンバスに反映します。黒い部分は透明です。1 フレーム内の複数の物体で深度バッファを共有できます。
5. 視点の位置が固定されている場合は、`offAxis` と `reproject` で広めの視野をキャッシュできます。視点の位置、メッシュ、照明、姿勢が変わったら再描画します。馬術アプリでは頭の動きが止まった時点で精細な表示に切り替えます。

各バッファの範囲が重ならないようにします。作業領域、出力、頂点の開始位置は 4 バイト境界、インデックスは 2 バイト境界に揃えます。`length` と `solid` は 3 の倍数で、`0 ≤ solid ≤ length` を満たす必要があります。投影だけを行う場合は `length: 0` を指定します。描画時には範囲と投影パラメーターを検査します。毎フレームの走査を避けるため、各インデックスが `count` 未満、座標が有限、輝度が 0～255 であることを読み込み時に確認してください。

距離 0.14 m より手前に頂点がある三角形は、全体を描画対象から外します。カーネルは投影、輝度、遮蔽を処理します。テクスチャと照明は呼び出し側で扱います。半透明面の並べ替え、物理演算、立体視、位置追跡は対象外です。

## カーネルのビルド

[MoonBit のソース](moon/)は [Wasm 線形メモリバックエンド](https://docs.moonbitlang.com/en/latest/toolchain/moon/package.html)でコンパイルします。初期のビルド環境は moon 0.1.20261207 と moonc v1.0.0-rc2 です。リポジトリのルートで PowerShell から実行します。

```powershell
moon -C moon build --target wasm --release
node tools/kernel.mjs
npm run demo
npm run setup:tests
npm test
```

シーンとメモリを共有する場合は、処理済みの `assets/mono3d.wasm` を使います。中間ファイルを直接初期化するとオフセット 10000～10023 にアロケーターの情報が書き込まれ、馬の尾が変形することがあります。[パッケージ作成スクリプト](tools/kernel.mjs) は確認済みの初期化データだけを除去し、未知のデータがあれば停止します。コンパイラの変更時は、カーネルが呼び出し側の用意した作業領域だけを使うことを再確認してください。

## 謝辞とライセンス

ランニングアプリと Mono3D の開発にあたり、次の実装を参考にしました。各プロジェクトにはそれぞれのライセンスが適用されます。

| プロジェクトと開発者 | 参考にした点 |
| --- | --- |
| [Steven](https://github.com/1977744311) 氏の [AIUI Canvas Boost](https://github.com/1977744311/aiui-canvas-boost) | [描画タイミングとオフスクリーン画像の転送](https://github.com/1977744311/aiui-canvas-boost/blob/main/canvas-boost.js)、[RG での Mono3D の比較手法](https://github.com/1977744311/aiui-canvas-boost/blob/main/reports/mono3d.md) |
| [Steven](https://github.com/1977744311) 氏の [AIUI Chuzhao3D](https://github.com/1977744311/aiui-chuzhao3d) | [小さな画像を再利用し、投影変換を個別に更新する仕組み](https://github.com/1977744311/aiui-chuzhao3d/blob/main/src/paint.js)とメモリ使用量の制御 |
| Google の [Filament](https://github.com/google/filament) チーム | [描画前に視野外の物体群を除外する](https://github.com/google/filament/blob/main/filament/src/Culler.cpp) |
| [Guillaume Blanc](https://github.com/guillaumeblanc) 氏らの [ozz-animation](https://github.com/guillaumeblanc/ozz-animation) | [アニメーションのサンプルを再利用する](https://github.com/guillaumeblanc/ozz-animation/blob/master/src/animation/runtime/sampling_job.cc) |
| [Arvind Singh](https://github.com/vindar) 氏らの [TGX](https://github.com/vindar/tgx) | [陰影を計算する前に可視性を判定する](https://github.com/vindar/tgx/blob/main/src/Renderer3D.inl) |
| [Branimir Karadžić](https://github.com/bkaradzic) 氏らの [bgfx](https://github.com/bkaradzic/bgfx) と [bx](https://github.com/bkaradzic/bx) | [描画順序](https://github.com/bkaradzic/bgfx/blob/master/src/bgfx.cpp)と[基数ソート](https://github.com/bkaradzic/bx/blob/master/include/bx/inline/sort.inl) |
| [Arseny Kapoulkine](https://github.com/zeux) 氏らの [meshoptimizer](https://github.com/zeux/meshoptimizer) | [位置に基づくインデックス生成](https://github.com/zeux/meshoptimizer#shadow-indexing)と頂点統合時の法線の確認 |

展示用モジュールに Steven 氏の [Canvas Boost 0.4.0](vendor/canvas-boost/canvas-boost.js) と[元の MIT ライセンス](vendor/canvas-boost/LICENSE)を収録しています。Misa Live Mesh のダブルバッファにも使っています。キャッシュ版の Misa と軌道再生用アプリには含まれません。Chuzhao3D は比較に使用し、同梱していません。

本リポジトリ独自のコードには [MIT ライセンス](LICENSE)が適用されます。Mint の [Black Stallion Horse](https://mint.gg/free-3d-models/black-stallion-horse) のベースメッシュは [CC0](https://creativecommons.org/publicdomain/zero/1.0/) です。CC0 の対象はベースメッシュのみです。元のデモのブランドアイコンはコードのライセンス対象外です。馬術アプリのレッスン、業務フロー、アカウント設定、AIX パッケージは含まれていません。

[開発に参加する](CONTRIBUTING.ja.md) · [デモにコピー機能を追加する](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/1) · [パフォーマンスの問題を報告する](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/new?template=performance.md)
