# Rendering and debugging Mono3D

[简体中文](ENGINE.md) · **English** · [日本語](ENGINE.ja.md) · [Français](ENGINE.fr.md)

[Back to the overview](../README.en.md) · [Web and Ink integration](INTEGRATION.en.md)

Run commands at the source root with Node.js 22 or 24. Browser module imports are relative to that directory. The Ink example specifies its own page location.

## Four rings

The [still on the home page](images/orbit.png) comes from the [recording lab](../recording.html) running in desktop Chromium. We set the first animation callback to 4.6 seconds after startup with a controlled clock, auto-turn off and yaw at zero. We paused, changed renderers and placed the two 480 × 352 canvases side by side on black. The labels, counts and ticks are annotations. This desktop preview shows neither the optics nor the frame rate of the glasses.

Compare the [page template](../examples/lab.html.in) with the [pose shared by both renderers](../examples/orbit.js). In a browser ES module, supply a 2D context `ctx` and the `bytes` of `assets/mono3d.wasm`. The second draw replaces the first. Save each canvas separately for a side-by-side comparison.

```js
import {
  tubeOrbit
} from './examples/tubes.js'
import {
  createOrbit
} from './examples/orbit.js'

const draw = tubeOrbit(ctx, 24)
draw(4.6, 0)

const orbit =
  await createOrbit(bytes)
orbit.draw(4.6, false, 0)
const frame =
  ctx.createImageData(480, 352)
frame.data.set(orbit.pixels)
ctx.putImageData(frame, 0, 0)
```

Use `orbit.draw(4.6, true, 0)` for the 1,536-triangle mesh. It follows the same motion as the 6,144-triangle mesh on the right. To change the thickness of a ring, edit the second number in its `rings` entry, run `npm run demo` at the source root and reopen the page. Open [recording.ink](../recording.ink) in the AIUI single-page debugger for a separate comparison. The [recording protocol](../reports/recording.en.md) distinguishes drawing, submission and encoded video frames.

## Drawing rings with Canvas

```js
import {tubeOrbit} from './examples/tubes.js'
import {FramePacer} from './lib/pacing.js'

export function start(ctx) {
  const draw = tubeOrbit(ctx, 24)
  const pace = new FramePacer()
  const clock = () => performance.now()
  const start = clock()
  let job, stopped = false
  function next() {
    if (stopped) return
    const t = clock()
    if (pace.ready(t)) {
      const seconds = (t - start) / 1000
      draw(seconds, .05 * Math.sin(1.4 * seconds))
      if (ctx.flush) ctx.flush()
      pace.submit(clock() - t)
    }
    job = requestAnimationFrame(next)
  }
  next()
  return () => { stopped = true; cancelAnimationFrame(job) }
}
```

Pass a 480 × 352 Canvas 2D context to `start`. Call its cleanup function when the page hides or closes. If your host already schedules frames, call `ready` from that loop with a monotonic clock.

- `createTubes(capacity, focal)` allocates storage for line segments. Each frame, call `begin()`, then `path(xyz, matrix, width, light, closed)` for each path and finally `draw(ctx, shine)`. Use world units for width and positions, and a row-major 3 × 4 rigid transform. Segments crossing the 0.14 m near plane are skipped. By default, Canvas shades segments by their rank in far-to-near order. Adding or removing segments can change the brightness of others.
- For stable colors, use `createTubes(capacity, focal, {lightRange: [4, 4.9]})` as in the four-ring example. `lightRange` takes `[near, far]` in meters. Both values must be finite and satisfy `0 <= near < far` or Canvas throws a `RangeError`. As the segment midpoint moves away from the camera, the multiplier for `light` falls smoothly from 0.92 at the near end to 0.42 at the far end. Outside the range it stays at the corresponding endpoint value. Depth mode ignores this option.
- To reduce midpoint sorting errors on Canvas, try splitting each long line into at least 8 segments and set `capacity` to the new total. For intersecting rods, follow the [depth mode example (Chinese)](../examples/shading-lab/README.md) and use `createTubes(capacity, focal, {depth: pass, vertices: reserved})`. Draw the meshes and call the tube queue’s `draw()` inside the same `pass.renderPose` callback. `HybridPlayer` switches between sequence playback and live 3D. It does not correct occlusion.
- `new FramePacer()` starts at 40 Hz and can step down to 30, 20, 15 or 10 Hz. Use `{rates:[30]}` for a fixed rate or `{rates:[60,40,30,20,15,10]}` to start at 60 Hz. For each successful `ready(nowMs)`, call `submit(costMs, poseId, warm)` once. Omit the pose ID during holds. Set `warm=false` while preparing motion data. Use `idleMs(nowMs, limitMs, reserveMs)` to budget small preparation tasks. Call `reset()` on re-entry. The host controls recording.
- `reducePatch(xyz, indices, targetFaces, {locked:[0,3]})` simplifies a small, rigid, single-material mesh offline. Use `sources` to copy original vertex attributes. The other outputs are triangle `indices` and the surviving `root` of each old vertex. Separate bones, materials and UV seams first. Lock important points. Inspect the silhouette and actual triangle count. The target is approximate and self-intersections are possible.
- With ffprobe on PATH, `node tools/video.mjs local.mp4 4 12` measures local video from second 4 up to, but excluding, second 12. Time starts at the first valid video timestamp.

