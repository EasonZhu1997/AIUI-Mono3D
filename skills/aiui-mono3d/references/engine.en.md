# Mono3D · Drawing and host integration

[简体中文](engine.md) · **English** · [日本語](engine.ja.md) · [Français](engine.fr.md) · [Skill](../SKILL.en.md)

The character ships with the skill. Cube, Gym and Stage use a local checkout. Keep paths, the MIT license and asset notices together. Check [exports and migration](../../../docs/INTEGRATION.en.md) before mixing sources.

## Existing pages

- Run `node "<skill>/scripts/check-page.mjs" ./page.html` on an HTML or Ink file. Add the canvas id if there are several. This reads literal tags without running the page. For `scale: null` check the pixel dimensions at runtime. Verify lifecycle handling separately.
- Put the [still layer](pages.md#static) beside `mono3d-runner.js`. Create `const draw = mountStill(ctx)` once and call `draw()` after the background. For [Ink](pages.md#ink), copy the runner to `lib/` and merge the callbacks into the existing page. That example owns its canvas. On a shared canvas the host clears and submits.
- The other ESM examples resolve paths from the repository root. For [Cube](pages.md#cube), pass the bytes of `assets/mono3d.wasm` to `const cube = mountCube(ctx, bytes, 'simulate')`. Retain the handle and dispose it if `await cube.ready` rejects. Call `cube.show()` when visible, then try `cube.simulate([0,0,0,1])`. Call `cube.draw(elapsedMs)` in the existing loop. It replaces the frame, so draw the HUD last. Use `hide()` when hidden and `dispose()` on unload, even during initialization.
- For [Gym](pages.md#gym), use `const player = mountCoach(ctx, {meta, read, onChange, onError})`. The generated Ink page supplies `meta: catalog` and `read: id => assets[id].arrayBuffer()`. Choose this adapter at startup or retain `createGym` for the original menu. The player owns its clock. Wire `await player.show()`, `await player.hide()` and `await player.dispose()` to the page. Handle rejected promises and error states from `onChange`.
- `SceneCamera` defaults to `fixed`. Use `head` only with permission or `simulate` on desktop. Track rotation in place. Call `recenter()` for drift. Keep fixed view and keys when orientation is unavailable. `GazeController` uses head direction. Start the coach with `mode: 'simulate'` and call `player.simulate([0,0,0,1])` for a central dwell. In fixed view use `player.dispatch('tap', {x:240,y:176})` to pause. Call `player.setPaused(false)` to resume. For a menu or two coaches choose [Stage](pages.md#stage), for example `mountStage(ctx, {meta, read, menu: false})`.

## Lines, depth and timing

- `tubeOrbit(ctx, 24)` from `examples/tubes.js` returns a painter that clears the canvas. Paint the rings first. With `createTubes(capacity)`, use `begin()`, `path(xyz, matrix, width, light, closed)` and `draw(ctx, shine)`. Count the closing segment. Midpoint sorting is approximate.
- Canvas shades by rank by default, so adding or removing segments can change the brightness of others. The rings use `createTubes(capacity, focal, {lightRange: [4, 4.9]})` to fix the near and far distances in meters. Only midpoint depth and `light` then determine each stroke’s base color.
- `await bindCube(ctx, bytes, 1)` returns a painter taking seconds and an optional 3 × 4 camera matrix. The sample uses 2× internal sampling and the same 480 × 352 output. For an existing `Headset` call `start()`, wait for a stable `lock()`, then call `view()` per update and `stop()` when leaving. A null view selects the fixed camera.
- `new FramePacer()` starts at 40 Hz. Pair `ready(nowMs)` with `submit(costMs)` for each accepted update. Separate submission cadence, screen presentation and recording. With ffprobe installed, `node tools/video.mjs local.mp4 4 12` inspects the recording from 4 s up to 12 s. Check for repeated poses separately.
