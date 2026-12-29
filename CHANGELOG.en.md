# Changelog

[简体中文](CHANGELOG.md) · **English** · [日本語](CHANGELOG.ja.md) · [Français](CHANGELOG.fr.md) · [Project overview](README.en.md)

## 0.21.0 · 2026-12-29

- The full Tai Chi Ink app can [restore a manual pause once](docs/PLAYBACK-RECOVERY.md) with the camera facing forward on cold start.
- The full Ink Gym can resume once with the [same version and catalog](docs/PLAYBACK-RECOVERY.md). Adaptive playback cancels misaligned warmups before a rate change. Optional [chunk handoff](docs/asset-handoff.md) and [mesh layer caching](examples/stage-mesh/MIXED.md) can add overhead during slow writes or continuous motion.
- If the cube cannot acquire its canvas, show the page again or press Enter to retry. [Three-axis replay](examples/interaction-lab/HEAD-REPLAY.md) covers dwell and manual switching. Direct rendering avoids duplicate submissions and defers clearing until upload preparation finishes. Tai Chi recreates invalidated upload buffers.
- Release builders can preserve [v0.16.1 app identities](docs/RELEASE.en.md) for matching profiles and languages. Regular builds keep independent identities. Check saved state after installation.
- 3DoF calibration and gaze dwell use fresh readings. Set `dwellConfirm:false` to aim and confirm manually. Manual controls remain available after tracking loss.
- [Compare submissions, pose changes and layer events](tools/rg-trace/SAME-WINDOW.md) over a common interval. Fixed seconds, a 10 ms grid and exact sliding windows are reported separately. Missing clock anchors and pose associations remain unknown.
- Disposing a scene now detaches the actor and input before the host can call back during unsubscription. Ink debug pages share repeated property names and still enforce the 128 KiB limit in UTF-8.
- Run `npm run setup:tests` before the first full suite. A new [compatibility check](docs/COMPATIBILITY.md) loads the released v0.16.1 Gym catalog and verifies the characters and every pose through both packaged and chunked reads.

## 0.20.0 · 2026-12-27

- Keep the development page beside its scripts and source map. Build a standalone file with `npm run preview:gym -- ../Misa-Gym.html`. The [timeline](tools/rg-trace/TIMELINE.md) shows costs per second. Run `npm run check:release` to check the build and API. Performance trends are reported separately.

## 0.19.0 · 2026-12-27

- [Interactive scenes](docs/INTERACTION.md) share 3DoF orientation, key and dwell handling. Use motion markers to change clips, then save and reload scene JSON in the offline demo. Gym retains fixed views and manual controls.

## 0.18.0 · 2026-12-27

- The [mesh stage](examples/stage-mesh/README.md) can batch actors in Wasm or prewarm a single actor variant. The [lighting example](examples/shading-lab/README.md) shares one depth buffer across meshes, lines and tubes. The 2× sample cache is opt-in. The existing stage and default lighting are unchanged.

## 0.17.0 · 2026-12-27

- Added opt-in foreground load limits and gradual recovery. `PlaybackMetrics` reports throttling separately from submissions and pose changes. Sampling and error accounting retain their existing definitions.
- Unified resource accounting, pressure handling and disposal. Eye can suspend unproductive cache writes and Gym can skip redundant uploads. See [performance and rollback](docs/PERFORMANCE.md).

## 0.16.1 · 2026-12-26

- Validate shared memory ranges, triangle counts and projection inputs before rendering. GLB cutouts now combine material, vertex and texture alpha.
- Fix backward motion on high refresh displays and sampling at loop boundaries. Discard callbacks from previous runs and recover from cache, sensor and canvas failures.
- Reuse encoded frames when the automatic keyframe plan already meets the seek limit. Add a frame comparison tool and check demo imports and kernels before replacing pages.

## 0.16.0 · 2026-12-25

- [Misa Gym](examples/characters/misa-gym/README.md) · Choose Tai Chi, boxing, jogging or jump rope. Switch outfits, orbit or pause. The offline viewer simulates head turns. The glasses project can use the orientation sensor.
- Playback follows elapsed time and counts submissions and pose changes separately. The gym runs offline and can verify optional motion chunks on demand. Open Classic demos to compare matching frames and inspect intersections. R2 remains the control. B is experimental. Frame rate and head tracking on glasses are unverified.

