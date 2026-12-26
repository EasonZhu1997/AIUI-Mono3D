<!-- mono3d-report {"date":"2026-12-20","version":"Misa Live 0.3.1","revision":"未记录","device":"Rokid RG","host":"Ink 0.22.0-rc.20261217151341","clock":"SurfaceFlinger 去重呈现","conditions":"480×352，未录屏","summary":"快跑 60 秒平均 59.48 FPS","reproduced":"未复测","files":[]} -->

# Misa Live · 端末内フレームキャッシュ

[简体中文](dynamic.md) · [English](dynamic.en.md) · [日本語](dynamic.ja.md) · [Français](dynamic.fr.md) · [GitHub Release](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/dynamic-preview-1)

[オフライン体験版](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live.html) · [日本語版 AIX](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live-ja.aix) · [RG 実測データ](dynamic-rg.json)

## キャッシュの動きを見る

1. HTML を保存してブラウザーで開き、日本語を選択します。「小走り」で 150 / 150 になるまで待つと、動きは続きますが 3D 描画回数は 150 で止まります。
2. 「キャッシュを解放して毎回描画」を押すと、保存量がゼロになり、描画回数が再び増えます。これはプレーヤーのメモリ警告処理を呼び出す操作です。再開時にはプレーヤーを作り直します。
3. 左右の矢印キーで動作を切り替え、スペースで一時停止・再開します。グラスではスワイプで切り替え、タップで一時停止・再開します。ブラウザーにはその端末の描画頻度を表示します。グラスでの表示頻度は下の実測表をご覧ください。

## ダウンロードとメモリ

コードと [Misa および 8 種類の動作](../examples/characters/misa-4062/)は [MIT ライセンス](../LICENSE)です。三角形は 4,062 枚、関節は 26 個で、背面は一部省略しています。中国語版 AIX は[事前描画版](motion.ja.md)の 11,586,246 バイトから 643,557 バイトに減りました。削減率は **94.4%** です。画面や再生制御にも違いがあるため、ここではパッケージのサイズだけを比較しています。

- AIX には描画コード、モデル、関節と表情のサンプルが入っています。梱包前のモデルは 123,800 バイト、動作データは 847,800 バイトです。モデル用ファイルは `poses.bin` に 16 バイトの Wasm カスタムセクションヘッダーを付けたもので、実行用の関数や事前描画した画像は含みません。
- グラス側で投影、照明、奥行きを計算します。各行の両端にある透明なブロックを省き、8 ビットのパレット番号を保存します。各ポーズは独立して読み込めます。全 1,350 ポーズでパレット番号と RGBA が参照画像と画素単位で一致しました。
- 初期目標は 40 FPS です。経過時間でポーズを選び、キャッシュが使えるときに未保存のポーズを一つ描画します。全ポーズが揃うと負荷に応じて段階的に 60 FPS まで上げます。通常は保存に 1 周以上かかります。動作を切り替えたり、ページを非表示にしたり閉じたりするとキャッシュを破棄します。
- 動作ごとの保存量は 2.95–6.08 MB です。既定の上限 8 MiB に Wasm の固定メモリ 2.625 MiB、JS の管理情報、キャンバス、ホストの使用量は含みません。最大サイズが上限を超える動作は毎回描画します。
- フレームのメモリ確保に失敗した場合や `pressure()` が呼ばれた場合、参照を破棄し、このプレーヤーでは再び保存しません。回収の時期はホストが管理します。先行試作版では確保失敗の注入と警告処理の直接呼び出し後も再生できました。今回の RG は `wx.onMemoryWarning` を提供しておらず、Android ホストに RUNNING_LOW を送ってもページへの通知を確認できませんでした。実際にメモリを使い切る試験は行っていません。プロセス終了前に通知を受けられる保証はありません。

## RG 実測