## Triangle rasterizer

In this source tree, `aiui-mono3d/mono3d.wasm` exports the original 0.16.1 kernel. `aiui-mono3d/mono3d-2x.wasm` maps to `assets/mono3d.wasm` and supports both 1× and optimized 2× sampling. The examples use the latter. For rollback, `assets/mono3d-016.wasm` retains the same interface and output contract. See the [build checks (Chinese)](../tools/BUILD-CHECKS.md).

## Drawing a solid cube

Copy `assets/`, `lib/` and `examples/cube.js` into an AIUI project, preserving relative paths. This example runs from `pages/index/index.ink`.

```js
import mono from '../../assets/mono3d.wasm';
import {bindCube} from '../../examples/cube.js';

async function initCube(ctx) {
  const paint = await bindCube(ctx, await mono.arrayBuffer(), 1);
  paint(0);
  return paint;
}
```

Keep the returned function and call `paint((Date.now() - start) / 1000)` from the existing loop. It replaces the entire canvas, so draw labels afterwards. On exit, stop drawing and release references. To switch to 2×, initialize again with 2 as the last argument. Both modes output 480 × 352.

For 3DoF, import `Headset` from [orientation.js](../lib/orientation.js). Call `start()`, then poll `lock()` until the view stabilizes. Pass the matrix from `view()` to `paint(seconds, matrix)`. A null matrix selects the fixed view if sensor readings are missing or stale. After `recenter()`, lock again. Call `stop()` on exit. The eye position stays fixed.

## Using the rasterizer directly

Load a matched [Wasm kernel](../assets/mono3d.wasm), [JS wrapper](../lib/mono3d.js) and [matrix helpers](../lib/matrix.js). Use `await asset.arrayBuffer()` and `loadMono3D(bytes, memory, scratch, out)`. The scene and kernel share fixed-size linear memory through `env.memory`. Keep it at a fixed size while drawing. See [check.mjs](../check.mjs) for a tested layout.

1. Write four Float32 values per vertex, XYZ in metres followed by brightness from 0 to 255. The camera faces negative Z and Y points up. Use Uint16 indices. Validate local mesh bounds and offsets before rendering.
2. Call `begin(1)` or `begin(2)` once per frame to clear the buffers.
3. Call `draw(mesh, matrix, focal)` for each object. `vertices` and `indices` are byte offsets. `count` counts vertices, `length` counts indices and `solid` counts leading indices eligible for back-face culling. Set it to zero for open surfaces. Matrices are row-major 3 × 4. Focal length is in output pixels. Projection overwrites working vertices, so refill them before each draw.
4. `finish()` returns the number of lit pixels. Copy the shared RGBA view `pixels` to ImageData and present it. Black maps to transparency. Objects drawn in the same frame share a depth buffer.
5. For rotation around a fixed eye, use `offAxis` and `reproject` to cache a wider view. Redraw when the eye position, mesh, lighting or pose changes. The equestrian example renders a detailed view once head motion settles.

Use disjoint byte ranges. Align scratch, output and vertices to four bytes and indices to two. Both `length` and `solid` must be multiples of three with `0 ≤ solid ≤ length`. Use `length: 0` for projection only. The renderer checks ranges and projection parameters. At load time, check each index is below `count`, coordinates are finite and intensity is between 0 and 255. This avoids rescanning geometry every frame.