## 0.15.2 · 2026-12-24

- [Misa Songfeng · Tai Chi in 24 forms](index.html) · The horizontal green Tai Chi mark accompanies a new lead example. Songfeng V3 performs all 24 forms in an offline viewer, a glasses project and an animated GLB.
- All five existing AIX profiles remain available. The generator includes the revised English, Japanese and French labels. The web raster is 960 × 704 and the glasses raster is 480 × 352. [Source template](examples/characters/misa-taichi/README.md)
- Device performance for Songfeng is unmeasured. Historical results below belong to other examples.

## 0.15.1 · 2026-12-24

- Update the embedded horse renderer and guard shared memory during instantiation.
- Keep both Misa entry points. Add repeat-frame reuse, double buffering, the full-resolution eye-v3 R2 cache and occlusion masks. Compare B with R2 at the same zoom. B is off by default. Use a single agent ID for each generated project and AIX. [Rendering options and verification](examples/characters/RENDERING.md)

## 0.15.0 · 2026-12-22

- [Misa 360](examples/characters/misa-360/README.md) · Added the full-orbit Misa model with 1,000 triangles, an animated GLB, an offline viewer, a glasses demo in four languages and frame-by-frame checks.

- Added [npm installation and a Misa quick start](README.en.md), French documentation, and French source builds for the glasses and offline demos.

- Added [Misa Live Mesh](examples/characters/misa-live/README.en.md) in four languages and a paired mesh benchmark. [RG results](reports/rg-live-mesh.en.md) include presentation intervals, full warm-ups and isolated comparisons.

- Added [Misa 3DoF spatial caching](examples/dynamic/SPATIAL.md#english), a separate trajectory test and optional double buffering for showcases via Canvas Boost. Pose lookahead stops on snapshot failure. See [RG measurements and device test plan](reports/rg-comparison.en.md).
- Added [Misa Live on-device caching](reports/dynamic.en.md) and a [motion transition preview](reports/motion.en.md) with a 4,062-triangle model, eight motions, four languages and measurements.
- Added [GLB conversion and hybrid rendering](reports/hybrid.en.md) with adaptive keyframes, idle preloading and live camera control.
- Added optional fixed-view sequence playback with 256 colours, loop transitions, keyframe seeking and size limits. Includes a comparison demo and RG measurements.
- Fixed a 24-byte overwrite of shared scene memory at Wasm initialization. Packaging removes the unused allocator data, and tests compare memory before and after loading the kernel.

## 0.14.0 · 2026-12-19

- Improved triangle scanning and depth testing. At 1× the rasterizer writes RGBA directly. Updated the JS wrapper, Wasm kernel and offline examples together.
- The JS API is unchanged. Direct Wasm callers must pass `out` as the third argument to `begin`. Reordering floating-point operations can slightly change brightness at individual pixels compared with 0.13.0.
- Added [RG triangle budgets](README.en.md#how-many-triangles-fit-on-rg), device measurements and the limits of sustained testing.

## 0.13.0 · 2026-12-18

- Added native Canvas projection for 3D segments with stable ordering at equal depths, rejection behind the camera and optional highlights. Useful for rings, tracks, skeletons and small mechanical details. Triangle depth testing remains available.
- Added an offline edge-collapse tool for small meshes that retains existing vertices and lets you lock key points.
- Added frame pacing, an idle-time budget, repeated-pose detection and a local video timestamp analyser.
- Added the offline four-ring lab, a single AIUI page, measurement instructions, automated tests and [contribution guidelines](CONTRIBUTING.en.md). Kept the original horse demo and [0.12.0 report](reports/horse-benchmark.en.md).
- The changes in 0.13.0 were in JavaScript. The triangle kernel and MoonBit project retained their 0.12.0 version and API.

## 0.12.0

First standalone package with a monochrome green software rasterizer, head rotation around a fixed eye, two sampling modes, a cube example, a horse demo and local benchmarks.
