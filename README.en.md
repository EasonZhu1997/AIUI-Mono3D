<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/mono3d-dark.svg">
  <img src="assets/brand/mono3d.svg" alt="Mono3D" width="224">
</picture>

# AIUI Mono3D · 3D graphics for monochrome green displays

[简体中文](README.md) · **English** · [日本語](README.ja.md) · [Français](README.fr.md)

**v0.21.0** · MIT · 480 × 352 · JavaScript / Canvas / MoonBit / WebAssembly

Open the root `index.html` after extracting the [source ZIP](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-source.zip). The [showcase ZIP](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-showcase.zip) from the [GitHub release](DOWNLOADS.md) has its own `index.html` and a standalone `web/Misa-Gym.html`. The Misa Live Mesh CLI ships separately on npm as `aiui-mono3d@0.14.0`.

## [Misa Gym](index.html)

Choose Tai Chi, boxing, jogging or jump rope. Switch outfits, orbit or pause. The offline viewer simulates head turns. The glasses project can use the orientation sensor.

The [local load demo](index.html#mono3d-performance) adjusts Gym cadence in steps based on synchronous drawing and callback time. Motion speed, source sampling rules and resolution stay the same. The ordinary viewer keeps its original timing. Run `npm run test:performance` for recovery tests and `npm run bench:performance` for a virtual clock replay. Device power and optical presentation remain unmeasured.

Pass `performance:true` to `createPlayback`. Eye quality profiles accept `adaptiveCache:true` to limit writes on repeated misses. `createResourceBudget` accounts for owned resources and releases them under pressure. See [integration and rollback](docs/PERFORMANCE.md).

Keep the development page beside its scripts and source map. Build a standalone file with `npm run preview:gym -- ../Misa-Gym.html`. The [timeline](tools/rg-trace/TIMELINE.md) shows costs per second. Run `npm run check:release` to check the build and API. Performance trends are reported separately.

[Interactive scenes](docs/INTERACTION.md) share 3DoF orientation, key and dwell handling. Use motion markers to change clips, then save and reload scene JSON in the offline demo. Gym retains fixed views and manual controls.

Gym and Dynamic now share input handling by default. Build with `MONO3D_STAGE_INPUT=0` for the previous key mapping. Build with `MONO3D_STAGE_INPUT=1` to add an Ink callback for discrete gestures already recognized by the host.

The [mesh stage](examples/stage-mesh/README.md) can batch actors in Wasm or prewarm a single actor variant. The [lighting example](examples/shading-lab/README.md) shares one depth buffer across meshes, lines and tubes. The 2× sample cache is opt-in. The existing stage and default lighting are unchanged.

**[Offline gym](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-Gym.html)** · [Download 32 AIX packages](DOWNLOADS.md) · [SHA256SUMS](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/SHA256SUMS)

Use the source tree for [three offline starters and Canvas checks](docs/INTEGRATION.en.md), English and Japanese skill guides, quality profiles and the standalone debug panel.

Playback follows elapsed time and counts submissions and pose changes separately. The gym runs offline and can verify optional motion chunks on demand. Open Classic demos to compare matching frames and inspect intersections. R2 remains the control. B is experimental. Frame rate and head tracking on glasses are unverified.

[API · AIUI · Web](examples/characters/misa-gym/README.md) · [Playback](examples/characters/misa-eye-v3/PLAYBACK.md) · [Assets](examples/assets/README.md) · [Inspection](tools/inspect/README.md) · [MIT](LICENSE) · [Assets](examples/characters/misa-taichi/ASSETS.md)

```sh
npm run preview:gym -- ../Misa-Gym.html
npm run demo:gym -- ../Misa-Gym-en en
```

## Misa Songfeng · Tai Chi in 24 forms

**[Download offline HTML](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-TaiChi.html)** · [Showcase ZIP](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-showcase.zip) · [16 s recording · v0.15.2](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.2/Misa-TaiChi.mp4) · [Downloads and 32 AIX files](DOWNLOADS.md)

Open the downloaded `Misa-TaiChi.html` in a browser without a network connection.

In the full Tai Chi Ink app, pause before the host closes the page. Reopening the same version, language and motion pack can restore the paused time once, facing forward. Back clears the saved position. This requires private app storage.

[Local page](index.html) · [Source template](examples/characters/misa-taichi/README.md) · [Animated GLB](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.15.2/Misa-TaiChi.glb) · [Brand assets](assets/brand/)

Choose Songfeng from Classic demos in the gym. Misa moves from Opening to Closing in 5:15, then loops. Drag to orbit, choose a form to jump to it, press Space to pause and use the arrow keys to step. The top menus switch languages and open Misa 360 or eye-v3.

[![Misa Songfeng · Tai Chi in 24 forms](examples/characters/misa-taichi/preview-en.png)](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-TaiChi.html)

```sh
npm run preview:taichi -- ../Misa-TaiChi.html en
npm run demo:taichi -- ../Misa-TaiChi-en en
```

The code remains MIT licensed. See the terms for the model, motion and brand in [ASSETS.md](examples/characters/misa-taichi/ASSETS.md)

Device performance for Songfeng is unmeasured. Historical results below belong to other examples.

Mono3D renders 3D scenes on Rokid AIUI glasses. Use native Canvas strokes for a coach, a trail or a set of rings. Use the software rasterizer when the depth of each pixel matters. The four-ring demo lets you compare both approaches with the same motion and camera.

[Quick start](#quick-start) · [Character models](#character-models) · [RG performance](#how-many-triangles-fit-on-rg) · [API](#drawing-rings-with-canvas) · [Contributing](CONTRIBUTING.en.md) · [Changelog](CHANGELOG.en.md)

The horse demo now renders the tail correctly. Both Misa examples keep their original models, eight loops and default image quality. [Rendering options and rollback](examples/characters/RENDERING.md) cover repeat-frame reuse, double buffering and the eye-v3 R2 cache. Experiment B is off by default. This release was tested locally and in the simulator. The glasses results below belong to earlier experiments.

## [Misa 360 · 1,000 triangles](examples/characters/misa-360/README.md)

[Misa 360 · HTML](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-360.html) · [eye-v3 · HTML](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-eye-v3.html) · [AIX · v0.21.0](DOWNLOADS.md)

Orbit the model offline with the [archived v0.15.1 release](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/v0.15.1). The GLB and glasses demo share 27 joints and eight loops. Run these commands from the repository root.

```sh
npm run preview:misa-360 -- ../Misa-360.html
npm run demo:misa-360 -- ../misa-360-en en
```

[![Misa 360](examples/characters/misa-360/Misa.png)](examples/characters/misa-360/README.md)

[Misa eye-v3](examples/characters/misa-eye-v3/README.md) · Optional example with 869 vertices, a right index ring and bare wrists

## Install with npm and run Misa

Use Node.js 22 or 24 in your own project. Install [aiui-mono3d](https://www.npmjs.com/package/aiui-mono3d) and generate a standalone English AIUI project in a new directory.

```sh
npm install aiui-mono3d@0.14.0
npx aiui-mono3d ./misa-live en
```

With the AIX CLI installed, check the project and preview the 90-second warm-up in the simulator.

```sh
aix check ./misa-live
aix pack ./misa-live -o ./misa-live.aix
aix preview ./misa-live.aix
```

The published npm package `0.14.0` accepts `zh`, `en` or `ja`. Omit the language to create all three subdirectories. For French, run `npm run demo:live-mesh -- ../misa-fr fr` from the root of this repository. Choose a new destination for every run.

## Misa Live Mesh · Real-time 3D

Run `npm run demo:live-mesh -- ../misa-live` for four localized glasses projects. Misa uses 1,765 triangles for shoulder rolls, torso turns and heel raises. Every frame recomputes lighting and visibility. A 90-second warm-up in the full app averaged **48.73 FPS** on a stationary RG with at least 44 presentations per second.

[Integration and retest](examples/characters/misa-live/README.en.md) · [RG measurements](reports/rg-live-mesh.en.md) · [JSON](reports/rg-live-mesh.json)

## Misa 3DoF · Spatial frame cache

Run `npm run demo:spatial -- ../misa-spatial` to build four localized AIUI projects. The player reprojects locally rendered poses as you turn your head, even while the animation is paused. [Integration and limits](examples/dynamic/SPATIAL.md#english)

[RG results and device test plan](reports/rg-comparison.en.md) · [Per-second data](reports/rg-comparison.json) · [Real-time 3D without frame reuse](reports/rg-realtime.en.md) · [Showcase API](lib/showcase.js)

Coaching samples the latest view and disables pose lookahead if snapshots fail. Run `npm run demo:trajectory -- ../misa-replay` for a separate scripted test. Use `npm run demo:showcase -- ../mono-showcase` to compare direct and double-buffered presentation. Rings went from 19.92 to 53.86 FPS and the horse from 4.03 to 4.21 FPS. Measure each scene separately.

## Misa Live · On-device frame cache

[English guide](reports/dynamic.en.md) · [Offline demo](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live.html) · [English AIX](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live-en.aix) · [All downloads](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/dynamic-preview-1)

The glasses render Misa from the model and joint samples, then reuse the current motion's frames. The Chinese AIX is about 0.64 MB. On one RG, cached Jog averaged 59.48 displayed FPS over 60 seconds with recording off. Switching clips releases cached frames. The demo uses a fixed view. See [measurements and limits](reports/dynamic.en.md#rg-test).

Run `npm run demo:dynamic -- ../misa-cache` to create a browser demo and four AIUI projects in a new directory. For the [pre-rendered comparison](reports/motion.en.md), run `npm run demo:motion -- ../misa-preview`. Existing examples keep their default 40 FPS target.

![Misa · 4,062 triangles · Wave, jog and step jacks](examples/characters/misa-4062/Misa.png)

## Quick start

Download and extract the repository. Keep the directory structure intact.

| Goal | Where to start |
| --- | --- |
| Try the renderer offline | Open [recording.html](recording.html) for the four rings or [demo.html](demo.html) for the original horse scene in a local browser. |
| Add a running character | [Generate a preview and an AIUI project](#ai-skill) with Node.js 22 or 24. |
| Test on glasses | Open [recording.ink](recording.ink) in the AIUI single-page debugger. Follow the [recording guide](reports/recording.en.md). |
| Draw solid objects | Start with the [cube](examples/cube.js), then look at the [horse](examples/horse.js) and the [original benchmark](reports/horse-benchmark.en.md). |
| Control frame timing or simplify a mesh | See [frame pacing](lib/pacing.js) and [mesh reduction](lib/lod.js). |
| Choose a stage and quality profile | [Stage](examples/stage-lab/README.md) and [quality profiles](examples/stage-lab/QUALITY.md) are opt-in. Gym supports 1× and 2×. Eye-v3 and 360 use 1×. Stock remains the default. See [lighting and depth](examples/shading-lab/README.md). |

Use Node.js 22 or 24 at the repository root. Run `node check.mjs` offline to check the renderer without installing packages. Before the full suite, run `npm run setup:tests` on first use and after lockfile changes. It installs the Ink scene and Misa Live test dependencies from your npm cache or registry.

```sh
npm run setup:tests
npm test
npm run bench
```

Run `npm run test:rg-trace` to [replay RG page timings and test playback and caching](tools/rg-trace/README.en.md). You can also analyze your own trace offline without glasses or motion assets.

`createEyePlayback(ctx, wasm, {adaptive:true, reuse:true})` enables load feedback, exact color and depth reuse across the last two segments, and optional preheating. Compare the costs with `npm run bench:reuse`. Storing new poses can make misses slower. See the [API and fallback notes](tools/rg-trace/README.en.md).

After editing `lib/` or the examples used by the lab, run `npm run demo` and then `npm test`. Commit both regenerated files, `recording.html` and `recording.ink`. The build also syncs the embedded horse kernel in `demo.html`.

## Fixed-view playback and live 3D

For a repeating motion with fixed lighting and camera, [bakeSequence and SequencePlayer](lib/sequence.js) store up to 256 RGBA colours per clip and update changed pixels. Run `npm run bench:sequence` to verify every frame of the three horse views against live rendering. See the [RG measurements in Chinese](reports/sequence.md).

The [GLB and hybrid playback guide](reports/hybrid.en.md) covers the offline converter, adaptive keyframes, preloading and returning to live 3D when the camera moves. Install the converter's dependencies separately with `npm ci --ignore-scripts --prefix tools/glb`, then run `npm run test:glb`.

## Choosing a character style

For small figures, try rounded limbs, a clear silhouette and different brightness levels for the near and far sides. These images come from ordinary screen recordings on one pair of RG glasses. The figures below are **average frame rates presented by the AIUI layer during recording**.

| Misa · coach | Monkey · mascot | Space · guide | Tianyi · expressions |
| :---: | :---: | :---: | :---: |
| [![Misa lifting a knee](reports/rg-styles/misa.png)](reports/rg-styles/misa.png) | [![Monkey running in profile](reports/rg-styles/monkey.png)](reports/rg-styles/monkey.png) | [![Space helmet and antenna](reports/rg-styles/space.png)](reports/rg-styles/space.png) | [![Tianyi with side-parted hair](reports/rg-styles/tianyi.png)](reports/rg-styles/tianyi.png) |
| **59.53 FPS** | **59.53 FPS** | **59.70 FPS** | **59.30 FPS** |

Each original test showed one lightweight skeleton for 10 or 15 measured seconds. The lowest one-second count was 56. Meshes, voxels, groups and AR recording with a camera feed need their own tests. [Drawing techniques and measurements](reports/rg-style-guide.en.md) · [Per-second data](reports/rg-styles/results.json)

## AI Skill

Read the [English guide for this checkout](skills/aiui-mono3d/SKILL.en.md). The [Skills CLI](https://skills.sh/docs/cli) command below installs from the repository without pinning a release.

```sh
npx skills add EasonZhu1997/AIUI-Mono3D --skill aiui-mono3d
```

For a pinned release, ask Codex to use `$skill-installer` with the [v0.21.0 skill directory](https://github.com/EasonZhu1997/AIUI-Mono3D/tree/v0.21.0/skills/aiui-mono3d). This version includes four language guides and the scripts `create.mjs`, `fr.mjs` and `check-page.mjs`. Try this prompt after installation.

> Use $aiui-mono3d to make an offline preview of all four characters. Start with the monkey. Leave my existing project unchanged.

To run the generator directly, choose a new directory whose parent already exists.

```sh
node skills/aiui-mono3d/scripts/create.mjs ./mono3d-demo --style monkey
```

- Open `mono3d-demo/preview.html` to switch styles, pause, change the view or copy integration code.
- Preview `mono3d-demo/app` with the AIX CLI. Tap or press Enter to switch characters.
- Copy `mono3d-runner.js` and its `LICENSE` into your project. Call `createRunner(ctx, 'monkey')` once. Call `runner.draw(elapsedSeconds)` after the background and before the HUD. Use `runner.setStyle(name)` with `misa`, `monkey`, `space` or `tianyi`. All four share a running-in-place animation.

The generated browser and glasses examples target **40 FPS** by default. Append `--fps 60` to request 60 FPS. The generator accepts integers from 1 to 240. You can later edit `TARGET_FPS` in `app/pages/index/index.ink` and `preview.html`. When you embed the runner directly, your host controls timing. Measure again with your own UI and workload.

## Character models

[Download animated GLBs, view the source or try the offline previews](examples/characters/README.en.md). [Misa 4,062](examples/characters/misa-4062/) uses vertex colours and includes eight motions for front-facing coaching. The two models below use embedded textures.

| Model | Original colours | Monochrome | Animation |
| --- | --- | --- | --- |
| Misa V4 · 3,660 triangles | [Retro](examples/characters/misa-v4/Misa_Retro.glb) | [Green](examples/characters/misa-v4/Misa_Green.glb) | Jog, brisk walk, wave |
| Monkey V3 · 500 triangles | [Honey](examples/characters/monkey-v3/Honey.glb) | [Mint](examples/characters/monkey-v3/Mint.glb) | High-knee march |

The full Misa mesh with textures averaged 6.85 FPS on a standalone RG page and 6.78 FPS while recording. The monkey mesh still needs the same test. The lightweight Canvas characters above have a separate rendering path.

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

## Recording lab

Pause with **暂停** and switch between **原生线段** (96 line segments), **轻量网格** (1,536 triangles) and **精细网格** (6,144 triangles). Drag to rotate, double-click to recenter. **目标帧率** selects automatic pacing up to 40 FPS or a fixed 30 or 60 FPS.

Two RG runs with native strokes each submitted 298 frames in ten seconds. The middle eight seconds of the videos measured 29.80 and 30.05 FPS. Segment ordering uses midpoint depth. Look at intersections while paused. For close-ups, folds and thick surfaces, try triangles. [Recording protocol and limitations](reports/recording.en.md)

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

- `createTubes(capacity, focal)` allocates storage for line segments. Each frame, call `begin()`, then `path(xyz, matrix, width, light, closed)` for each path and finally `draw(ctx, shine)`. Use world units for width and positions, and a row-major 3 × 4 rigid transform. Segments crossing the 0.14 m near plane are skipped.
- `new FramePacer()` starts at 40 Hz and can step down to 30, 20, 15 or 10 Hz. Use `{rates:[30]}` for a fixed rate or `{rates:[60,40,30,20,15,10]}` to start at 60 Hz. For each successful `ready(nowMs)`, call `submit(costMs, poseId, warm)` once. Omit the pose ID during holds. Set `warm=false` while preparing motion data. Use `idleMs(nowMs, limitMs, reserveMs)` to budget small preparation tasks. Call `reset()` on re-entry. The host controls recording.
- `reducePatch(xyz, indices, targetFaces, {locked:[0,3]})` simplifies a small, rigid, single-material mesh offline. Use `sources` to copy original vertex attributes. The other outputs are triangle `indices` and the surviving `root` of each old vertex. Separate bones, materials and UV seams first. Lock important points. Inspect the silhouette and actual triangle count. The target is approximate and self-intersections are possible.
- With ffprobe on PATH, `node tools/video.mjs local.mp4 4 12` measures local video from second 4 up to, but excluding, second 12. Time starts at the first valid video timestamp.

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

For 3DoF, import `Headset` from [orientation.js](lib/orientation.js). Call `start()`, then poll `lock()` until the view stabilizes. Pass the matrix from `view()` to `paint(seconds, matrix)`. A null matrix selects the fixed view if sensor readings are missing or stale. After `recenter()`, lock again. Call `stop()` on exit. The eye position stays fixed.

## Using the rasterizer directly

Load a matched [Wasm kernel](assets/mono3d.wasm), [JS wrapper](lib/mono3d.js) and [matrix helpers](lib/matrix.js). Use `await asset.arrayBuffer()` and `loadMono3D(bytes, memory, scratch, out)`. The scene and kernel share fixed-size linear memory through `env.memory`. Keep it at a fixed size while drawing. See [check.mjs](check.mjs) for a tested layout.

1. Write four Float32 values per vertex, XYZ in metres followed by brightness from 0 to 255. The camera faces negative Z and Y points up. Use Uint16 indices. Validate local mesh bounds and offsets before rendering.
2. Call `begin(1)` or `begin(2)` once per frame to clear the buffers.
3. Call `draw(mesh, matrix, focal)` for each object. `vertices` and `indices` are byte offsets. `count` counts vertices, `length` counts indices and `solid` counts leading indices eligible for back-face culling. Set it to zero for open surfaces. Matrices are row-major 3 × 4. Focal length is in output pixels. Projection overwrites working vertices, so refill them before each draw.
4. `finish()` returns the number of lit pixels. Copy the shared RGBA view `pixels` to ImageData and present it. Black maps to transparency. Objects drawn in the same frame share a depth buffer.
5. For rotation around a fixed eye, use `offAxis` and `reproject` to cache a wider view. Redraw when the eye position, mesh, lighting or pose changes. The equestrian example renders a detailed view once head motion settles.

Use disjoint byte ranges. Align scratch, output and vertices to four bytes and indices to two. Both `length` and `solid` must be multiples of three with `0 ≤ solid ≤ length`. Use `length: 0` for projection only. The renderer checks ranges and projection parameters. At load time, check each index is below `count`, coordinates are finite and intensity is between 0 and 255. This avoids rescanning geometry every frame.

A triangle with a vertex closer than 0.14 m is discarded in full. The rasterizer handles projection, intensity and occlusion. The caller handles textures and lighting. Transparency sorting, physics, stereo and positional tracking are outside this core.

## Building the kernel

The [MoonBit source](moon/) uses the [Wasm linear memory backend](https://docs.moonbitlang.com/en/latest/toolchain/moon/package.html). The original toolchain used moon 0.1.20261207 and moonc v1.0.0-rc2. From the root in PowerShell, run the following.

```powershell
moon -C moon build --target wasm --release
node tools/kernel.mjs
npm run demo
npm run setup:tests
npm test
```

Use the packaged `assets/mono3d.wasm` with shared scene memory. Instantiating the intermediate build writes allocator metadata to bytes 10000–10023 and can distort the horse's tail. [The packaging helper](tools/kernel.mjs) removes the verified segment and stops on unknown data. When changing compilers, verify that the kernel still uses only caller-provided storage.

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

The optional showcase includes Steven’s [Canvas Boost 0.4.0](vendor/canvas-boost/canvas-boost.js) and its [MIT licence](vendor/canvas-boost/LICENSE). Misa Live Mesh also uses it for double buffering. The cached Misa player and trajectory test omit this module. Chuzhao3D was used for comparison and remains upstream.

Original code uses the [MIT licence](LICENSE). The [Black Stallion Horse](https://mint.gg/free-3d-models/black-stallion-horse) base mesh by Mint is [CC0](https://creativecommons.org/publicdomain/zero/1.0/). That designation applies only to the base mesh. Brand icons in the original demo are outside the code licence. The equestrian courses, application workflows, account settings and AIX builds are separate.

[Try a first contribution](CONTRIBUTING.en.md) · [Add a copy button to the lab](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/1) · [Report a performance issue](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/new?template=performance.md)