A triangle with a vertex closer than 0.14 m is discarded in full. The rasterizer handles projection, intensity and occlusion. The caller handles textures and lighting. Transparency sorting, physics, stereo and positional tracking are outside this core.

## Fixed-view playback and live 3D

For a repeating motion with fixed lighting and camera, [bakeSequence and SequencePlayer](../lib/sequence.js) store up to 256 RGBA colours per clip and update changed pixels. Run `npm run bench:sequence` to verify every frame of the three horse views against live rendering. See the [RG measurements in Chinese](../reports/sequence.md).

The [GLB and hybrid playback guide](../reports/hybrid.en.md) covers the offline converter, adaptive keyframes, preloading and returning to live 3D when the camera moves. Install the converter's dependencies separately with `npm ci --ignore-scripts --prefix tools/glb`, then run `npm run test:glb`.

## How many triangles fit on RG?

Start with **1,500 triangles per frame** for animated solids. For recording, prepare a second model with up to **750 triangles**. The latter is a proposed target. Neither budget guarantees 30 FPS. Count every visible instance submitted for drawing before back-face culling. Each quad counts as two triangles.

| Scene | Starting budget | First adjustment |
| --- | --- | --- |
| One coach | 1,200 for the figure and 300 for props and scenery | Keep the face, joints and silhouette. Suggest folds with flat shading. |
| Three figures | 400 each and 300 for the track and props | Simplify distant figures. Remove front faces only if the view stays behind them. |
| Recording | 600 for the subject and 150 for everything else | Hide decorations and draw paths and rings with Canvas. |

Start with 1× sampling. The RGBA output needs 660 KiB. Scratch memory needs 825 KiB at 1× or 3,300 KiB at 2×. Meshes, caches and the host use additional memory. Screen coverage and overlapping surfaces also affect cost. Measure the closest view on a warm device with recording enabled. Static exhibits can redraw on demand.

The four-ring benchmark ran on one RG device in two recording sessions, at 1× with a 30 Hz cap. For each version and mesh size, the test used the middle eight seconds of four ten-second segments. CPU usage is relative to one core.

| Triangles | Draw FPS, 0b4e9b8 → v0.14.0 | Host CPU | Mean of segment P95 frame intervals, v0.14.0 |
| ---: | ---: | ---: | ---: |
| 1,536 | 5.84 → 19.57 | 97.96% → 93.60% | 66.84 ms |
| 6,144 | 5.31 → 14.91 | 98.17% → 96.76% | 84.62 ms |

The page went into the background during the sustained test. Stable 30 FPS and camera-assisted AR recording remain unverified. Comparisons at 500, 750, 1,000 and 1,500 triangles are welcome. Include screen coverage, recording mode and P95.

**Upgrading to v0.14.0**. Update `assets/mono3d.wasm` and `lib/mono3d.js` together. The JS API is unchanged. Direct Wasm callers must use `begin(scratch, scale, out)` with the same output address as `finish`.

## Examples and measurements

From the source root, run `npm run setup:tests` and then `node bench.mjs --tubes --phases --jog --json`. Alongside the horse benchmark, this measures four depth-tested rings (96 or 192 segments in total, at 1× and 2×) and reports preparation, clearing, drawing and resolve times. Jog replays a side view, a turn and recovery on a synthetic 48 Hz clock with synchronous memory copies for canvas uploads. These local timings cannot predict headset display rates.

Use fresh output paths for generators. Browser playback, simulated input and the historical RG reports each have different test conditions. Record device, view, recording mode and sampling scale when testing your own scene. Songfeng device performance remains unmeasured.

