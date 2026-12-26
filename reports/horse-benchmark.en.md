<!-- mono3d-report {"date":"未记录","version":"马术大师 0.12.0","revision":"未记录","device":"i9-13900K / 模拟器","host":"Node 26.13.1 / Ink 0.22.0","clock":"桌面绘制与画布流采样","conditions":"四视角，模拟器注入转头","summary":"内核计时与整包转头需分别复测","reproduced":"未复测","files":[]} -->

# Original horse benchmark · Equestrian app v0.12.0

[简体中文](单绿3D引擎实测.md) · **English** · [日本語](horse-benchmark.ja.md) · [Français](horse-benchmark.fr.md) · [Back to Mono3D](../README.en.md)

This historical test covered desktop rendering and a simulator. The [MoonBit](https://www.moonbitlang.com/) kernel compiled to WebAssembly. During head rotation the scene reused visible surfaces from a fixed eye and rendered a detailed view once the head settled. Lessons, camera, heart rate and menu behaviour stayed unchanged.

At 2× sampling the median time fell from 6.013 to 4.387 ms, a reduction of 27.0%. Both the algorithm and implementation language changed. The glasses build used 1× sampling and still required device validation.

## Time per frame

On an i9-13900K with Node.js v26.13.1, each view had 12 warm-up frames. Three paths then alternated for 72 frames each. Each path contributed 288 frames across four views. Motion timing, vertices, camera, light and resolution matched. Times in milliseconds cover pose, projection, visibility, depth and colour output. Ink, composition, sensors and optical latency were excluded.

| View | Prototype 2× | MoonBit 2× | MoonBit 1× |
| --- | ---: | ---: | ---: |
| Full body | 5.677 | 3.988 | 2.340 |
| Shoulder | 7.311 | 5.143 | 2.868 |
| Head | 6.848 | 5.011 | 2.665 |
| Hoof | 3.257 | 2.386 | 1.716 |
| Overall median | 6.013 | 4.387 | 2.470 |
| Overall P95 | 8.311 | 5.934 | 3.242 |

At 2×, four samples from a 960 × 704 grid form each output pixel. On 48 matched frames the test compared brightness over the union of lit pixels and measured silhouette overlap above 99.99% in every view. Fine lines and edges show more aliasing at 1×. [Per-view data](单绿3D引擎.json)

## Full application in the simulator

The offline Ink 0.22.0 simulator received small rotations about three axes for roughly 6.3 seconds at the shoulder view. An asynchronous browser canvas stream compared the green channel between adjacent 480 × 352 frames. The sample excluded alignment, distance changes and the detailed redraw after settling.

| Preview | Seconds | Changed frames | Changes per second |
| --- | ---: | ---: | ---: |
| Default glasses package | 6.294 | 190 | 30.19 |
| Desktop 60 FPS target | 6.289 | 192 | 30.53 |

Both views stopped changing during approximately 1.5 seconds at rest after text faded. Synchronous readback added load and measured 25.41 and 28.21 changes per second. Timing, environment and sensor event rates affect these numbers. [Asynchronous samples](沉浸转头实测.json) · [Synchronous comparison](沉浸转头同步取样.json)

## Size and scope

- The original rasterizer was 2,905 bytes, excluding JavaScript, pose handling, models, motion decoding and the AIUI runtime.
- The horse had 27,458 vertices and 53,080 triangles. The closed body supported back-face culling. The mane and eyelashes used two-sided surfaces. Unpacked geometry occupied 593,076 bytes.
- At 480 × 352 the depth and intensity buffers totalled 844,800 bytes and RGBA used 675,840 bytes. Shared Wasm memory was 4,587,520 bytes including the scene, lesson cache and rendering area. JS, Canvas and host allocations were separate.
- The AIX was 1,897,587 bytes. The embedded horse viewer used no network assets, camera, location or heart-rate readings. Speech still relied on system services. The team compared 719 original lesson frames and 2,071 high-rate desktop frames before and after encoding.
- The 3DoF view rotates around a fixed eye. The projection treated [Rokid’s nominal 30° field of view](https://glasses.rokid.com/profile) as diagonal and used a virtual eye height of 1.616 m. Apparent size, ambient contrast and motion latency had yet to be calibrated on glasses. Stand still in a clear area to view the scene.

## Repeat locally

Run `node bench.mjs` from the root to time both sampling modes of the current kernel with the same horse and views. Reproducing the old baseline and full-app turning measurements requires the original application and simulator.
