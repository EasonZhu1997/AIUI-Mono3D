<!-- mono3d-report {"date":"2026-12-21","version":"Canvas Boost 0.4.0，应用版本未记录","revision":"未记录","device":"Rokid RG","host":"未记录","clock":"SurfaceFlinger 去重呈现","conditions":"静置 90 秒，语音开启，未录屏","summary":"平均 48.73 FPS，6 次间隔超过 35 ms","reproduced":"未复测","files":[]} -->

# Misa Live Mesh on RG glasses

[简体中文](rg-live-mesh.md) · [English](rg-live-mesh.en.md) · [日本語](rg-live-mesh.ja.md) · [Français](rg-live-mesh.fr.md) · [JSON](rg-live-mesh.json)

On 2026-12-21, a stationary pair of Rokid RG glasses ran a 90-second warm-up with orientation sensing and voice guidance enabled. The optimized run averaged **48.73 FPS** and recorded at least **44 presentations** in each of the 90 bins. Six intervals exceeded 35 ms, with a maximum of 50 ms. Physical head turns and prolonged wear remain untested.

![Presentations per second over 90 s. Green shows the optimized run, orange the baseline and the dashed line marks 40 FPS.](rg-live-mesh.svg)

## Complete warm-up

| Warm-up | Mean FPS | Min per second | P95 ms | Max ms | Gaps over 35 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Baseline | 20.69 | 19 | 66.67 | 116.67 | 1172 |
| Optimized | 48.73 | 44 | 33.33 | 50.00 | 6 |
| Three screenshots | 48.70 | 43 | 33.33 | 50.00 | 5 |

| Exercise | Baseline FPS | Optimized FPS | With screenshots FPS |
| --- | ---: | ---: | ---: |
| Shoulder rolls | 22.12 | 48.69 | 48.73 |
| Torso turns | 20.01 | 49.53 | 49.49 |
| Heel raises | 19.97 | 47.95 | 47.89 |

Both builds rendered fresh 3D geometry every frame. The baseline used 2,122 triangles and timer-driven presentation. The update used 1,765 triangles plus a 48-triangle support rail for heel raises. It grouped joints that move together, processed two adjacent pixels per scanline iteration and used [Canvas Boost](../vendor/canvas-boost/) double buffering. The buffers pass adjacent frames to the display. Every motion cycle is rendered again. The **135.5%** gain covers all changes together. This comparison cannot isolate the effect of any one change.

The instrumented application ran at 480 × 352 on a 60 Hz display. All three runs had screen recording disabled. The repeat captured one ADB screenshot per exercise. The [public demo](../examples/characters/misa-live/README.en.md) uses the same warm-up WASM with a simpler interface and no narration. These tables describe the full application.

## Changing only the mesh

| Isolated clip | 4,062 triangles FPS | 1,765 triangles FPS | Gain | Pose + projection ms/frame | Raster ms/frame |
| --- | ---: | ---: | ---: | ---: | ---: |
| Jog | 36.34 | 48.39 | +33.1% | 4.47 → 2.30 | 18.75 → 14.02 |
| Open | 36.03 | 48.19 | +33.7% | 4.47 → 2.29 | 18.84 → 14.00 |

Projection, pose data, lighting, rasterizer and double buffering were held constant. Both variants used the full 26-joint animation, without the warm-up UI or rail. The order was original Jog, compact Jog, compact Open and original Open, then the reverse order. Each 9-second block contributed the middle 7 seconds. The table averages two windows per condition and computes gains before rounding. Pose time includes joint unpacking, projection and lighting. Raster time includes buffer clearing and depth testing. No adjacent motion samples repeated in any of the eight blocks.

## Verify and repeat

ADB sampled the actual present timestamps of SurfaceFlinger layer `#0`. Invalid and duplicate values were discarded. FPS is the number of presentations minus one, divided by the elapsed seconds between first and last presentations. The full run spans the first exercise marker through completion, excluding calibration and the heart-rate screen. The final bin of 90 absorbs the small difference between the end marker and 90 seconds. Exercise rows use 30 seconds from each start marker, so the windows can overlap or omit a boundary frame.

The [JSON](rg-live-mesh.json) stores relative first presentation time and subsequent intervals as `firstNs` and `intervalsNs`. The `per` array gives counts per second. The `drawn` and `submitted` counts cover each full 9-second block. Run `node --test tools/live-mesh.test.mjs` at the repository root to verify the numbers. See the [standalone mesh comparison](../examples/characters/misa-live/README.en.md#mesh-comparison) and the separate [presentation-mode benchmark](rg-realtime.en.md).