- The [horse viewer](../demo.html) uses its own [scene](../examples/horse.js). The [lighting lab (Chinese)](../examples/shading-lab/README.md) compares outlines, lines and meshes at one pose. Use [reducePatch](../lib/lod.js) for offline simplification. See the [original benchmark](../reports/horse-benchmark.en.md).
- Try the [two-actor stage (Chinese)](../examples/stage-lab/README.md) or [batched meshes (Chinese)](../examples/stage-mesh/README.md). Gym supports 1× and 2× [quality profiles (Chinese)](../examples/stage-lab/QUALITY.md). Eye-v3 and 360 use 1×. The 2× sample cache is opt-in.
- [Gym](../examples/characters/misa-gym/README.md) and Dynamic share input by default. Build with `MONO3D_STAGE_INPUT=0` for the previous key mapping or `MONO3D_STAGE_INPUT=1` for an Ink callback that accepts host-recognized gestures. See [one-time progress recovery (Chinese)](PLAYBACK-RECOVERY.md), [motion chunks (Chinese)](../examples/assets/README.md) and [intersection checks (Chinese)](../tools/inspect/README.md).
- [Rendering options and rollback](../examples/characters/RENDERING.md) cover repeat-frame reuse, double buffering and the [eye-v3](../examples/characters/misa-eye-v3/README.md) R2 cache. Experiment B is off by default. Use `performance:true` for [load-based pacing (Chinese)](PERFORMANCE.md) in `createPlayback`. Eye accepts `adaptiveCache:true` to reduce writes on repeated misses. Run `npm run test:performance` for recovery and `npm run bench:performance` for a virtual-clock replay. The [timeline (Chinese)](../tools/rg-trace/TIMELINE.md) shows costs per second.
- [Live Mesh](../examples/characters/misa-live/README.en.md) recalculates lighting and visibility every frame. See its [archived results](../reports/rg-live-mesh.json). Run `npm run demo:spatial -- ../misa-spatial` for the [spatial cache](../examples/dynamic/SPATIAL.md#english). [RG comparison](../reports/rg-comparison.en.md) · [Per-second data](../reports/rg-comparison.json) · [Live rendering](../reports/rg-realtime.en.md).
- Use `npm run demo:trajectory -- ../misa-replay` to replay a head turn or `npm run demo:showcase -- ../mono-showcase` to compare [direct and double-buffered presentation](../lib/showcase.js). Time each scene separately.

Run `npm run test:rg-trace` to [replay RG page timings and test playback and caching](../tools/rg-trace/README.en.md). You can also analyze your own trace offline without glasses or motion assets.

`createEyePlayback(ctx, wasm, {adaptive:true, reuse:true})` enables load feedback, exact color and depth reuse across the last two segments, and optional preheating. Compare the costs with `npm run bench:reuse`. Storing new poses can make misses slower. See the [API and fallback notes (Chinese)](../examples/characters/misa-eye-v3/PLAYBACK.md).

### Generating offline pages and Ink projects

Start with the [integration guide](INTEGRATION.en.md). The [skill](../skills/aiui-mono3d/SKILL.en.md) offers four lightweight characters that share a running-in-place animation. Run `node skills/aiui-mono3d/scripts/create.mjs ./mono3d-demo --style monkey` to create `preview.html` and `app`. The generated interface defaults to Chinese. Add `--lang fr` for French. Append `--fps 60` to change the default target from 40 to 60. Your host schedules `runner.draw(elapsedSeconds)` when embedding the runner. For measured results, see the [style comparison](../reports/rg-style-guide.en.md) and [per-second counts](../reports/rg-styles/results.json).

```sh
npm run preview:gym -- ../Misa-Gym.html
npm run demo:gym -- ../Misa-Gym-en en
npm run preview:taichi -- ../Misa-TaiChi.html en
npm run demo:taichi -- ../Misa-TaiChi-en en
npm run preview:misa-360 -- ../Misa-360.html
npm run demo:misa-360 -- ../misa-360-en en
```

If the host closes the [full Tai Chi Ink app](../examples/characters/misa-taichi/README.md) after a manual pause, the same version, language and motion pack can restore the paused time once. The view returns to the front. An explicit Back clears progress. This feature requires private app storage.

### Archived examples

- [Misa 360 v0.15.1](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/v0.15.1) · Songfeng v0.15.2 [recording](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.2/Misa-TaiChi.mp4) and [animated GLB](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.2/Misa-TaiChi.glb) · [Asset scope](../examples/characters/misa-taichi/ASSETS.md).
- The [on-device cache](../reports/dynamic.en.md#rg-test) uses [createDynamicPlayer](../lib/dynamic.js) and [PoseCache](../lib/pose-cache.js) to reuse frames at a fixed view until the clip changes. Run `npm run demo:dynamic -- ../misa-cache` for the browser demo and four localized projects. [Historical release](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/dynamic-preview-1) · [HTML](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live.html) · [English AIX](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live-en.aix).
- The [clip comparison](../reports/motion.en.md) shows warm-up and frame pacing with adaptive and fixed 60 Hz targets. Use `npm run demo:motion -- ../misa-preview` to generate projects. See the [separate licence notice for Misa 4,062](../examples/characters/misa-4062/README.md).

## Building the kernel

The [MoonBit source](../moon/) uses the [Wasm linear memory backend](https://docs.moonbitlang.com/en/latest/toolchain/moon/package.html). The original toolchain used moon 0.1.20261207 and moonc v1.0.0-rc2. From the root in PowerShell, run the following.

```powershell
moon -C moon build --target wasm --release
node tools/kernel.mjs
npm run demo
npm run setup:tests
npm test
```

Use the packaged `assets/mono3d.wasm` with shared scene memory. Instantiating the intermediate build writes allocator metadata to bytes 10000–10023 and can distort the horse's tail. [The packaging helper](../tools/kernel.mjs) removes the verified segment and stops on unknown data. When changing compilers, verify that the kernel still uses only caller-provided storage.

## Credits and licence

The work on SmartRun and Mono3D drew on these public implementations. Each project retains its own licence.

| Project and contributors | Idea |
| --- | --- |
| [AIUI Canvas Boost](https://github.com/1977744311/aiui-canvas-boost) by [Steven](https://github.com/1977744311) | [Display scheduling and offscreen snapshots](https://github.com/1977744311/aiui-canvas-boost/blob/main/canvas-boost.js) and [RG comparisons with Mono3D](https://github.com/1977744311/aiui-canvas-boost/blob/main/reports/mono3d.md) |
| [AIUI Chuzhao3D](https://github.com/1977744311/aiui-chuzhao3d) by [Steven](https://github.com/1977744311) | [Reuse small images under changing projection transforms](https://github.com/1977744311/aiui-chuzhao3d/blob/main/src/paint.js) within a bounded cache |
| Google’s [Filament](https://github.com/google/filament) team | [Cull invisible groups before drawing](https://github.com/google/filament/blob/main/filament/src/Culler.cpp) |
| [ozz-animation](https://github.com/guillaumeblanc/ozz-animation) by [Guillaume Blanc](https://github.com/guillaumeblanc) and contributors | [Reuse animation samples](https://github.com/guillaumeblanc/ozz-animation/blob/master/src/animation/runtime/sampling_job.cc) |
| [TGX](https://github.com/vindar/tgx) by [Arvind Singh](https://github.com/vindar) and contributors | [Check visibility before shading](https://github.com/vindar/tgx/blob/main/src/Renderer3D.inl) |
| [bgfx](https://github.com/bkaradzic/bgfx) and [bx](https://github.com/bkaradzic/bx) by [Branimir Karadžić](https://github.com/bkaradzic) and contributors | [Draw ordering](https://github.com/bkaradzic/bgfx/blob/master/src/bgfx.cpp) and [radix sorting](https://github.com/bkaradzic/bx/blob/master/include/bx/inline/sort.inl) |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) by [Arseny Kapoulkine](https://github.com/zeux) and contributors | [Index by position](https://github.com/zeux/meshoptimizer#shadow-indexing) and check whether merged vertices lose distinct normals |

The optional showcase includes Steven’s [Canvas Boost 0.4.0](../vendor/canvas-boost/canvas-boost.js) and its [MIT licence](../vendor/canvas-boost/LICENSE). Misa Live Mesh also uses it for double buffering. The cached Misa player and trajectory test omit this module. Chuzhao3D was used for comparison and remains upstream.

Original code uses the [MIT licence](../LICENSE). The [Black Stallion Horse](https://mint.gg/free-3d-models/black-stallion-horse) base mesh by Mint is [CC0](https://creativecommons.org/publicdomain/zero/1.0/). That designation applies only to the base mesh. Brand icons in the original demo are outside the code licence. The equestrian courses, application workflows, account settings and AIX builds are separate.

See [ASSETS.md](../examples/characters/misa-taichi/ASSETS.md) for the scope of the [brand](../assets/brand/), Songfeng mesh, choreography and derived assets. Check each other asset’s own notice.
