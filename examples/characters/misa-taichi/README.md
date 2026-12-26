# Misa Songfeng · Mono3D 0.15.2

[下载单页 / Download / ダウンロード / Télécharger](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.2/Misa-TaiChi.html) · [24 AIX](../../../DOWNLOADS.md) · [index.html](../../../index.html) · [GLB](Misa-TaiChi.glb) · [Wasm](taichi.wasm) · [HD](taichi-hd.wasm) · [资源与使用范围 / Assets](ASSETS.md)

**简体中文**　将仓库解压，双击根目录的 `index.html`。松风从起势到收势连续演示 24 式，5 分 15 秒后回到起势。用招式菜单跳转，左右键逐帧，空格暂停或继续。拖动可以转向。切换视角不会改动动作进度。示例菜单可打开 Misa 360 和 eye-v3。眼镜工程里轻点暂停，上下换式，左右旋转。模拟器按 R 从头播放。返回交给宿主。

**English**　Open `index.html` offline. The 24 forms run for 315 seconds. Pick a form, drag to orbit, press Space to pause, or step with the left and right arrows. Open Misa 360 or eye-v3 from Demos. In the glasses project, tap to pause or resume. Up and down select a form, left and right rotate, and R restarts in the simulator. Back remains a host action.

**日本語**　`index.html` で 24 式を 5 分 15 秒間連続再生します。型を選び、ドラッグで視点を変えます。スペースキーで一時停止・再開、左右キーでコマ送り。作例メニューで Misa 360 と eye-v3 を開けます。グラス用アプリはタップで停止・再開、上下で型を変更、左右で回転します。シミュレーターでは R で最初に戻ります。戻る操作はホストが処理します。

**Français**　Ouvrez `index.html` hors ligne. Les 24 figures durent 5 min 15 s. Choisissez une figure et faites glisser pour tourner. La barre d’espace permet de suspendre et de reprendre la lecture. Les flèches permettent d’avancer image par image. Le menu Démos propose Misa 360 et eye-v3. Sur les lunettes, touchez pour faire une pause. Haut et bas changent de figure, gauche et droite tournent la vue. R relance la séquence dans le simulateur. L’hôte gère le retour.

## Build · 从仓库根目录执行

Use Node.js 22 or 24. Select `zh`, `en`, `ja` or `fr`. Use fresh output paths. The HTML defaults to the browser language when no locale is specified. All four languages are embedded. Generation from the checked-in modules requires no packages.

```sh
npm run preview:taichi -- ../Misa-TaiChi.html
npm run demo:taichi -- ../Misa-TaiChi-zh zh
aix check ../Misa-TaiChi-zh
aix pack ../Misa-TaiChi-zh -o ../Misa-TaiChi-zh.aix
aix preview ../Misa-TaiChi-zh.aix --html-out ../ink-preview.html
```

With the official AIX CLI 1.0.0 on PATH, `npm run dist:local -- ../dist-0152` creates 24 projects, packages, static Ink launchers, check reports, three offline pages, `AIX.json` and checksums. Use `AIX_CLI` for a non-default executable. The Ink launcher expects an Ink runtime. To use a single file offline, open the standalone Misa page. Each new project gets an independent local development identity. AIX assigns a new package version UUID at pack time. Compare page, icon and Wasm content across independent builds.

| Profile | Command after `npm run` |
| --- | --- |
| Tai Chi | `demo:taichi -- ../tai zh` |
| Misa 360 | `demo:misa-360 -- ../stock en stock` |
| Misa 360 buffered | `demo:misa-360 -- ../buffered ja buffered` |
| eye-v3 R2 | `demo:misa-eye-v3 -- ../r2 fr r2` |
| eye-v3 R2 at 1.025× | `demo:misa-eye-v3 -- ../zoom zh r2-zoom` |
| eye-v3 B | `demo:misa-eye-v3 -- ../b en b` |

## Rebuild from the source tracks

```sh
npm ci --ignore-scripts --prefix examples/characters/misa-live
npm ci --ignore-scripts --prefix tools/glb
npm run build:taichi
npm run demo
npm test
npm run test:glb
npm run test:taichi
npm run build:taichi -- --check
```

- [Source](source.mjs) reads the original [857-vertex model](Misa-Songfeng.json) and [24 motion tracks](tracks.json). The 80 groups contain 1,000 triangles. Each source sample has 28 row-major 3 × 4 world matrices in little-endian Float32. Slot 17 is empty. Slots 26 and 27 map to joints 17 and 26. The repeated endpoints match byte for byte. Keep one copy of each endpoint to play 9,450 samples at 30 samples per second. Sample rate and display refresh are independent.
- [Compression](compress.mjs) fits separate world-space quaternion and translation keys for each joint, retaining every form boundary. The compact and HD [kernels](kernel.ts) expand deltas once, look up keys per frame, normalize rotations and call the existing [Misa rasterizer](../misa-live/live.ts) for skinning, projection, per-vertex lighting and depth. The HD build reserves room for a 960 × 704 depth plane and RGBA plane. The Ink stage uses 480 × 352. There are no recorded image sequences in the player.
- [GLB export](../misa-360/glb.mjs) reads the original Float32 poses directly. One skinned mesh, 27 joints and a continuous 315 s animation preserve the joins. [Tests](../../../tools/taichi.test.mjs) compare all 857 vertices at every original sample and the closing endpoint, bound all camera angles and render 1,536 test views.
- [Page](index.ink.in) and [web viewer](viewer.html.in) are reusable templates. To change the motion source, update the manifest, hashes, bounds, localizations, form boundaries and tests together. Keep the MIT notices and check the [asset permissions](ASSETS.md). For the earlier renderer profiles see [RENDERING.md](../RENDERING.md).

## Minimal Canvas integration

```js
import {MisaTaiChi} from 'aiui-mono3d/misa-taichi'
// bytes = the compact taichi.wasm module. ctx owns a 480 × 352 Canvas.
const {instance} = await WebAssembly.instantiate(bytes, {})
const actor = new MisaTaiChi(instance.exports)
actor.paint(ctx, 144, 45, 121) // seconds, yaw in degrees, projection scale
ctx.flush?.()
```

Playback was checked locally. Optical contrast, physical controls, device support, frame pacing, CPU load and power on actual glasses remain unmeasured for this demo.
