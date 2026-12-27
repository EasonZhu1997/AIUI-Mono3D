<!-- mono3d-report {"date":"未记录","version":"Mono3D 0.14.0 / Canvas Boost 0.4.0","revision":"2d0c81a","device":"Rokid RG","host":"Android 12","clock":"SurfaceFlinger 去重呈现","conditions":"静置，原生与双缓冲开关，未录屏","summary":"双缓冲收益随场景和阶段变化","reproduced":"未复测","files":[]} -->

# How much does double buffering help when every frame renders a 3D mesh?

[简体中文](rg-realtime.md) · [English](rg-realtime.en.md) · [日本語](rg-realtime.ja.md) · [Français](rg-realtime.fr.md) · [JSON](rg-realtime.json)

**Read “vs off” for the effect of switching double buffering on within Canvas Boost.** The last column compares buffered output with Mono3D’s native Canvas path. Results change during a run. A peak window is a poor predictor of sustained performance.

| Scene | Native FPS | Off FPS | On FPS | On − off | vs off | vs native |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Horse | 4.01 | 3.93 | 4.18 | +0.26 | +6.5% | +4.2% |
| Misa Jog | 20.76 | 20.66 | 19.67 | -0.99 | -4.8% | -5.2% |
| Misa Open | 19.55 | 18.40 | 18.84 | +0.44 | +2.4% | -3.6% |

One stationary RG, Android 12, 480 × 352 single-green canvas, 60 Hz, no recording. Misa uses 4,062 triangles, 26 joints and a fixed camera. Each frame samples skeletal data by time, transforms the vertices and computes projection, lighting and depth. The 53,080-triangle horse uses 1× sampling and an oscillating camera. All modes render the mesh afresh without stored pose images, frame sequences or view reprojection. This comparison excludes the Chuzhao3D aircraft and material cache.

- Native uses one display callback, writes to the screen and flushes.
- Off (`direct`) and on (`buffered`) both use Canvas Boost. The latter alternates between two offscreen canvases with one frame pending. All buffered windows used `pattern` with zero fallbacks. Higher throughput alone cannot establish lower input latency.
- With buffering, horse deformation took about 80 ms per frame, projection and drawing 138 ms, and finishing 8 ms. Copying to the canvas took about 0.9 ms before final presentation. Mesh processing dominates. Runtime defaults are unchanged.

## Rotating the order

| Scene | Native FPS | Off FPS | On FPS | On − off | vs off | vs native |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Misa Jog · 1 | 24.37 | 24.14 | 19.83 | -4.31 | -17.9% | -18.6% |
| Misa Jog · 2 | 18.89 | 18.86 | 19.66 | +0.81 | +4.3% | +4.1% |
| Misa Jog · 3 | 19.03 | 18.98 | 19.53 | +0.54 | +2.9% | +2.6% |
| Misa Open · 1 | 24.07 | 20.81 | 18.85 | -1.96 | -9.4% | -21.7% |
| Misa Open · 2 | 17.21 | 17.13 | 18.82 | +1.69 | +9.9% | +9.3% |
| Misa Open · 3 | 17.36 | 17.26 | 18.86 | +1.60 | +9.3% | +8.6% |

In Jog round 1 the two off windows measured 29.70 and 18.59 FPS. Both on windows were near 20 FPS. Rounds 2 and 3 gained about 0.81 and 0.54 FPS respectively. The shift during round 1 can reverse the overall comparison, so the negative average alone does not establish that buffering caused the slowdown.

Misa ran for three consecutive 36-second rounds. Native, off and on correspond to 0, 1 and 2. The orders were `012210`, `120021` and `201102`. Each block restarted the animation clock. We measured [0.5, 5.5) seconds per block, two motion loops, for 30 seconds per mode. The horse used one `012210` round of 12-second blocks and the [3, 11) second window, covering two camera sweeps. All motion and camera updates used elapsed time.

ADB collected distinct actual present timestamps from SurfaceFlinger layer `#0`. FPS equals the number of intervals divided by the time between first and last presentation. Each mode uses the arithmetic mean of equal-length windows. Percentage changes use unrounded numbers. In JSON, `elapsedNs` measures the first-to-last interval, `per` lists one-second counts, and `fullBlock` fields cover entire blocks. Rendering and presentation may cross a window boundary. A single device cannot establish the cause of changing performance. Physical head turns were not tested.

Across rounds 2 and 3, Jog went from 18.92 to 19.59 FPS (+3.6%) and Open from 17.19 to 18.84 FPS (+9.6%). This subset describes the last 72 seconds of each run. The first table includes round 1.

## Longer blocks as a cross-check

| Scene | Native FPS | Off FPS | On FPS | On − off | vs off | vs native |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Misa Jog · I | 24.24 | 24.21 | 27.86 | +3.66 | +15.1% | +15.0% |
| Misa Open · I | 29.65 | 29.30 | 35.22 | +5.92 | +20.2% | +18.8% |
| Misa Jog · II | 23.96 | 25.60 | 35.87 | +10.27 | +40.1% | +49.7% |
| Misa Open · II | 20.63 | 18.39 | 19.61 | +1.22 | +6.6% | -4.9% |

These exploratory runs used [1, 11) seconds of each 12-second block. Run I interleaved a separate output kernel experiment. All blocks marked `other` in the JSON are excluded. Run II used the original kernel. In Jog II the second direct window fell from about 30 to 19 FPS after both buffered windows had finished. The apparent 40% gap includes this shift. Shorter rotating blocks reduce order effects.

## Reproduce

```sh
node tools/rg-realtime.mjs ../rg-jog Jog cycle
node tools/rg-realtime.mjs ../rg-open Open cycle
node tools/rg-realtime.mjs ../rg-horse Horse cycle
```

Use Node 22 or 24 with new output directories. Check and package the generated AIX projects with AIUI tools, then run each on the glasses. The `cycle` mode logs each block start with `RG3D`. Discard a run if `STOP` appears. To measure one mode, replace `cycle` with `native`, `direct` or `buffered` and run `node tools/rg.mjs 10` after settling. The public runner omits the original diagnostic per-stage timers. Match the scene, recording state and window duration between runs.

[Mono3D 0.14.0](https://github.com/EasonZhu1997/AIUI-Mono3D/tree/2d0c81ac01b3310b0d1cd4dae2ed66aa577cfbf1) · [Steven / AIUI Canvas Boost 0.4.0](https://github.com/1977744311/aiui-canvas-boost/tree/76f830555c98700fcc058bbcfd20c6c12b2ec24b)
