# Misa Live Mesh · リアルタイム 3D ウォームアップ

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [Français](README.fr.md)

## npm でインストールして Misa を試す

Node.js 22 または 24 を使い、自分のプロジェクトで [aiui-mono3d](https://www.npmjs.com/package/aiui-mono3d) をインストールします。新しいディレクトリに日本語の AIUI プロジェクトを生成します。

```sh
npm install aiui-mono3d
npx aiui-mono3d ./misa-live ja
```

npm 版 `0.14.0` は `zh`、`en`、`ja` に対応しています。言語を省略すると 3 言語のサブディレクトリが生成されます。フランス語版はこのリポジトリのルートで `npm run demo:live-mesh -- ../misa-fr fr` を実行してください。出力先には毎回新しいパスを指定します。

ルートで `npm run demo:live-mesh -- ../misa-live` を実行すると、新しいディレクトリに `zh`、`en`、`ja`、`fr` の独立した AIUI プロジェクトが生成されます。日本語版だけなら `npm run demo:live-mesh -- ../misa-ja ja` を実行します。Node.js 22 または 24 で動作し、デモ生成には開発用の依存関係は不要です。

肩回し、上体ひねり、かかと上げを各 30 秒、文字で案内します。終了後にタップするともう一度再生できます。姿勢センサーの値を取得できない場合は固定視点を使います。正面の表示範囲を外れると Misa を中央に戻します。正面からの運動に合わせたメッシュなので、背面の観察には適していません。

## 組み込み

`aiui-mono3d/misa-live.wasm` またはこのディレクトリの `misa.wasm` を使います。下の関数には表示中の 480 × 352 の Canvas コンテキスト、WASM のバイト列、任意の視点関数を渡します。視点は目を中心とする行優先の 3 × 4 回転行列です。`paint` には動作番号 (0～2)、動作内の経過秒数、視点を渡します。

```js
import { Misa } from 'aiui-mono3d/misa-live'
import { createShowcase } from 'aiui-mono3d/showcase'

export async function warmup(screen, bytes, view) {
  const {instance} = await WebAssembly.instantiate(bytes, {})
  const actor = new Misa(instance.exports, screen)
  const loop = createShowcase(screen, (ctx, seconds) => {
    if (seconds >= 90) return loop.dispose()
    actor.paint(ctx, Math.floor(seconds / 30), seconds % 30, view?.())
  })
  loop.show()
  return loop
}
```

非表示時は `loop.hide()`、再表示時は `loop.show()`、メモリ警告時は `loop.pressure()`、終了時は `loop.dispose()` を呼びます。姿勢センサーの停止処理は [Ink の例](index.ink.in)を参照してください。

## メッシュの比較

このディレクトリで次のコマンドを実行します。`check` は 3 つのバイナリが実測時のファイルと一致することを確認します。最後のコマンドで比較用プロジェクトを新しいディレクトリに生成します。

```sh
npm ci --ignore-scripts
npm run check
node build.mjs --compare ../mesh-ab
```

AIUI ツールで実機に転送します。計測順と 7 秒間の集計方法は [RG 実測結果](../../../reports/rg-live-mesh.ja.md)を参照してください。`adb logcat -s Ink:I` で MISA_MESH の START、BLOCK、COST を確認します。COST の順序は区間番号、計測描画回数、変形と投影の合計 ms、ラスタライズの合計 ms、転送の合計 ms、連続重複サンプル数、区間全体の描画回数、送信回数です。`adb shell "dumpsys SurfaceFlinger --latency '#0'"` を繰り返し実行し、表示時刻をログに合わせます。同名レイヤーが 1 つだけであることを確認し、FAIL が出た回は除外します。

## モデルとライセンス

[生成処理](model.mjs)は [Misa 4,062](../misa-4062/) から眼鏡、手、胸のマークの細部を残して軽量化します。本体は 1,765 面、手すりは 48 面です。常に同じ動きをする頂点は関節の基準座標系を共有し、表情、関節、投影、照明、深度判定を毎フレーム計算します。WASM メモリは 26 ページ固定です。ダブルバッファは隣接フレームの受け渡しだけに使います。モデル変更後は `npm run build` で再生成します。計測用の関節データは通常のデモには含まれません。

コードと Misa は [MIT ライセンス](../../../LICENSE)です。Canvas Boost と一緒に配布する場合は[原文のライセンス](../../../vendor/canvas-boost/LICENSE)を残してください。
