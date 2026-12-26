<!-- mono3d-report {"date":"2026-12-20","version":"Misa Live 0.3.1","revision":"未记录","device":"Rokid RG","host":"Ink 0.22.0-rc.20261217151341","clock":"SurfaceFlinger 去重呈现","conditions":"480×352，未录屏","summary":"快跑 60 秒平均 59.48 FPS","reproduced":"未复测","files":[]} -->

# Misa Live · On-device frame cache

[简体中文](dynamic.md) · [English](dynamic.en.md) · [日本語](dynamic.ja.md) · [Français](dynamic.fr.md) · [GitHub Release](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/dynamic-preview-1)

[Offline demo](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live.html) · [English AIX](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/dynamic-preview-1/Mono3D-Misa-Live-en.aix) · [RG measurements](dynamic-rg.json)

## Watch the cache fill

1. Save the HTML file and open it locally. Choose English. On Jog, wait for 150 / 150. Playback continues while the 3D render count stays at 150.
2. Choose **Release cache and render live**. The byte count drops to zero and the render count rises again. This calls the player's pressure handler. Enabling caching again creates a new player.
3. Use the arrow keys to switch and Space to pause or resume. On the glasses, swipe to switch and tap to pause or resume. The browser reports local draws per second. The measurements below come from the glasses.

## Download and memory

The code, [Misa and eight motions](../examples/characters/misa-4062/) use the [MIT license](../LICENSE). The mesh has 4,062 triangles and 26 joints. Its back is incomplete. The Chinese AIX went from 11,586,246 bytes in the [pre-rendered preview](motion.en.md) to 643,557 bytes, a **94.4%** reduction. The UI and scheduler also differ. This comparison measures package size only.

- The AIX contains the renderer, 123,800 bytes of raw geometry and 847,800 bytes of raw joint and expression samples before packaging. The model asset wraps `poses.bin` in a Wasm custom section with a 16-byte header. It contains no functions or rendered images.
- The glasses compute projection, lighting and depth. The cache skips transparent blocks at both ends of each row and keeps 8-bit palette indices. Each pose is independently readable. All 1,350 indexed and RGBA outputs match the reference renderer pixel for pixel.
- Start at a target of 40 FPS. Select poses by elapsed time. A cache hit lets the renderer prepare one missing pose. Once the full loop is ready, the target rises in steps towards 60 FPS as load permits. Filling typically takes more than one loop. Switching clips, hiding or closing the page drops the cache.
- Frame payloads use 2.95–6.08 MB per clip. The default 8 MiB budget excludes the 2.625 MiB Wasm memory, JS metadata, canvas and host. The player checks the worst-case size before caching. An oversized clip runs live.
- Failed frame allocation or `pressure()` drops references and leaves caching disabled for this player. The host controls reclamation. An earlier RG prototype kept playing after injected allocation failure and direct pressure calls. The tested runtime did not expose `wx.onMemoryWarning`. Sending RUNNING_LOW to the Android host produced no observed page callback. We did not exhaust system memory. A warning before process termination is not guaranteed.

## RG test

One RG, 2026-12-20, Ink 0.22.0-rc.20261217151341, 480 × 352, screen recording off. We deduplicated actual present timestamps for the foreground SurfaceFlinger layer and divided the number of intervals by the time between the first and last. The Chinese Jog trial presented 3,569 frames in a 60-second window starting seven seconds into observation. Average **59.48 FPS**, lowest one-second count 56, P95 interval 16.67 ms, longest 66.67 ms, 24 intervals over 25 ms.

| AIX | Motions | Initial FPS | Final FPS |
| --- | --- | ---: | ---: |
| Chinese | All eight, then back to Jog | 38.06–39.70 | 58.80–60.00 |
| English | Jog and Step jacks | 38.35–38.96 | 58.80–59.60 |
| Japanese | Jog and Step jacks | 38.06–39.40 | 59.20–59.40 |

Initial windows ran from 0.25 to 2.5 seconds after observation began, extending to 5 seconds for Cool down. Final windows ran from 5.2 to 0.2 seconds before each segment ended. These short trials cannot establish a language effect. During one earlier prototype sweep, some initial windows fell to about 20 FPS. The cause is unresolved. These results cover one fixed-view demo. AR capture, prolonged battery use and thermal limits were not tested.

## Use your own renderer

Use Node 22 or 24 from the repository root. Choose a new output directory.

```sh
npm run test:dynamic
npm run demo:dynamic -- ../misa-live
aix check ../misa-live/en
aix pack ../misa-live/en -o ../misa-en.aix
```

For just the English project run `node tools/dynamic.mjs ../misa-en en`. The kernel ships with the repo. See [optional rebuild steps](../examples/dynamic/).

Supply a canvas context `ctx` and a synchronous `renderRGBA(clipIndex, poseIndex)` returning a 104 × 260 RGBA `Uint8Array`. The example below budgets 16 MiB for raw frames. The [Misa adapter](../examples/dynamic/player.js) uses compact rows and the default budget.

```js
import { createDynamicPlayer } from './lib/dynamic.js'

const player = createDynamicPlayer({
  clips: [{ count: 150, fps: 60, maxBytes: 104 * 260 * 4 }],
  limit: 16 * 1024 * 1024,
  clock: () => performance.now(),
  request: fn => requestAnimationFrame(fn),
  cancel: id => cancelAnimationFrame(id),
  open(clip, index) {
    const image = ctx.createImageData(104, 260)
    return {
      render(i) { return renderRGBA(index, i) },
      present(bytes) {
        image.data.set(bytes)
        ctx.putImageData(image, 189, 31)
        if (ctx.flush) ctx.flush()
      }
    }
  }
})
player.show()
```

[createDynamicPlayer](../lib/dynamic.js) owns one playback loop. Set each clip's pose `count`, maximum per-frame `maxBytes` and source `fps` (default 60). The renderer may reuse its scratch space. Treat the view passed to `present(bytes, i, fresh)` as borrowed and read-only. Optional `change(i, prev)` scores motion so quieter samples can start the ramp. Use `close()` for adapter cleanup.

Control playback with `select(index)`, `move(±1)` and `toggle()`. Wire `show()`, `hide()` and `dispose()` to page lifecycle events and `pressure()` to memory signals. Read hits, draws and bytes with `stats()`. Call `invalidate()` when the fixed camera or lights change. Use the [spatial cache](../examples/dynamic/SPATIAL.md#english) for head rotation about a fixed eye. Render again for translation or changes in occlusion. If your host owns the draw loop, use [PoseCache](../lib/pose-cache.js) directly with `start(count,maxBytes)`, `get(i)`, `put(i,bytes)` and `reset()`.
