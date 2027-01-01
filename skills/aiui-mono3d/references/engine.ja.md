# Mono3D の描画とホスト連携

[简体中文](engine.md) · [English](engine.en.md) · **日本語** · [Français](engine.fr.md) · [スキル](../SKILL.ja.md)

キャラクターはスキルに同梱されています。Cube、Gym、Stage にはローカルのリポジトリが必要です。相対パス、MIT ライセンス、素材の利用条件を保ち、[公開 API と移行手順](../../../docs/INTEGRATION.ja.md)を確認します。

## 既存ページ

- HTML または Ink に対して `node "<skill>/scripts/check-page.mjs" ./page.html` を実行します。複数の描画面がある場合は末尾に canvas ID を指定します。静的なタグだけを読み、ページは実行しません。`scale: null` なら実行時にピクセル寸法を確認します。ライフサイクルは別に確認してください。
- [静止画](pages.md#static)を `mono3d-runner.js` と同じ場所に置き、`const draw = mountStill(ctx)` を一度だけ実行し、背景の後で `draw()` を呼びます。[Ink](pages.md#ink) は専用の描画面を使います。モジュールを `lib/` にコピーし、コールバックを既存のものに統合します。描画面を共有する場合、消去と送信はホストが担当します。
- ほかの ESM 例の基準はリポジトリのルートです。[Cube](pages.md#cube) では `assets/mono3d.wasm` のバイト列を `const cube = mountCube(ctx, bytes, 'simulate')` に渡します。参照を保持し、`await cube.ready` が失敗したら破棄します。表示時に `cube.show()` を呼び、`cube.simulate([0,0,0,1])` を試します。元の描画ループで `cube.draw(elapsedMs)` が画面全体を更新してから HUD を描きます。読み込み中でも、非表示で `hide()`、終了時に `dispose()` を呼びます。
- [Gym](pages.md#gym) では `const player = mountCoach(ctx, {meta, read, onChange, onError})` を使います。生成した Ink ページでは `meta: catalog` と `read: id => assets[id].arrayBuffer()` を利用できます。既存のメニューを残す場合は `createGym` を継続します。プレーヤーには時計があるため、表示、非表示、終了に `await player.show()`、`await player.hide()`、`await player.dispose()` を割り当てます。拒否された Promise と `onChange` のエラー状態を処理します。
- `SceneCamera` の既定値は `fixed` です。許可後は `head`、デスクトップでは `simulate` を選べます。検出できるのはその場での回転だけです。ずれには `recenter()` を使い、姿勢が得られない場合は固定視点とキー操作を残します。`GazeController` は頭の向きを利用します。コーチに `mode: 'simulate'` を指定し、`player.simulate([0,0,0,1])` で中央への滞留を試せます。固定視点では `player.dispatch('tap', {x:240,y:176})` で一時停止し、`player.setPaused(false)` で再開します。メニューや 2 人の練習には [Stage](pages.md#stage) の `mountStage(ctx, {meta, read, menu: false})` を使います。

## 線、奥行き、描画間隔

- `examples/tubes.js` の `tubeOrbit(ctx, 24)` が返す関数は画面を消去するので、最初にリングを描きます。`createTubes(capacity)` では `begin()`、`path(xyz, matrix, width, light, closed)`、`draw(ctx, shine)` の順に呼びます。閉じる線も本数に含めます。中点による奥行きの並べ替えは近似です。
- Canvas では既定で描画順に明るさを決めるため、線分の増減で他の線分の明るさも変わることがあります。リングの例では `createTubes(capacity, focal, {lightRange: [4, 4.9]})` で距離の範囲をメートル単位で固定し、中点の奥行きと `light` だけで各線分の基本色を決めます。
- `await bindCube(ctx, bytes, 1)` が返す描画関数には秒数と任意の 3 × 4 カメラ行列を渡します。上の例は内部サンプリングが 2 倍でも出力は 480 × 352 です。既存の `Headset` では `start()` 後に安定して `lock()` できるまで待ち、毎回 `view()`、退出時に `stop()` を呼びます。行列が null なら固定視点です。
- `new FramePacer()` は 40 Hz で開始します。`ready(nowMs)` を通過した更新ごとに `submit(costMs)` を呼びます。アプリの送信、画面表示、録画は区別します。ffprobe がある場合は `node tools/video.mjs local.mp4 4 12` で録画の 4 秒以上 12 秒未満を確認し、同じポーズの重複を別に確認します。
