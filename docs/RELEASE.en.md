# Build and migrate Mono3D locally

[中文](RELEASE.md) · [English](RELEASE.en.md) · [日本語](RELEASE.ja.md) · [Français](RELEASE.fr.md)

[ABI, asset versions and offline migration (Chinese)](COMPATIBILITY.md) · [Add Mono3D to an existing Canvas or Ink page](INTEGRATION.en.md)

Run from the repository root with Node 22 or 24. Use the same shell throughout and stop on errors. Work in a temporary copy to preserve local edits. Set `CHROME_BIN` if the browser checks cannot find a local Chrome or Chromium executable.

## Native projects and readback

From a current source checkout, run `npm run build:ink -- ../eye eye --lang=en` for a native Ink 0.22 project. Use Up/Down to change clips and Enter to pause or resume. Keep the original player for precise timing, head tracking or angle steps. Each package has one renderer. If it fails, open a separate compatibility build manually. [Migration matrix](NATIVE-INK.en.md)

Add `--renderer=auto` to both `dist:local` commands to build and recheck 24 packages with new identities across four languages. Keep the compatibility commands below for the original 32 packages and retained IDs.

## Three standalone starters

```sh
out=$(mktemp -d)
node tools/create-starters.mjs "$out/native" --projects --renderer=auto
node tools/check-starter-projects.mjs "$out/native/projects"
node tools/create-starters.mjs "$out/start" --projects
node tools/check-starters.mjs "$out/start"
node tools/check-starter-projects.mjs "$out/start/projects"
```

Append `zh`, `en`, `ja` or `fr` to the first Node command to override automatic gym language selection. Use a new directory. Copy and open any HTML file on its own. Keep the licenses and asset notes.

The optional `--projects` also creates Ink projects in `projects/static`, `projects/cube` and `projects/gym`. Each has its own `agent.json`, `app.json`, `.aix/agent-id`, assets and license. The gym project defaults to Chinese. Copy the entire directory including hidden files and check it before editing. The cube uses rotational 3DoF with a fixed view if the sensor is absent. Enter toggles pause, R recenters and Back stays with the host. Omit the project checks and packaging commands if you omit this flag. Package checks do not establish device behavior.

- `static.html` runs [createRunner](../skills/aiui-mono3d/assets/mono3d-runner.js) once. Edit the seconds and yaw in radians in `actor.draw(0.2,0)` for a different pose. See the [AIUI skill](../skills/aiui-mono3d/SKILL.en.md).
- `cube.html` uses the [cube scene](../examples/cube-lab/scene.js). Switch to gaze, drag to simulate 3DoF, switch back to touch, then exit and re-enter. The original controls are in Chinese.
- `gym.html` uses the [gym template](../examples/characters/misa-gym/viewer.html.in). It starts with a fixed view. Append `#mono3d-stats` to debug, remove it and reload to turn the panel off. [Panel checks](../tools/GYM-STATS.en.md)

## Build and verify

```sh
unset MONO3D_LOCAL_GYM AIX_ONLY
npm run setup:tests
npm run demo
npm run check:offline
npm run build:gym -- --check
npm test
npm run test:tooling
node tools/report-index.mjs --check
npm run test:browser
node tools/demo.mjs --split "$out/dev" --manifest
node tools/gym.mjs --html "$out/single.html"
node tools/check-gym-offline.mjs --single "$out/single.html" --split "$out/dev" --development .
node tools/check-gym-entry.mjs "$out/single.html" . --development
npm run check:release
npm run check:ink-budget -- --all --layers
node tools/check-gym-panel.mjs "$out/dev/index.html"
```

Run `npm run check:ink-budget` for 35 selected pages. The full check covers 42 project pages, 60 self-contained pages and 240 layered pages. It reports UTF-8 bytes, space left under 128 KiB and SHA-256 for each page.

`npm run demo` refreshes generated files. The initial test dependency installation needs cached packages or registry access. For `Stale`, verify the revision and regenerate the set. Keep `index.html`, `index.js`, `engine.js` and `engine.js.map` together for split previews. Use `single.html` for one-file delivery. Open offline and test pause, resume, view switches and return from the legacy viewer. Compare same-host results with `node tools/perf-trend.mjs base.json current.json`. Record submission rate separately from display presentation. [Report index](../reports/README.md)

## Package locally

