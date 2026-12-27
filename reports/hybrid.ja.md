<!-- mono3d-report {"date":"未记录","version":"未记录","revision":"未记录","device":"构建机型号未记录 / RG","host":"未记录","clock":"40 Hz 源帧","conditions":"固定与动态关键帧，录屏未记录","summary":"1,360 帧像素一致，存储与跳转成本需权衡","reproduced":"未复测","files":[]} -->

# GLB から単色グリーンの教材を作る

[简体中文](hybrid.md) · [English](hybrid.en.md) · [日本語](hybrid.ja.md) · [Français](hybrid.fr.md)

## 動作の書き出し

リポジトリのルートで Node.js 22 または 24 を使います。依存パッケージが必要なのは[変換ツール](../tools/glb/bake.mjs)だけです。出力先には新しいディレクトリを指定してください。

```sh
npm ci --ignore-scripts --prefix tools/glb
npm run bake:glb -- examples/characters/monkey-v3/Honey.glb --list
npm run bake:glb -- examples/characters/monkey-v3/Honey.glb ../knee --clip KneeLift --scale 2
npm run test:glb
```

`--clip` に名前または 0 から始まる番号を指定します。省略時は先頭の動作を使い、静止モデルは 2 秒で一周させます。すべての姿勢が収まるようにカメラを固定し、ループ末尾の重複フレームを除きます。初期設定は 480 × 352、`--fps 40`、緑 11 階調と透明、`--scale 1` です。2 倍のサンプリングや `--yaw=30`、`--levels 11`、`--max-interval 80`、`--max-bytes 16777216` も指定できます。

通常は `motion.m3s` を読み込みます。Ink には `motion.wasm` だけを組み込み、`new Uint8Array(await asset.arrayBuffer(), meta.wasmOffset)` でデータを取得します。オフセット、時間、キーフレームは `motion.json` に、先頭の画像は `poster.png` に保存されます。

素材をすべて含む GLB 2.0 の三角形メッシュを使います。各プリミティブの上限は 65,536 頂点です。ノードの動き、スキニング、モーフ、頂点色、埋め込み PNG/JPEG の基本色とアルファテストに対応します。UV0 を端で固定し、半透明部分はしきい値で切り抜きます。照明は単色向けに計算し直します。外部ファイル、Draco、KTX2、完全な PBR には対応していません。自由観察には同じ動作をリアルタイムで描く関数を用意してください。眼鏡側で Three.js を使う必要はありません。

## 表示を切り替える

[Ink のサンプル](../examples/hybrid.ink.in)では、タップで自由観察に切り替え、もう一度タップすると練習に戻ります。練習中にスワイプすると全身と肩の視点を切り替えられます。自由観察では頭を動かします。センサーが使えない場合はスワイプできます。

```sh
node tools/sequence-bench.mjs --hybrid ../hybrid
aix check ../hybrid
aix pack ../hybrid -o ../hybrid.aix
```

単位行列を含むカメラ行列を渡すと、現在の再生位置を秒単位でリアルタイム描画に渡します。null で同じ時点のフレーム再生に戻ります。描画用 RGBA バッファは再生用と分けてください。センサー、時計、画面への反映はアプリ側で管理します。

[HybridPlayer](../lib/hybrid.js) は次の動作を一つだけ先読みし、同じ ID の読み込みをまとめます。切り替えやキャンセル後に届く結果は破棄します。読み込みとデコードのエラーは呼び出し側で処理してください。標準では入力が最大 4 MiB で、別に 1 フレーム分のメモリを使います。空き時間に 512 命令ずつ最大 32 回処理します。時間は目安で、初期化などで超過することがあります。準備中は `activate` が false を返します。

## キーフレームの自動配置

`bakeSequence({count, draw, keyInterval:'auto', maxKeyInterval:80})` で、指定した間隔の上限を守りながらデータ量を最小化します。描画は各フレーム 1 回で、変換中に一時バッファを使います。CLI は最長 2 秒の自動配置、ライブラリは 1 秒の固定間隔が初期値です。等間隔なら M3S1、不規則ならオフセットの最上位ビットでキーを示す M3S2 です。旧プレーヤーには固定間隔を指定してください。

手元の 40 Hz の馬術教材 1,360 フレームでは、固定 40 フレームの 5,777,418 バイトから、上限 80 フレームの 4,866,478 バイトに減りました。全フレーム、14 回のループ、280 回のシークで画素が一致しました。シークの負荷は増える場合があります。測定値は再生データ単体のサイズです。[内訳](hybrid.md)
