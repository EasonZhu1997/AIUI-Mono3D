# Gym stats and overhead checks

[中文](GYM-STATS.md) · English · [日本語](GYM-STATS.ja.md) · [Français](GYM-STATS.fr.md)

The panel is off by default. Append `#mono3d-stats` to the offline gym URL and reload. Remove the fragment and reload to turn it off. During playback, submissions refresh it at most once every 500 ms. Pause and resume update the state immediately. Target Hz, submission count and last draw time cannot measure display presentation.

Use `#mono3d-stats` to watch ordinary playback. The `#mono3d-performance` page also retains the surface and adjusts the rate, shown as `dynamic`. Comparing those modes cannot isolate monitor overhead. Playback `hit` counts requests with a hit flag. Cache `queries` counts actual lookups. No lookup means no sample for the query hit rate.

## Reading the panel

`/s` counts successful submissions per second between refreshes. `p95` uses draw times for the last 60 successful submissions or fewer during warm-up. `fixed`, `adaptive` and `low power` describe scheduling. `hit` is the raster hit rate. `cache` shows current and peak bytes in the motion asset store after selection. `—` means unavailable or inapplicable. `errors` counts playback errors. The suffix identifies the latest failing phase or flags a failed character or motion load with `load`.

Run from the repository root with Node 22 or 24 and local Chrome or Chromium. Set `CHROME_BIN` to the executable if needed. Use trusted local files only.

```sh
out=$(mktemp -d)
env -u MONO3D_LOCAL_GYM node tools/gym.mjs --html "$out/gym.html"
node tools/demo.mjs --split "$out/dev" --manifest
node tools/check-gym-offline.mjs --single "$out/gym.html" --split "$out/dev" --development .
node tools/offline-smoke.mjs "$out/gym.html" "$out/gym.html#mono3d-stats" "$out/dev/index.html#mono3d-stats"
node tools/check-gym-panel.mjs "$out/gym.html" "$out/dev/index.html" index.html
node tools/gym-stats-bench.mjs "$out/gym.html" --mode live --pairs 12 --frames 90 > "$out/live.json"
node tools/gym-stats-bench.mjs "$out/gym.html" --mode replay --pairs 12 --frames 240 --verify > "$out/replay.json"
```

`check-gym-panel.mjs` uses a temporary page and a virtual clock to switch to boxing, check the panel at 360 px and inject one draw error. Each page must report exactly one error, skip counting the failed submission and redraw successfully. Performance samples run separately and require zero errors.

Use a new split directory. `check-gym-offline.mjs` compares the preview bytes with a fresh build and leaves the supplied files untouched. For a localized single file, add e.g. `--lang en`. On a mismatch, keep the original and rebuild all files together from one revision in a new directory.

Both modes run offline, alternating off→on and on→off with 24 warm-up submissions. Read `firstUploadMs` separately from steady-state `mainThreadMsPerSubmit`. `live` uses the real clock. `replay` drives the same poses on a virtual clock and checks scheduling, pixel hashes and simulated 3DoF input. `--verify` also checks paused state and redundant writes. A metric qualifies only if the upper bound of the paired 95% interval and both order medians fall below 1%. See the [sample and uncertainty](../reports/gym-stats.md).

For a blank page or missing stats, check the file, fragment and smoke test errors. For replay failures, inspect the first count, pixel or state mismatch. If the interval crosses 1%, reduce background load and increase the even pair count. To roll back, restore the last verified [template](../examples/characters/misa-gym/viewer.html.in), run `npm run demo` and `npm run check:offline` in the integration copy, then rerun the smoke test.

[New measurements and reproduction](../reports/gym-stats-1121170.md)

## Separate layout attribution and noise controls

Reuse the public page above and run these commands serially. The first command traces layout and paint in live Chrome. Nested paint intervals are unioned per thread. Updates coalesced with the rest of the page may lack a panel root. This trace is excluded from the 1% test.

```sh
node tools/gym-stats-trace.mjs "$out/gym.html" > "$out/renderer.json"
node tools/gym-stats-control.mjs "$out/gym.html" "$out/pilot"
```

The pilot uses 8 pairs per arm, with 240 submissions per side in replay and 90 live. The `active` arm alternates disabled and enabled. Both `noise` sides stay disabled and `on` is an order label. Probes are identical. Keep raw rows and failures in `observations.jsonl`. In `summary.json` inspect the paired median, two-sided interval, both orders and P05/P95 for `mainThreadMsPerSubmit`. Never subtract the noise. A noisy interval spanning the limit or heavy host contention leaves the result inconclusive. In a quiet window use `node tools/gym-stats-control.mjs "$out/gym.html" "$out/confirm" --confirm` for 40 pairs per arm, 450 submissions in replay and 90 live. Prefer one- and five-minute loads at or below the logical CPU count.

Run `node tools/gym-stats-control.mjs index.html "$out/dev-pilot"` for the development page. Paired, control and trace reports keep the entry digest in `sha256` and list the inputs in `files`. The `inputSha256` digest covers a fresh seven-file manifest for development or four files for the older split build. Single files retain the original digest. Each side checks file identity outside sampling. The full run checks content at both ends. Missing or replaced inputs stop the run. Never pool different inputs.
