<!-- mono3d-report {"date":"2027-01-02","version":"Mono3D 0.21.0","revision":"b20c3982 (device), 6463f1ed (Web)","device":"RG1, RG2, Ink Web","host":"Ink 0.22.0-rc.20261226144220, Ink Web 0.22.1","clock":"SurfaceFlinger actual present, Web draw and readback","conditions":"480 × 352, 480 × 316 model, RG2 outer scale 90%, 2.5 s / 15 s","summary":"RG1 单人 300,000 面一圈 59.53 FPS，32 个共享实例两机均接近 60 FPS","reproduced":"仅复算","files":[]} -->

# Choosing a triangle count for native 3D

[简体中文](rg-native.md) · **English** · [日本語](rg-native.ja.md) · [Français](rg-native.fr.md)

- **One rotating character near 60 FPS.** Start around **200,000 triangles** on RG1. At the same framing, the 203,536-triangle model with full attributes and the 200,000-triangle reduction each reached 59.73 FPS over one turn. The 300,000 sample stayed close to 60, with a clear drop at 400,000. Add geometry only where you can see the detail at the intended size.
- **Small package.** Try a low-detail version in the tens of thousands of triangles and measure the package with textures. The 12,721-triangle reduction gave the smallest test package here and stayed near 60 FPS.
- **A crowd.** Start with a few nodes sharing one mesh. Increase the count at the intended screen height. Try 32 figures at 12,721 triangles each as a reference for this layout. Test different assets, individual skeletons and separate `model` components independently.

**2 January 2027 · Recalculation of existing measurements.** Both source revisions identify as Mono3D 0.21.0. The glasses ran a temporary native `model` page based on `b20c3982` with Ink `0.22.0-rc.20261226144220`. Desktop imports used `6463f1ed` and Ink Web 0.22.1, with the older entry point as a control. Both builds preserved the input GLBs. [Single-model files and hashes](rg-native/models.csv) · [Scene inputs and individual runs](rg-native/scenes.csv)

The turntable used a fixed view, black background, green lighting and the same emissive texture. Each model rotated about Y at 24°/s in a 480 × 316 area on a 480 × 352 logical page. RG2 scaled the outer page to 90%. The tests sampled stills. Screen recording was off in the RG1 crowd tests and unconfirmed for the other groups. FPS measures presentations of the target layer. Unique animation updates, recorded video FPS and power use remain unknown.

## One character on RG1, full turn

Direct binary GLB, one mesh, one primitive, explicit normals and floating-point UVs (`full`). Each row has **one valid 15 s window**. Min is the lowest rolling one-second count.

![One 15 s RG1 turn with full attributes. At 203,536, 300,000, 400,000 and 600,000 triangles the layer reached 59.73, 59.53, 53.67 and 36.93 FPS respectively.](rg-native/rg1.svg)

| Triangles | Presents | FPS | Min |
| ---: | ---: | ---: | ---: |
| 203,536 | 896 | 59.73 | 58 |
| 300,000 | 893 | 59.53 | 58 |
| 400,000 | 805 | 53.67 | 51 |
| 600,000 | 554 | 36.93 | 36 |

The first three rows had no gaps over 50 ms. At 600,000 triangles the mean exceeded 30 FPS, yet 68 gaps exceeded 50 ms. The longest was about 50.001 ms. A single turn cannot establish sustained performance. Gaps in timestamp collection invalidated the first long samples at 203,536 (full) and 200,000 (reduced). Only separate reruns count. The **203,536** reduction was byte-identical to the full file and shares its measurement.

### 800,000 triangles, 2.5 s only

Each row is one short sample. The last column counts gaps strictly over 50 ms. The compact file (`compact`) omits explicit normals and uses normalized 16-bit UVs. The split version (`chunked-compact`) still has one mesh for one character, here with eight primitives and 16-bit indices.

| Load | Presents | FPS | >50 ms |
| --- | ---: | ---: | ---: |
| Compact | 64 | 25.60 | 31 |
| Split, same page | 78 | 31.20 | 30 |
| Split, fresh page | 83 | 33.20 | 26 |

