<!-- mono3d-report {"date":"2026-12-18","version":"未记录","revision":"未记录","device":"Rokid RG","host":"未记录","clock":"应用提交与视频时间戳","conditions":"系统录屏 4 Mbps，四环陀螺","summary":"96 段描边约 29.8 次绘制/秒，遮挡有差异","reproduced":"未复测","files":[]} -->

# Choosing a renderer for screen recording

[简体中文](录屏与帧率.md) · **English** · [日本語](recording.ja.md) · [Français](recording.fr.md) · [Back to the lab](../README.en.md#recording-lab)

18 December 2026 · One Rokid RG device · Four spinning rings · Ordinary screen recording

## What changes on screen?

The rings share motion and camera settings. The first comparison reduces the triangle count while still rasterizing and submitting a full canvas. The second one projects the centreline of each ring, scales its width by depth and uses native Canvas strokes. The strokes have sharper corners, fewer highlights and different occlusion at crossings. Pause the [offline lab](../recording.html) to compare them.

These are historical results from the original test. All costs and gaps are in milliseconds.

| Run | Workload | Draw FPS | Median cost | P95 cost | Video FPS | P95 video gap |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Mesh 1 | 6,144 triangles | 6.0 | 157.87 | 175.07 | 18.57 | 92.37 |
| Mesh 2 | 1,536 triangles | 7.3 | 125.75 | 147.25 | 18.90 | 100.45 |
| Mesh 3 | 1,536 triangles | 7.3 | 125.38 | 151.08 | 19.96 | 99.83 |
| Mesh 4 | 6,144 triangles | 6.1 | 152.02 | 172.78 | 18.57 | 96.09 |
| Strokes 1 | 1,536 triangles | 7.5 | 125.36 | 133.10 | 20.70 | 100.32 |
| Strokes 2 | 96 segments | 29.8 | 10.61 | 11.55 | 29.80 | 47.91 |
| Strokes 3 | 96 segments | 29.8 | 10.54 | 11.58 | 30.05 | 47.87 |
| Strokes 4 | 1,536 triangles | 7.5 | 123.56 | 137.21 | 20.87 | 97.37 |

[Raw measurements](rg-recording.json) include sample counts and maximum gaps. The system may encode about 20 frames a second while the app redraws the model only seven times. Check how often the pose changes, too.

## Reproduce the test

1. Open [recording.ink](../recording.ink) in the single-page debugger. The host needs Canvas 2D, WebAssembly, `requestAnimationFrame` and shared linear memory. The page leaves the camera off. Record with the system recorder or use the commands below with one test device attached.
2. The default `pathTest=true` runs light mesh, strokes, strokes, light mesh. To compare meshes, change it to `false` in the [template](../examples/replay.ink.in) and run `npm run demo`. Each run lasts 10 seconds at a fixed 30 Hz target. Rotation follows elapsed time.
3. Start recording at `MONO3D ready`. The page waits three seconds before drawing. After all four runs, read the `MONO3D` logs. Divide `frames` by 10 for approximate application FPS. The `cost` and `gap` arrays give the median, P95 and maximum in milliseconds. Cost includes drawing and synchronous submission. The timer stops before encoding completes.
4. Find the start of the animation in the video. In this test it was near second 3. The middle eight seconds of each run were [4, 12), [14, 22), [24, 32) and [34, 42). Shift the windows for your recording. Divide the number of frame intervals by the time between the first and last frame.
5. Record device, refresh setting, recording mode, cold or sustained operation, sample windows and anomalies. Review the footage and remove private data before sharing.

```sh
adb shell screenrecord --time-limit 44 --size 480x640 --bit-rate 4000000 /sdcard/Movies/mono3d-test.mp4
adb pull /sdcard/Movies/mono3d-test.mp4
node tools/video.mjs mono3d-test.mp4 4 12
```

The last command requires ffprobe on PATH. The system recording is 480 × 640 and contains a 480 × 352 app canvas. The test page embeds the renderer and kernel and uses the same sinusoidal turn sequence. Camera-assisted AR, physical sensor latency, sustained heat and battery use were outside the test.

## Lessons from motion apps

- Track canvas submissions, distinct poses and video timestamps separately. A moving camera can show a held stretch.
- Use a monotonic clock and draw the current pose after a delay. Keep sensor input, lesson timing and audio independent of frame pacing.
- Prepare the current and next poses before refining later ones. Break preparation into tasks small enough to return before the next display callback.
- A single late wake-up can be harmless. The adaptive pacer steps down after repeated overload or repeated poses, and recovers when there is enough headroom and the motion is ready. Tests cover a single 248 ms delay and repeated misses.
- Preserve silhouettes, glasses, foot contact and grip points. Use strokes for long limbs and meshes for the face or precise occlusion.
- In a separate character experiment, reducing 4,062 triangles to 1,360 kept silhouette intersection over union at or above about 96.3% across 1,810 poses. Continuous recording still exposed throttling and lost collar detail. Inspect shape and frame gaps together.
- In another app test, a 12.8-second run looked fine. A 45-second run exposed missing poses at a transition around second 16. Include a recording covering multiple transitions when reporting a fix.
