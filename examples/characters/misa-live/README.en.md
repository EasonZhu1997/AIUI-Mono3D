# Misa Live Mesh · Real-time 3D warm-up

[简体中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · [Français](README.fr.md)

## Install with npm and run Misa

Use Node.js 22 or 24 in your own project. Install [aiui-mono3d](https://www.npmjs.com/package/aiui-mono3d) and generate a standalone English AIUI project in a new directory.

```sh
npm install aiui-mono3d
npx aiui-mono3d ./misa-live en
```

The published npm package `0.14.0` accepts `zh`, `en` or `ja`. Omit the language to create all three subdirectories. For French, run `npm run demo:live-mesh -- ../misa-fr fr` from the root of this repository. Choose a new destination for every run.

From the repository root, run `npm run demo:live-mesh -- ../misa-live` to create independent `zh`, `en`, `ja` and `fr` AIUI projects under a new directory. For English only, run `npm run demo:live-mesh -- ../misa-en en`. Node.js 22 or 24 is sufficient. The demo needs no development dependencies.

The text-guided demo runs shoulder rolls, torso turns and heel raises for 30 seconds each. Tap after completion to repeat. Without sensor data it uses a fixed view. If you look outside the frontal viewing window, the character returns to the center. The geometry is intended for front-facing exercises and has limited coverage behind the character.

## Integration

Use `aiui-mono3d/misa-live.wasm` or the local `misa.wasm`. Pass a mounted 480 × 352 canvas context, WASM bytes and an optional camera function. The camera is an eye-centered, row-major 3 × 4 rotation matrix. The last three arguments to `paint` are exercise index (0 through 2), elapsed seconds within the exercise and camera.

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

Call `loop.hide()` when hidden, `loop.show()` on return, `loop.pressure()` on a memory warning and `loop.dispose()` on unload. The [Ink example](index.ink.in) handles sensor and memory lifecycles.

## Mesh comparison

Run the following commands here. The check compares all three binaries to the measured files. The final command creates an independent comparison project in a new directory.

```sh
npm ci --ignore-scripts
npm run check
node build.mjs --compare ../mesh-ab
```

Deploy the generated project with AIUI tools. See the [RG report](../../../reports/rg-live-mesh.en.md) for ordering and seven-second windows. Use `adb logcat -s Ink:I` for the MISA_MESH START, BLOCK and COST markers. COST gives block index, timed draws, total pose and projection ms, total raster ms, total copy ms, adjacent duplicate samples, draws and submissions in the entire block. Poll `adb shell "dumpsys SurfaceFlinger --latency '#0'"` and align presents to the markers. Verify a unique layer and discard any run with FAIL.

## Model and licenses

The [builder](model.mjs) starts from [Misa 4,062](../misa-4062/), preserving detail around glasses, hands and the shirt logo. The character uses 1,765 triangles plus 48 for the rail. Vertices that always move together share a joint rest frame. Each frame recomputes facial expression, joint motion, projection, lighting and visibility. WASM uses 26 fixed memory pages. Double buffering holds adjacent frames only. Rebuild with `npm run build` after changing geometry. The warm-up ships without the benchmark pose stream.

The code and Misa are [MIT licensed](../../../LICENSE). Keep the [Canvas Boost license](../../../vendor/canvas-boost/LICENSE) in distributions that include it.
