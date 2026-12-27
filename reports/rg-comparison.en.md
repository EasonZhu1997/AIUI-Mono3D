<!-- mono3d-report {"date":"未记录","version":"基线 7533421 / Canvas Boost 0.4.0","revision":"7533421","device":"Rokid RG","host":"Android 12","clock":"SurfaceFlinger 去重呈现","conditions":"静置，合成转头，未录屏","summary":"跟练优先更新视角，真人转头待验证","reproduced":"未复测","files":[]} -->

# RG results and device test plan

[简体中文](rg-comparison.md) · [English](rg-comparison.en.md) · [日本語](rg-comparison.ja.md) · [Français](rg-comparison.fr.md) · [JSON](rg-comparison.json) · [Real-time 3D without frame reuse](rg-realtime.en.md) · [PR #10](https://github.com/EasonZhu1997/AIUI-Mono3D/pull/10)

**Sample the latest view for coaching. Choose presentation per scene for a showcase.** One stationary RG on Android 12, 480 × 352 monochrome green, 60 Hz, recording off. All turns below were scripted. Wearer drift, jitter and optical latency still need testing.

## Integration checks on the glasses

| Scene | Direct FPS | Double-buffered FPS | Lowest 1 s, direct → buffered | Default |
| --- | ---: | ---: | ---: | --- |
| Four Canvas rings, 48 segments each, highlights on | 19.92 | 53.86 | 16 → 52 | Buffered |
| Full horse, real-time Wasm rasterization at 1× | 4.03 | 4.21 | 4 → 4 | Direct |

Separate diagnostic builds ran direct, buffered, buffered, direct. Each 12-second block restarted the same animation clock. We measured seconds 3–11. Gaps over 25 ms fell from 294 to 98 for the rings. At about 4 FPS the horse remains a stress test. It is too slow for coaching. Neither test fell back.

| Misa trajectory, 60 s each after warm-up | Presents | FPS | Lowest 1 s | P95 / P99 gap | Over 25 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Jog | 3,546 | 59.10 | 56 | 16.67 / 33.33 ms | 51 |
| Step jacks | 3,532 | 58.87 | 54 | 16.67 / 33.33 ms | 59 |

The [ADB sampler](../tools/rg.mjs) measured two diagnostics with a start marker and a selected initial motion. Both peaked at about 50 ms between frames. Neither sustained an uninterrupted 60 FPS.

## Evidence for the defaults

[Mono3D 7533421](https://github.com/EasonZhu1997/AIUI-Mono3D/commit/753342166ea6c6984e6befb873d1bd31e2709adf) · [Canvas Boost 0.4.0](https://github.com/1977744311/aiui-canvas-boost/tree/76f830555c98700fcc058bbcfd20c6c12b2ec24b) · [Chuzhao3D 0.6.0](https://github.com/1977744311/aiui-chuzhao3d/tree/b5a9b8b8c773299a75066afad72489e39daaac61)

These earlier comparisons cover 28 windows, 304 seconds and 14,625 presents. Misa has 4,062 triangles and 26 joints. The step-jack test projected a 200 × 256 crop in tiles during turns with the pose cache full.

| Mono3D step jacks | FPS | Lowest 1 s | Over 25 ms |
| --- | ---: | ---: | ---: |
| Separate reads per tile | 45.77 | 39 | 312 |
| Shared local snapshot only | 58.04 | 56 | 45 |
| Next pose only | 38.93 | 30 | 331 |
| Snapshot and lookahead | 58.37 | 56 | 36 |

Together the changes raised FPS by 27.5% and cut long gaps by 88.5%. Most of the gain came from the snapshot. The integrated layer releases its spare and stops lookahead if snapshots are missing or fail. Only the earlier diagnostic forced lookahead alone.

| Local caching with different display drivers | Jog FPS | Submit P50 / P95, ms | Step jacks FPS | Submit P50 / P95, ms |
| --- | ---: | ---: | ---: | ---: |
| Mono3D | 59.08 | 1.44 / 1.84 | 58.71 | 1.48 / 2.36 |
| Boost direct | 59.00 | 1.49 / 1.95 | 48.78 | 5.19 / 6.16 |
| Boost full-screen double buffer | 59.42 | 20.54 / 22.60 | 58.96 | 26.83 / 31.53 |

Timing starts just before reading the view and ends when screen `flush()` returns for that frame. Both Boost adapters recreate the target’s snapshot. Measurements include this integration cost. Against Mono3D, full-screen buffering added 0.33 and 0.25 FPS while median submission time grew by 19.10 and 25.35 ms. Differences use unrounded data. Small FPS changes may be noise.

| Steven’s flight example | Direct | Buffered |
| --- | ---: | ---: |
| Material cache off | 12.53 FPS | 34.20 FPS |
| Material cache on | 15.16 FPS | 34.58 FPS |

Chuzhao3D drew the same 57 parts with Wasm, depth visibility, gloss and a four-second orbit. Canvas Boost scheduled both modes. Buffered runs used `pattern` and none of the eight blocks fell back. A separate audit counted 2,355 direct and 5,001 buffered atlas draws with caching enabled and zero with it disabled. Audit frames are excluded. These results apply to the aircraft only.

## Integration

The [Misa spatial layer](../examples/dynamic/SPATIAL.md#english) reads the current view every display tick without queuing the screen. Use a separate canvas for the [showcase](../lib/showcase.js) below, intended for a scripted scene.

```js
import { createShowcase } from './lib/showcase.js'

const display = createShowcase(ctx, (target, seconds) => {
  paintModel(target, seconds)
}, { buffered: true })

display.show()
```

Provide a synchronous `paintModel` that paints a complete frame on the supplied target. The display handles clearing, scheduling and submission. Give it sole ownership of the canvas. Call `invalidate()` after a view change to draw directly on the next tick. Use `setBuffered(false)` for comparison and `stats()` to inspect the active mode. Two RGBA buffers use about 1.29 MiB plus host storage. Call `hide()`, `pressure()` and `dispose()` on hiding, memory warnings and unload respectively. Memory warnings force direct mode for the remaining lifetime of that instance. Thanks to Steven. Only the showcase bundles [Canvas Boost with its MIT licence](../vendor/canvas-boost/). Chuzhao3D remains upstream.

<a id="protocol"></a>
## Device test plan

Use Node.js 22 or 24, AIX CLI and ADB at the repository root with one idle development device connected. Choose fresh directories. These commands build the English replay package. Substitute `misa-spatial` or `mono-showcase` for the other projects and `zh`, `ja` or `fr` for other languages.

```sh
npm run demo:spatial -- ../misa-spatial
npm run demo:trajectory -- ../misa-replay
npm run demo:showcase -- ../mono-showcase
aix check ../misa-replay/en
aix pack ../misa-replay/en -o ../misa-replay-en.aix
```

**For a local build, stop after packing.** AIX CLI 1.0.0 reported `Phone upload: dispatched` on `install`. Cloud indexing was unverified. Uninstalling may also dispatch a remote removal. Obtain separate permission for each operation. For the launch below, set `ANDROID_SERIAL` to an authorized, idle pair of test glasses and match the installed test package’s ID, version and SHA-256 against the local archive first. `launch-page` opens the installed page without updating its code.

```sh
: "${ANDROID_SERIAL:?ANDROID_SERIAL}"
export ANDROID_SERIAL
aix launch-page ../misa-replay-en.aix pages/index/index -s "$ANDROID_SERIAL"
```

Confirm the foreground layer. Start sampling when “Replay” appears and use a new file for each run.

```sh
adb -s "${ANDROID_SERIAL:?ANDROID_SERIAL}" shell dumpsys SurfaceFlinger --list
node tools/rg.mjs 60 "#0" > jog-1.json
```

1. **Static and cold.** Point the spatial build at a fixed marker. Record time to first frame, tracking lock and smooth playback separately. Observe 30 s of static tracking and count dropouts. For pixel drift, pause the motion and use a fixed through-lens camera to compare mean actor position relative to the marker over the first and last second. A paused scene may stop submitting frames.
2. **Trajectory.** The separate test warms up for 12 s. Each 6 s cycle contains two turns with yaw amplitudes of 7° / 10.4°, pitch 1.1° / 2.4° and roll 3.5° / 6°. Each turn lasts 2.5 s followed by 0.5 s at centre. Run Jog and Step jacks for 60 s each, three times. Wait at least 12 s after switching.
3. **Showcase.** Start on rings and swipe through the full horse, shoulder and head. Tap to change presentation. Check the active mode at top right. With one scene fixed, sample direct, buffered, buffered, direct for 30 s each, waiting 3 s after a switch. Log fallbacks separately. Keep these runs separate from the short comparison above.
4. **Wearer.** In the spatial build, calibrate straight ahead and pause. Keep the eye point steady. Hold still for 10 s, turn slowly left and right for 10 s, then nod gently and return to centre over 10 s. Check return offset, jitter, trailing and tracking loss. Repeat with motion resumed. Optical latency needs synchronized external high-speed footage.
5. **Regression criteria.** Exercise pause, rapid motion changes, hide and resume. Check for stale flashes, duplicate loops and crashes. Use `npm test` for snapshot failure and memory fallback. Suggested initial coaching targets for each of three runs are mean FPS ≥ 58, lowest second ≥ 50 and less than 5% of intervals over 25 ms. Flag visible recurring drift or jitter independently. Record firmware, build, temperature and recording state. Test standard capture, camera mixing and recording off separately.

### Measurement

Deduplicate the second column of SurfaceFlinger latency output. FPS equals the number of intervals divided by elapsed time from first to last present. The read-only sampler checks focus, refresh period and overlapping samples. Divide gaps over 25 ms by the total interval count. Presents can contain repeated content. Original comparisons ran forward and reverse once each, measuring seconds 2–14 of 15 for Misa and 3–11 of 12 for Flight. Average the two FPS and submission percentiles, sum long-gap counts and take the worst minimum and peak. See the [per-window and per-second data](rg-comparison.json).