On a fresh page the split model left as little as 308.1 MiB of available system memory. Host RSS peaked at 515.6 MiB. Neither page had enough headroom for the next step, so RG1 trials stopped before 1,000,000 and 1,200,000. Geometry order, encoding, caching and temperature also varied. Splitting may not improve your results. [Single-character runs and exclusions](rg-native/single.csv)

## One GLB with a shared mesh

The temporary page loaded a data URI. Each node turned in sync with 12,721 triangles per figure. All values below are **15 s FPS**. A slash separates two trials, a single value means one trial and a dash means no valid sample. One figure provides the baseline.

| Figures | Scene triangles | RG1 | RG2 |
| ---: | ---: | ---: | ---: |
| 1 | 12,721 | 59.93 / 59.53 | 59.67 |
| 32 | 407,072 | 59.53 / 59.73 | 59.73 |
| 44 | 559,724 | 59.27 | — |
| 48 | 610,608 | 54.73 | — |
| 64 | 814,144 | 45.27 / 45.47 | 51.20 |

- This series defined near 60 as a window mean of at least 58 FPS. In both trials RG1 stayed near 60 with 32 figures and above 30 with 64. The 44 and 48 layouts both measured 69 px per figure, with one run each. RG2 has no paired runs. Its first attempt sampled the wrong layer. After correction three windows completed, then testing stopped when the thermal zone read 47.8 °C after 64 figures.
- At 32 figures the heights on RG1 / RG2 were 90 / 82 px. At 64 they were 62 / 56–57 px. The internal raster size under RG2’s outer scale is unknown. At both counts the same 50,000 integer operations before loading took 33.46–36.35 ms on RG1 and 17.65–18.41 ms on RG2. Thermal conditions and sampling times also differed. These trials cannot rank devices or determine the size of a single loadable mesh.

### Additional RG1 layouts, 2.5 s

One trial per row. With 104 figures the P99 gap was about 116.67 ms. The subsequent long trial stopped at a thermal-zone reading of 50.1 °C before the required end and without a pause marker. It remains in the data without a long-window FPS. The temperatures describe this experiment’s stopping conditions only.

| Figures | Scene triangles | FPS | Min |
| ---: | ---: | ---: | ---: |
| 40 | 508,840 | 59.2 | 58 |
| 44 | 559,724 | 58.8 | 57 |
| 48 | 610,608 | 57.6 | 55 |
| 52 | 661,492 | 54.4 | 53 |
| 56 | 712,376 | 48.8 | 47 |
| 80 | 1,017,680 | 38.0 | 37 |
| 96 | 1,221,216 | 34.4 | 34 |
| 104 | 1,322,984 | 31.6 | 30 |

**Other RG1 workloads.** At a fixed 62 px per figure, short trials with 40 / 48 figures reached 59.6 / 56.0 FPS. With 4 / 8 separate `model` components, short trials reached 58.4 / 56.8 FPS with different projected sizes. The earlier single-character data URI control at 203,536 triangles reached 59.93 FPS over a turn. It stays separate from the later binary series.

**Misa skeletons on RG1 only.** Each figure had 1,000 triangles and 27 joints. Individual skeletons ran in phase. Facing forward, both 1 and 8 figures reached 59.2 FPS in short Jog trials. JogTurn added one rotation every 2.5 s. Single 15 s trials with 8 and 32 figures reached 59.87 and 59.67 FPS. Stills confirmed movement but cannot count joint updates.

## Desktop Ink Web, import and full turns

Chromium with WebGPU on Metal. The project virtual file system (VFS) test checked three views and indexed draws. A separate temporary page loaded binary GLBs directly for 1.85 s previews and 16.8 s runs covering a full turn. These are the largest completed long samples per format. Readback counts verify drawing only.

| Format | Full turn | Next obstacle |
| --- | ---: | --- |
| Full | 600,000 | VFS trap before drawing at 800,000 |
| Compact | 800,000 | VFS trap before drawing at 1,000,000 |
| Split | 1,200,000 | 1,333,333 drew briefly, memory guard interrupted the long run |

At 1,333,333 the long trial signalled close, but the desktop memory guard stopped the process before teardown could be verified. The split files at 1,333,333 triangles (3,999,999 indices) and 1,333,334 (4,000,002 indices) both used 16 primitives. Only the latter exceeded the geometry budget on this VFS path. The hardware limit remains unknown. Using data URIs, both single-primitive formats drew at 400,000 and trapped after receipt but before drawing at 600,000. [Timed desktop trials and interruptions](rg-native/ink-web.csv)

