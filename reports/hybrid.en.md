<!-- mono3d-report {"date":"未记录","version":"未记录","revision":"未记录","device":"构建机型号未记录 / RG","host":"未记录","clock":"40 Hz 源帧","conditions":"固定与动态关键帧，录屏未记录","summary":"1,360 帧像素一致，存储与跳转成本需权衡","reproduced":"未复测","files":[]} -->

# Bake a GLB for a single-green display

[简体中文](hybrid.md) · [English](hybrid.en.md) · [日本語](hybrid.ja.md) · [Français](hybrid.fr.md)

## Build a clip

Use Node 22 or 24 at the repository root. Only the [offline tool](../tools/glb/bake.mjs) needs dependencies. Choose a fresh output directory.

```sh
npm ci --ignore-scripts --prefix tools/glb
npm run bake:glb -- examples/characters/monkey-v3/Honey.glb --list
npm run bake:glb -- examples/characters/monkey-v3/Honey.glb ../knee --clip KneeLift --scale 2
npm run test:glb
```

Select a clip by name or zero-based index. The first clip is the default. A static mesh gets a two-second turntable. The camera fits the entire motion. The last sample excludes the loop endpoint. Defaults are 480 × 352, `--fps 40`, `--levels 11` plus transparency and `--scale 1`. Try 2× sampling, `--yaw=30`, `--max-interval 80` or `--max-bytes 16777216`.

Use `motion.m3s` with the player. For Ink, ship only `motion.wasm` and read its data section with `new Uint8Array(await asset.arrayBuffer(), meta.wasmOffset)`. Get the offset, timing and keys from `motion.json`. The first pose is in `poster.png`.

Use self-contained GLB 2.0 triangle meshes with up to 65,536 vertices per primitive. The tool samples node animation, skinning, morphs, vertex colors and embedded PNG/JPEG base color with alpha cutout. It clamps UV0, thresholds translucent materials and relights for green. External resources, Draco, KTX2 and full PBR are unsupported. Supply your own matching live renderer for free observation. The headset needs no Three.js.

## Switch views

Tap to enter or leave observation. Swipe during playback to switch between the body and shoulder. Turn your head to look around, or swipe if a sensor is unavailable. See the [Ink page](../examples/hybrid.ink.in).

```sh
node tools/sequence-bench.mjs --hybrid ../hybrid
aix check ../hybrid
aix pack ../hybrid -o ../hybrid.aix
```

```js
import {SequencePlayer} from '../lib/sequence.js'
import {HybridPlayer} from '../lib/hybrid.js'

const actor = new HybridPlayer(new SequencePlayer(bytes), renderLive)
await actor.preload('next', cancelled => readNext(cancelled), renderNextLive)

// Inside the host's frame loop
drawRGBA(actor.frame(elapsedMs, observing ? camera : null))
actor.idle(pacer.idleMs(performance.now()))
if (advance && actor.activate('next')) resetActionClock()

// On hide or unload
actor.cancel()
```

A camera matrix, including identity, selects live rendering at the current time in seconds. Pass null to resume the matching replay frame. Live rendering must use its own RGBA storage. The host manages sensors, timing and canvas submission.

[HybridPlayer](../lib/hybrid.js) keeps one candidate and deduplicates reads by ID. Replacing or cancelling it invalidates late results. Handle load rejections and idle decode errors. The default cap is 4 MiB of input plus one output frame. Each idle call checks its soft deadline between up to 32 batches of 512 operations. Parsing and allocation may overrun. Activation returns false while the candidate is cold.

## Adaptive keys

Use `bakeSequence({count, draw, keyInterval:'auto', maxKeyInterval:80})` to minimize encoded words under a seek bound. Each pose is drawn once. Temporary compressed data is needed during baking. The CLI uses adaptive keys with a two-second bound. The library keeps its fixed one-second default. Uniform plans use M3S1. Irregular M3S2 plans mark keys in the highest bit of frame offsets. Use numeric intervals with old readers.

Across 1,360 local equestrian frames at 40 Hz, a 40-frame interval used 5,777,418 bytes. With a maximum span of 80, this dropped to 4,866,478 bytes. Pixels matched across all frames, 14 wraps and 280 random seeks. Longer seeks can cost more. These sizes describe the clips alone. [Full table](hybrid.md)