2026 年 12 月 20 日、RG 1 台、Ink 0.22.0-rc.20261217151341、480 × 352、録画なし。SurfaceFlinger の前面レイヤーから実際の表示時刻を取得し、重複を除いてフレーム間隔の数を最初と最後の時刻の差で割りました。中国語版「小走り」は観測開始 7 秒後からの 60 秒間で 3,569 フレーム、平均 **59.48 FPS**、最低 56 フレーム／秒でした。表示間隔の P95 は 16.67 ms、最長は 66.67 ms で、25 ms を超えたのは 24 回です。

| AIX | 動作 | 初期 FPS | 終盤 FPS |
| --- | --- | ---: | ---: |
| 中国語 | 全 8 動作と小走りへの復帰 | 38.06–39.70 | 58.80–60.00 |
| 英語 | 小走り、ステップジャック | 38.35–38.96 | 58.80–59.60 |
| 日本語 | 小走り、ステップジャック | 38.06–39.40 | 59.20–59.40 |

初期は観測開始 0.25 秒後から 2.5 秒後まで、クールダウンのみ 5 秒後までです。終盤は各区間の終了 5.2 秒前から 0.2 秒前までです。短時間の個別測定のため言語による差は判断できません。先行試作版の連続切り替え試験では一部の動作が初期に約 20 FPS まで落ちたことがあり、原因は未特定です。固定視点での結果です。AR 合成録画、長時間のバッテリー消費、温度による制限は未検証です。

## 自分のキャラクターで使う

Node 22 または 24 でリポジトリのルートから実行します。出力先には新しいディレクトリを指定してください。

```sh
npm run test:dynamic
npm run demo:dynamic -- ../misa-live
aix check ../misa-live/ja
aix pack ../misa-live/ja -o ../misa-ja.aix
```

日本語版だけを生成するには `node tools/dynamic.mjs ../misa-ja ja` を実行します。コンパイル済みカーネルは同梱しています。[再ビルド手順](../examples/dynamic/)

次の例では、ホスト側で `ctx` と、104 × 260 の RGBA データを `Uint8Array` で返す同期関数 `renderRGBA(動作番号, ポーズ番号)` を用意します。生のフレーム用に 16 MiB を設定しています。[Misa の実装](../examples/dynamic/player.js)は行ごとのデータを使い、既定の上限で動きます。

```js
import { createDynamicPlayer } from './lib/dynamic.js'

const player = createDynamicPlayer({
  clips: [{ count: 150, fps: 60, maxBytes: 104 * 260 * 4 }],
  limit: 16 * 1024 * 1024,
  clock: () => performance.now(),
  request: fn => requestAnimationFrame(fn),
  cancel: id => cancelAnimationFrame(id),
  open(clip, index) {
    const image = ctx.createImageData(104, 260)
    return {
      render(i) { return renderRGBA(index, i) },
      present(bytes) {
        image.data.set(bytes)
        ctx.putImageData(image, 189, 31)
        if (ctx.flush) ctx.flush()
      }
    }
  }
})
player.show()
```

[createDynamicPlayer](../lib/dynamic.js) は一つの再生ループを管理します。動作ごとにポーズ数 `count`、1 フレームの最大バイト数 `maxBytes`、元のサンプリング頻度 `fps`（既定値 60）を指定します。`render` は作業領域を再利用できます。`present(bytes, i, fresh)` が受け取るデータは読み取り専用で、その呼び出し中だけ使ってください。任意の `change(i, prev)` で動きの大きさを返すと、動きの穏やかな箇所で昇速を始めます。`close()` で描画用のリソースを解放します。

再生操作は `select(index)`、`move(±1)`、`toggle()` です。ページの状態に合わせて `show()`、`hide()`、`dispose()` を呼び、メモリ警告は `pressure()` に接続します。`stats()` でヒット数、描画回数、保存量を確認できます。固定視点や照明の変更後は `invalidate()` を呼び、視点を固定した回転には[空間キャッシュ](../examples/dynamic/SPATIAL.md#日本語)を利用できます。視点の移動や遮蔽関係の変化には再描画が必要です。既存のループに組み込む場合は [PoseCache](../lib/pose-cache.js) の `start(count,maxBytes)`、`get(i)`、`put(i,bytes)`、`reset()` を直接利用できます。