### Reducing a two-million-triangle mesh offline

Linear subdivision of the 12,721-triangle mesh produced the source without adding sculpted detail. It mounted but trapped before the first model `drawIndexed`. The compact variant failed accessor validation. The 32-primitive split variant also produced no first draw. None went to the glasses. Reversing subdivision on this known topology (`reduced`) gave **59.73 FPS at 200,000 triangles and 59.53 FPS at 12,721**, each from one 15 s RG1 trial.

| Triangles | GLB bytes | Test AIX bytes |
| ---: | ---: | ---: |
| 2,000,000 | 57,774,956 | 33,770,729 |
| 200,000 | 7,208,476 | 4,416,587 |
| 12,721 | 1,763,504 | 1,618,448 |

An [offline CPU comparison at eight angles](rg-native/silhouettes.csv) used a 480 × 316 orthographic view and 4 × 4 samples per pixel. Both reductions had silhouette intersection over union of 1 against the source, with a maximum per-channel difference of 1 on a 0–255 scale. This checks only the surface and emissive texture of this sample. Other meshes can lose detail. No automatic LOD was observed. Of 41 local test packages only the 12,721 version fell below 2 MiB, a size reference only. Package readback and temporary loading leave formal AIX installation and platform acceptance untested.

## Test your asset

1. Prepare a lighter and a target version of a self-contained, opaque GLB you can use. Match framing, lighting, textures, speed and screen coverage. From the current source root with Node.js 22 or 24, substitute your file for `actor.glb` and use a new directory for `my-preview`.

```sh
node tools/glb-audit.mjs actor.glb
node tools/ink.mjs my-preview model --host=0.22.1 --glb=actor.glb --paused
```

2. Review triangles, primitives, materials and clips. Check that the build reports `native` for `renderer`. The audit counts mesh definitions. Account for repeated nodes separately. This generates a paused local project. Supply your own turn clip and press Enter to play. The default layout differs from the test page. See [native rendering](../docs/NATIVE-INK.en.md), [model import](../docs/HYPER3D.en.md) and the [engine guide](../docs/ENGINE.en.md).
3. Check the first visible image, motion and a still pause. Alternate versions on the target glasses. Separate fresh loads, page reuse and recording modes. Start short, check thermal and memory headroom, then repeat each full action at least twice and test the intended session length. Stop on a blank image, fallback, heat or memory pressure. Keep failed trials and measure power separately.

## Check the numbers

The initial preflight for the single-model series produced no device results. We recalculated 72 valid native windows from the subsequent tests and the separate scene series. The single-model series contributed 24. The crowd series, including controls and skeletons, contributed 45 on RG1 and 3 on RG2. This count excludes the software renderer.

- **Timing.** Align spin markers using the median wall-clock minus uptime offset from the same run. Use the actual presentation column of the unique visible SurfaceFlinger target layer. Remove zero, pending and duplicated timestamps. Require continuous overlap between reads, full coverage and a pause marker. Count from 0.9 to 3.4 s or 1.3 to 16.3 s after spin starts, including the start and excluding the end.
- **Metrics.** Filter `valid_windows=1` and divide `presents` by `window_s`. Slide `min_1s` in 10 ms steps. P99 uses nearest rank on adjacent gaps inside the window. Counts such as `gt50_ms` use strict comparisons before rounding. Host CPU uses the first and last samples during playback for short trials and inside the stable window for long trials. User plus system time at 100 ticks/s gives 100% per core over `cpu_span_s`. Single-model RSS and available memory are sampled extremes from the load probe to pause. GPU memory and utilization were unmeasured.
- **Coverage.** One row per window or attempt. `window_s` gives the target duration. Blanks are missing values. In `models.csv` each row represents a file. `vfs_results` and `uri_results` count the indicated outcomes, with cuts and check errors separate. `ink-web.csv` covers timed single-file tests. `planned_spin_ms` is the intended duration and `valid_runs` marks completion. Run `node tools/report-index.mjs --check` to verify public attachment hashes. Aggregates support mean FPS checks. Raw frame logs, models and images stay private.
