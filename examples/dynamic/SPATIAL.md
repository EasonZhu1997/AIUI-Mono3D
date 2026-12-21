# Misa 3DoF

[简体中文](#简体中文) · [English](#english) · [日本語](#日本語) · [Français](#français)

```sh
npm test
npm run demo:spatial -- ../misa-spatial
aix check ../misa-spatial/zh
aix pack ../misa-spatial/zh -o ../misa-spatial-zh.aix
```

## 简体中文

使用 Node.js 22 或 24，从仓库根目录指定一个新目录。输出包含 `zh`、`en`、`ja`、`fr` 四个独立的 AIUI 工程。用 `node tools/dynamic.mjs --spatial ../misa-zh zh` 可只生成中文工程。

打开后原地看向正前方，等左上角出现 3DoF。滑动切换动作，轻点暂停或继续。暂停时 Misa 保持同一姿势，转头仍能看到她在视野中的位置发生变化。重新进入页面会重新校准。没有姿态输入时使用固定视角，短暂断流时保持最后的方向。

- [播放器](../../lib/dynamic.js) 用一个显示循环驱动动作与投影。可选的 `scene.compose()` 每个显示回调执行，`present()` 仅在姿势改变时上传图像。普通固定镜头用法保持不变。
- [适配器](player.js) 继续使用原有 4,062 面、26 关节模型。每段动作保留一份调色板索引缓存，转头不会增加姿势数。小步快跑使用一张局部画布。裁剪面积超过 36,000 像素的动作默认可用第二张画布准备下一个姿势。宿主纹理和工作缓冲不计入姿势字节预算。
- [空间图层](../../lib/spatial.js) 接收在 480 × 352 基准画面内的裁剪区域。`view()` 返回旋转矩阵或 `null`。示例用 [Headset](../../lib/orientation.js) 跟踪方向，处于同一眼点时重用缓存。对角视场暂按 30° 估算，可用实际标定的像素焦距 `focal` 覆盖。
- 只适用于原地转头。眼点移动、光照变化、绕到人物背后或需要新的遮挡关系时应重绘。传感器自身的航向漂移仍可能影响结果。缓存命中率和显示帧率不能代替真人佩戴测试。

## English

Use Node 22 or 24 at the repository root and a new destination. The command produces four standalone AIUI projects under `zh`, `en`, `ja` and `fr`. To build English alone, run `node tools/dynamic.mjs --spatial ../misa-en en`.

Look straight ahead until 3DoF appears. Swipe to change motions. Tap to pause or resume. The pose stays still during pause while head tracking continues. Reopening the page resets the reference. Without samples the view stays centred. A temporary dropout holds the last view.

The optional `scene.compose()` runs on display ticks, including pauses. `present()` uploads only changed poses. The current motion shares one indexed pose cache across all directions. A cropped surface holds the current pose. For crops over 36,000 pixels a second surface can prepare the next pose. The pose byte budget excludes scratch storage and host textures. Use `focal` in pixels for a calibrated display. The default assumes a 30° diagonal.

This supports pure rotation around one eye point. Render again when the eye translates, the object turns, lighting changes or occlusions change. Heading drift remains possible. Measure head tracking separately from frame presentation.

## 日本語

Node.js 22 または 24 で、リポジトリのルートから新しい出力先を指定します。`zh`、`en`、`ja`、`fr` に独立した AIUI プロジェクトが生成されます。日本語版のみの場合は `node tools/dynamic.mjs --spatial ../misa-ja ja` を実行します。

正面を向き、左上に 3DoF と表示されるまで待ちます。スワイプで動作を切り替え、タップで一時停止と再開を行います。停止中も頭の向きに応じて人物の表示位置が変わります。ページを開き直すと再調整します。姿勢データがない場合は固定表示になり、一時的な途切れでは直前の向きを維持します。

`scene.compose()` は一時停止中も表示周期ごとに呼ばれ、`present()` はポーズが変わったときに画像を更新します。動作ごとのキャッシュを全方向で共有し、現在のポーズは小さな描画面に保持します。36,000 ピクセルを超える場合は、もう 1 枚の描画面で次のポーズを準備できます。作業領域とホスト側のテクスチャはキャッシュ容量に含みません。対角視野角の初期値は 30° です。実測した焦点距離をピクセル単位で `focal` に指定できます。

視点を固定した回転に対応します。視点の移動、モデルの回転、照明や遮蔽関係の変化には再描画が必要です。方位のドリフトは残る可能性があります。表示速度と実際の装着時の追従性は分けて評価してください。

## Français

Utilisez Node.js 22 ou 24 à la racine du dépôt et un dossier neuf. `npm run demo:spatial -- ../misa-spatial` produit les projets `zh`, `en`, `ja` et `fr`. Pour le français seul, exécutez `node tools/dynamic.mjs --spatial ../misa-fr fr`. Vérifiez ce projet avec `aix check ../misa-fr`, puis créez le paquet avec `aix pack ../misa-fr -o ../misa-fr.aix`.

Regardez devant vous jusqu’à l’apparition de « 3DoF ». Balayez pour changer de mouvement. Touchez pour faire une pause ou reprendre. La pose se fige mais le suivi continue. Rouvrir la page réinitialise le repère. Sans capteur, la vue reste centrée. En cas de brève interruption, le lecteur conserve la dernière orientation.

- [Le lecteur](../../lib/dynamic.js) appelle `scene.compose()` à chaque rafraîchissement, même en pause. `present()` transfère uniquement les nouvelles poses.
- [L’adaptateur](player.js) utilise 4 062 triangles et 26 articulations. Un cache indexé par mouvement dessert toutes les orientations. La course utilise un seul canevas local. Au-delà de 36 000 pixels, un second peut préparer la pose suivante. Les textures de l’hôte et l’espace de travail sont exclus du budget.
- [La couche spatiale](../../lib/spatial.js) reçoit une zone du cadre de 480 × 352. `view()` fournit une rotation ou `null`. [Headset](../../lib/orientation.js) suit la direction. Le champ diagonal estimé est de 30°. Une focale étalonnée en pixels peut être fournie via `focal`.
- Le cache suppose une rotation autour d’un point fixe. Recalculez la scène si l’œil se déplace, si l’objet tourne ou si l’éclairage ou les occultations changent. La dérive du cap reste possible. Évaluez le suivi au porté séparément de la cadence.

[Protocole et résultats RG](../../reports/rg-comparison.fr.md) · [RG 实测与方案](../../reports/rg-comparison.md) · [Device tests](../../reports/rg-comparison.en.md) · [実機テスト](../../reports/rg-comparison.ja.md)

## Snapshot reuse · Réutiliser une capture

Les tuiles projetées partagent un seul motif Canvas par pose. Aucune image plein écran n’attend en file. Comparez le dessin direct avec `snapshot: false`. Si la capture est absente ou échoue, ou après une alerte mémoire, le lecteur libère la surface de réserve, arrête l’anticipation et repasse au dessin direct. Cette démo spatiale s’inspire des travaux de Steven sans charger Canvas Boost.

[Steven](https://github.com/1977744311) 的 [AIUI Canvas Boost](https://github.com/1977744311/aiui-canvas-boost/blob/main/canvas-boost.js) 和 [AIUI Chuzhao3D](https://github.com/1977744311/aiui-chuzhao3d/blob/main/src/paint.js) 提供了交帧和局部图像复用的思路。这里让多个投影块共用当前姿势的一张快照，显示回调中才读取视角。没有额外的整屏排队。传入 `snapshot: false` 可对比逐块读取。宿主不支持快照、创建快照失败或收到内存警告时，切换到直接绘制，丢弃备用画布并停止预加载。Canvas Boost 仅由独立展示模块引入。

The current pose supplies one Canvas pattern shared by all projection tiles. No full-screen frame is queued. Set `snapshot: false` to compare direct draws. Missing or failed snapshots and memory warnings release the spare, disable lookahead and fall back to direct drawing. Only the separate showcase imports Canvas Boost.

同じポーズの投影領域で 1 枚のスナップショットを共有します。全画面のフレームはキューに保持しません。`snapshot: false` で直接描画と比較できます。未対応時、スナップショットの失敗時、メモリ警告時は予備の描画面を解放し、先読みを止めて直接描画に切り替えます。Canvas Boost は展示用モジュールだけが読み込みます。

## Local pose lookahead · Anticiper la pose suivante

Quand le cache est complet et la lecture stabilisée à 60 Hz, `scene.prepare(bytes, index)` prépare la pose après composition. Seul un indice correspondant autorise l’emploi du canevas de réserve. La tête est suivie à l’instant d’affichage. Les pas écartés exigent au plus 200 × 256 pixels supplémentaires, soit 200 Kio. Une alerte mémoire libère ce canevas. Désactivez-le avec `lookahead: false`.

当升帧完成、动作采样为 60 Hz 且缓存已满时，`scene.prepare(bytes, index)` 在本次画面合成后准备下一姿势。只在编号吻合时换用准备好的画布，转头方向在显示时读取。无跳开合最多增加一张 200 × 256 的局部画布，约 200 KiB 像素存储。内存告警将释放备用画布，`lookahead: false` 可禁用。

At a full 60 Hz cadence the optional `scene.prepare(bytes, index)` hook runs after composition. The spare crop is used only if its index matches the next pose. Head orientation is sampled at display time. Step jacks need at most one extra 200 × 256 surface (200 KiB of pixel storage). Memory pressure releases it. Set `lookahead: false` to opt out.

60 Hz のキャッシュ再生時は合成後に次のポーズを準備します。番号が一致した場合だけ予備の描画面を使い、頭の向きは表示時に取得します。ステップジャックの追加画素領域は最大 200 KiB です。メモリ警告時に解放され、`lookahead: false` で無効化できます。

## RG · ADB

[实测数据 / Measurements / 測定データ](../../reports/spatial-rg.json)

| 480 × 352 · SurfaceFlinger | 秒 / seconds / 秒 | FPS | 最低一秒 / min 1 s / 最低 1 秒 | P95 ms | max ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 小步快跑 · Jog · 小走り | 60 | 59.12 | 54 | 16.67 | 83.33 |
| 无跳开合 · Step jacks · ステップジャック | 60 | 58.41 | 51 | 16.67 | 50.00 |
| 中文包静置 · Stationary · 静置 | 15 | 59.20 | 56 | 16.67 | 50.00 |

同一台静置 RG，不录屏。前两行在缓存填满后输入已知的三轴轨迹。另一次小步快跑冷启动测试中，边转头边生成缓存的 3 秒平均 29.33 FPS。静置传感器单独测得 30 秒首末两个一秒均值偏移 0.34 像素。快照开关按关、开、开、关各测 12 秒，小步快跑两组均值为 45.44 和 59.12 FPS。未测真人转头和光学延迟。

One stationary RG, recording off. The first two rows use a scripted three-axis view after warm-up. In a separate cold Jog test, three seconds of turning while caching averaged 29.33 FPS. The first and last one-second mean projected centres differed by 0.34 pixels over 30 seconds of static IMU input. A Jog snapshot comparison (off/on/on/off, 12 s each) averaged 45.44 vs 59.12 FPS. No physical head turns or optical latency measurements.

静置した RG 1 台で録画せずに測定しました。上の 2 行はキャッシュ後に 3 軸の既知の軌道を入力した結果です。別の小走りの初回描画では、回転を加えながらキャッシュを生成した 3 秒間の平均は 29.33 FPS でした。静置 30 秒の最初と最後の 1 秒平均の位置差は 0.34 ピクセルでした。スナップショットの比較は無効・有効・有効・無効の順に各 12 秒、平均は 45.44 と 59.12 FPS でした。装着時の頭の動きや光学的な遅延は未測定です。

Sur les mêmes RG immobiles sans enregistrement, les deux premières lignes correspondent à la course et aux pas écartés avec une trajectoire programmée sur trois axes, cache rempli. La troisième correspond au test immobile en chinois. À froid, la course avec rotation pendant le remplissage a donné 29,33 FPS sur 3 s. Sur 30 s de données inertielles statiques, la position centrale moyenne différait de 0,34 pixel entre première et dernière seconde. Les blocs de 12 s sans, avec, avec puis sans capture donnent 45,44 contre 59,12 FPS en moyenne. Les rotations au porté et la latence optique restent à mesurer.

## API

```js
import { createSpatialLayer } from './lib/spatial.js'
import { createDynamicPlayer } from './lib/dynamic.js'

// ctx is the mounted stage. Each clip has x, y, width, height, count,
// maxBytes and a synchronous render(i) returning cropped RGBA bytes.
export function makeCoach(ctx, clips, view, request, cancel) {
  return createDynamicPlayer({
    clips, request, cancel,
    open(clip) {
      const layer = createSpatialLayer(ctx, clip, { view })
      const image = ctx.createImageData(clip.width, clip.height)
      return {
        render: i => clip.render(i),
        present(bytes) {
          image.data.set(bytes)
          layer.upload(image)
        },
        compose: layer.compose,
        pressure: layer.pressure
      }
    }
  })
}
```

[Tracking lifecycle](tracking.js) · [Misa adapter](player.js) · [Tests](../../tools/spatial.test.mjs) · [MIT](../../LICENSE)