Set `AIX_CLI` to the absolute path of the official `@yodaos-pkg/aix-cli@1.0.0` executable with its matching Reader. CI builds and checks public inputs only. Keep private assets and packaging local. These commands create local files only.

```sh
test -x "$AIX_CLI"
export GITHUB_SHA=$(git rev-parse HEAD)
AIX_CLI="$AIX_CLI" node tools/check-starter-projects.mjs "$out/native/projects" --pack "$out/native-readback"
AIX_CLI="$AIX_CLI" node tools/check-starter-projects.mjs "$out/start/projects" --pack "$out/readback"
(cd "$out/readback" && shasum -a 256 --check SHA256SUMS)
AIX_CLI="$AIX_CLI" npm run dist:local -- "$out/dist" all --no-preview
AIX_CLI="$AIX_CLI" npm run dist:local -- "$out/dist" all --no-preview --check
(cd "$out/dist/aix" && shasum -a 256 --check SHA256SUMS)
node tools/inspect/assets.mjs "$out/dist/motions" "$(node -p 'require("./package.json").version')" --http
node tools/check-gym-offline.mjs --single "$out/dist/web/Misa-Gym.html"
```

Keep the source entry beside five gym-*.js files and gym-engine.js.map. Release HTML is self-contained. Use --no-preview to skip SDK previews and the registry lookup. Append --check to verify sources, official Reader output, HTML and manifests in a temporary directory without changing the package.

Expect 8 profiles × 4 languages, 32 AIX packages, 4 standalone web pages, projects, motion chunks and `AIX.json`. Verify empty `aix check` diagnostics in `checks/`, package readback, `aix/SHA256SUMS` and asset permissions. Repackaging may change UUIDs. On failure verify the CLI, Reader and language, then retry in a new directory.

### Preserve the published app identities

A normal local build gives each new project its own identity. For public Mono3D updates only, save [v0.16.1 AIX.json](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.16.1/AIX.json) unchanged as `$out/v0.16.1-AIX.json`. Its SHA-256 must be `3aea10c1ca14cd7e4a4c05260118538851011d0f99bd6ec488596a85cdacb8ac`. Use the same new directory for both `dist:local` commands above. Insert `--identity-from "$out/v0.16.1-AIX.json"` between `all` and `--no-preview` in both commands. Keep `--check` last on the second command.

The tool validates the full manifest before reusing `agent.id` for the same filename, language, profile and kernel. Verify the new version, internal UUID, package ID and digest separately. Packing and Reader checks verify the identity in the package. State retention after an installed upgrade requires a separate device test.

## Local reports and replay

Append `-- --help` to any of the four commands. Use a fresh `reports/` under the temporary directory to keep the repository index intact. Run benchmarks serially on an idle host. They execute code from the trusted local baseline you supply. Use `--check` for read-only archive verification. Supply the historical capture label explicitly. The date, CPU and OS identify the analysis host.

`inspect:all` checks chunks and motion separately. Pass an explicit pack and expected version. `--http` checks local compressed files offline. Choose a synthetic `--sample`, the public `--misa` models or your session JSON. The sample cannot validate production motion. Packaging accepts `all`, `legacy`, `taichi` or `gym` and writes `build.json` last. For existing paths, missing inputs, wrong versions or failed checks, preserve the output, check arguments and retry at a new path. No downloads or publishing.

```sh
mkdir "$out/reports"
export BASELINE_SHA=4f6fe35379a42fa48f1a4736a5bb41790f4efb28
mkdir "$out/original"
git archive "$BASELINE_SHA" | tar -xf - -C "$out/original"
npm run bench:all -- "$out/reports/bench" "$out/original"
npm run bench:all -- --check "$out/reports/bench"
npm run trace:analyze -- --report "$out/reports/trace.json" historical-fixed30 tools/rg-trace/data/fixed30.json.gz 120 180
npm run inspect:all -- "$out/reports/review" "$out/dist/motions" "$(node -p 'require("./package.json").version')" --sample --http
```

## CHANGELOG template

- Compatibility. List the tested legacy APIs, stock defaults, fixed view, 3DoF and fallback without sensors.
- Migration. List changed files and commands. Existing calls need no changes. Refresh all four files together when switching to a split preview.
- Rollback. Restore the previous matching sources and outputs, remove the debug fragment and repeat offline checks. List any pending local, remote CI and device checks separately.
