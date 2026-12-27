<!-- mono3d-report {"date":"未记录","version":"motion-preview-1","revision":"未记录","device":"未记录","host":"未记录","clock":"60 Hz 源帧","conditions":"固定镜头，录屏未记录","summary":"1,350 个预渲染姿势，转头需实时路径","reproduced":"未复测","files":[]} -->

# Misa モーション切り替え体験版

このページは事前描画版の説明です。[Misa Live](dynamic.ja.md) ではグラス側でポーズを描画して保存します。

[简体中文](motion.md) · [English](motion.en.md) · [日本語](motion.ja.md) · [Français](motion.fr.md) · [GitHub Release](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/motion-preview-1)

![Misa · 4,062](../examples/characters/misa-4062/Misa.png)

## 使ってみる

1. [Mono3D-Misa.html](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/motion-preview-1/Mono3D-Misa.html) を保存し、ブラウザーで開きます。オフラインでも動作します。右上のメニューで日本語、简体中文、English を切り替えられます。
2. 「自動調整」を選び、「最初から」を押します。目標 FPS が上がり、先読みが進んだら「次へ」を押して、切り替え時に用意できた枚数を確認します。「60 固定」でも同じ操作を試してください。矢印キーで動作を切り替え、スペースキーで一時停止・再開します。
3. RG グラスでは[日本語版 AIX](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/motion-preview-1/Mono3D-Misa-ja.aix) を AIUI 対応の開発端末にインストールします。スワイプで動作を切り替え、タップで一時停止・再開します。グラスは自動調整で動作します。モードの比較にはブラウザーを使います。

アニメーションを制作する方は [Misa.glb](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/motion-preview-1/Misa.glb) をご利用ください。[モデルと 8 種類の動作](../examples/characters/misa-4062/)には [MIT ライセンス](../LICENSE)が適用されます。著作権表示と許諾表示を保持すれば、改変、再配布、商用利用が可能です。三角形は 4,062 個、関節ノードは 26 個です。正面表示用に背面の一部を省略しています。

## 仕組み

ビルド時に固定視点で 3D モデルを毎秒 60 回描画し、合計 1,350 枚のポーズを用意します。グラスは経過時間からポーズを選び、[走査行デコーダー](../lib/rows.js)で単色グリーンの画素を復元します。各ポーズに直接アクセスできます。自由な視点移動や照明変更にはリアルタイム 3D 描画が必要です。GLB は受け渡し用で、デモの生成には別のポーズデータを使います。GLB だけを変更してもデモには反映されません。

- [MotionTransition](../lib/transition.js) は処理時間に余裕があるとき、40、45、50、55、60 FPS の順に目標を上げます。動きが穏やかなタイミングを優先し、負荷が高い状態が続くと一段下げます。手動切り替えはすぐに処理し、先読み済みなら現在のレートを維持できます。
- MotionWarmup は空き時間に前後の動作をそれぞれ最大 12 枚まで先読みします。画像の合計上限は 4 MiB です。画像の大きさによって枚数が変わります。元データと作業用メモリは別枠です。画面を離れるとキューを解放し、古い読み込み結果を破棄します。
- 「60 固定」では同じデータを使い、3 機能を無効にして 60 FPS を直接要求します。「描画回数」はブラウザーが 1 秒間に描画した回数です。目標 FPS、描画回数、グラスの実際の表示頻度は異なる場合があります。

## ソースから生成する

Node.js 22 または 24 でリポジトリのルートから実行します。新しい出力先を指定してください。任意の 2 行目は Misa を含まない「宇宙の仲間」のサンプルを生成します。最後の 2 行のみ AIX CLI が必要です。


```sh
npm run demo:motion -- ../misa-preview
npm run demo:motion -- ../space-preview --space
aix check ../misa-preview/ja
aix pack ../misa-preview/ja -o ../Misa-ja.aix
```

出力先には単独で使える HTML、LICENSE、zh・en・ja・fr の各グラスプロジェクトが含まれます。独自のプレーヤーに組み込む場合は[共通の再生ループ](../examples/motion/player.js)を参照し、画面更新ごとに一度だけスケジューラーを呼び、単調時計で動作を進めます。必要に応じて以下のコマンドで 2 つの Wasm モジュールを再ビルドできます。


```sh
npx --package=assemblyscript@0.27.31 asc tools/rows.ts --outFile assets/rows.wasm --runtime stub --noAssert --importMemory --optimize --noExportMemory
npx --package=assemblyscript@0.27.31 asc examples/characters/misa-4062/raster.ts --outFile examples/characters/misa-4062/raster.wasm --runtime stub --noAssert --importMemory --optimize --noExportMemory
npm test
```
