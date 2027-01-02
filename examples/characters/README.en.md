# Animated models · Misa and Honey

[简体中文](README.md) · **English** · [日本語](README.ja.md) · [Français](README.fr.md) · [Back to Mono3D](../../README.en.md)

**[Misa Songfeng · Tai Chi in 24 forms](misa-taichi/README.md)** · [Play offline](../../index.html) · [Animated GLB](misa-taichi/Misa-TaiChi.glb)

**[Misa 360 · 1,000 triangles](misa-360/README.md)** · [GLB](misa-360/Misa.glb) · [360°](misa-360/Misa.png)

[Misa eye-v3](misa-eye-v3/README.md) · Optional example with 869 vertices, a right index ring and bare wrists

`r2` now uses a prebuilt full-row kernel with identical pixels and scheduling. Add `--stock-kernel` to restore the original R2 kernel. In a small RG1 sample at normal speed, median full-row paint time fell from about 19.1 to 16.5 ms. RG2 remains untested. The engine cannot fix a device-wide slowdown.

[Smooth turns](misa-eye-v3/TURN.md) are off by default. All eight motions use direct presentation with no extra frame cap in either row mode. This can increase CPU use. Add `--turn-hz=30` to restore the previous cap. Sustained slow drawing triggers alternate-row rendering. Duplicated rows may make thin lines look broken or thicker. Full detail returns once drawing stays fast again, even while rotating, or immediately on stop or pause. Add `--no-half-rows` to keep all rows or adjust both thresholds with `--turn-threshold-ms=26`. The recovery threshold is 60% of the entry threshold (15.6 ms by default). This reduces premature switches without speeding up individual frames.

```sh
npm ci --ignore-scripts --prefix examples/characters/misa-live
npm run demo:misa-eye-v3 -- ../eye-smooth en r2 --smooth-turn
```

**Optional lighting for Gym and eye-v3 R2**

Use the pinned AssemblyScript 0.27.31 setup above. Run from the repository root and give each build a new path.

```sh
npm run demo:gym -- ../gym-light en --light=enhanced
npm run preview:gym -- ../gym-light.html en --light=enhanced
npm run demo:misa-eye-v3 -- ../eye-light en r2 --light=enhanced
```

`enhanced` combines a key and weak fill, a fine one-pixel outline and a contact glow that fades as each foot lifts. Pick effects with a comma list such as `--light=dual,left,outline=120,contact`. Use `key` or `fill` separately or `dual` for both. `left` mirrors the lights. `outline` takes an intensity of 1–255 and defaults to 160. Omit any effect to disable it.

Omit `--light` or use `original` for the prebuilt original look. R2 keeps its fast full-row kernel. Add `--stock-kernel` to restore the earlier R2 kernel. Lighting adds render time without changing the frame policy. Device timings are unverified. [Runtime controls](RENDERING.md#misa-light)

[Misa Live Mesh · 1,765-triangle warm-up](misa-live/README.en.md)

[Misa 4,062](misa-4062/) uses vertex colours and includes eight motions for fixed front views. Try [on-device caching](../../reports/dynamic.en.md) or [pre-rendered playback](../../reports/motion.en.md). The back of the mesh is incomplete.

The models below include textures and animations in each GLB. Open a single file in a compatible viewer and select an animation clip. For a lightweight running figure on RG, start with the [AI skill](../../README.en.md#ai-skill).

| Character | Original colours | Monochrome green | Triangles per model | Motions |
| --- | --- | --- | ---: | --- |
| Misa V4 | [Retro sportswear](misa-v4/Misa_Retro.glb) | [Green](misa-v4/Misa_Green.glb) | 3,660 | Jog, brisk walk, wave |
| Monkey V3 | [Yellow Honey](monkey-v3/Honey.glb) | [Mint](monkey-v3/Mint.glb) | 500 | High-knee march |

## Offline preview

Extract the repository and open the pages below in a WebGL 2 browser. Keep the folder structure and shared `preview.js`. Viewing requires no installation. The browser builds the scene from the modelling code. Comic outlines, lighting and turntable effects belong to this preview.

### Misa V4

![Misa from the front, waving and running in monochrome](misa-v4/Misa.png)

Open [Misa](misa-v4/index.html). Drag or use the arrow keys to rotate, and press Space to pause. Try the retro, soft-light and green views. Node transforms drive 63 meshes. Each clip loops independently.

| Clip | Motion | Duration |
| --- | --- | ---: |
| `MisaJog` | Jog | 0.80 s |
| `MisaWalk` | Brisk walk | 1.13 s |
| `MisaWave` | Wave | 2.10 s |

### Monkey V3

![Honey and Mint from the front, side and back, and marching](monkey-v3/view.png)

Open [Honey](monkey-v3/index.html). Choose **背面** (rear view) to inspect the tail and footwork, or **并排对比** (side by side) to compare soft light and comic outlines. The torso, legs and tail form a continuous mesh. Preserve skinning on import and play `KneeLift`, which loops once per second.

## RG measurements

On 19 December 2026 a standalone AIUI page played `MisaJog` on one RG device at 480 × 352. Each display callback triggered a draw without an extra frame cap. The test used the v0.14.0 Wasm rasterizer at 1×, a separate UV sampler and all seven original textures. Each row averages two 45-second runs after trimming two seconds at each end.

| Green Misa | Presented FPS | Host CPU | Recorder CPU |
| --- | ---: | ---: | ---: |
| Recording off | 6.85 | 95.6% | — |
| System screen recording | 6.78 | 95.6% | 6.3% |

Presentation rates use deduplicated SurfaceFlinger timestamps. CPU percentages refer to one core. This detailed mesh is a visual reference and a performance baseline. The application supplies glTF parsing, animation interpolation and texture sampling. The device test page is separate. The monkey mesh has yet to undergo this test. Neither model has been tested with camera-assisted AR recording.

## Editing and exporting

[Misa source](misa-v4/misa.js) · [Monkey and motion](monkey-v3/main.js) · [Torso and tail skinning](monkey-v3/lower.js) · [Outlines](monkey-v3/comic.js)

To rebuild the shared browser script after a source change, run these commands **in this directory** with Node.js 22 or 24.

```sh
npm install --no-package-lock
npm run build
```

This rebuilds only `preview.js`. To obtain new GLB bytes, open the relevant preview and run the corresponding expression in its browser console.

| Preview | Original colours | Green |
| --- | --- | --- |
| Misa | `await window.exportMisa(false)` | `await window.exportMisa(true)` |
| Monkey | `await window.exportOne(0)` | `await window.exportOne(1)` |

[Project licence](../../LICENSE) · [Three.js r164 licence](THREE-LICENSE.txt)
