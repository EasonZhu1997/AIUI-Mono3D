# Add Mono3D to Canvas or Ink

[简体中文](INTEGRATION.md) · **English** · [日本語](INTEGRATION.ja.md) · [Français](INTEGRATION.fr.md)

Choose who draws the frame. If the page already owns a loop, a background and a HUD, add a painter. For a dedicated coach or menu, let one player own the clock and submission. The [standalone skill](../skills/aiui-mono3d/SKILL.en.md) can generate the four character styles. The commands below use Node.js 22 or 24 at the root of a local checkout.

In Ink, use `createPlaybackCheckpoint` for one-time recovery. Pass `startMs` to `play` on the player returned by `createPlayback`. Call `SceneCamera.setFocused(false)` on blur. Enable `createPlaybackTrace` only for diagnostics. See [recovery, timing and validation (Chinese)](PLAYBACK-RECOVERY.md).

Have a model? The [optional Hyper3D / GLB tool](HYPER3D.en.md) converts local GLBs to green meshes, previews an orbit and bakes skinned clips into standalone Ink projects. Offline import needs no key.

## Start with native Ink

From a current source checkout, run `npm run build:ink -- ../eye eye --lang=en` for a native Ink 0.22 project. Use Up/Down to change clips and Enter to pause or resume. Keep the original player for precise timing, head tracking or angle steps. Each package has one renderer. If it fails, open a separate compatibility build manually. [Migration matrix](NATIVE-INK.en.md)

```sh
node tools/create-starters.mjs ./native en --projects --renderer=auto
node tools/check-starter-projects.mjs ./native/projects
```

`--renderer=auto` builds a still, an orbit cube and a Gym clip selector. The older commands below retain Canvas, 3DoF and the original menus.

## Canvas and original controls

Run these commands from the full `v0.21.0` source tree. Installing the skill alone gives you only the skill directory. Extract the source ZIP to use the repository tools. Generating and checking files requires no installed npm package, AIX CLI or browser. The `v0.16.1` release lacks `check-page.mjs`, the three starters, [quality profiles](../examples/stage-lab/QUALITY.md) and the [standalone debug panel](../examples/debug-panel/README.md).

```sh
node tools/create-starters.mjs ./starters en --projects
node tools/check-starter-projects.mjs ./starters/projects
node skills/aiui-mono3d/scripts/check-page.mjs ./starters/projects/cube/pages/index/index.ink stage
```

Choose a new output path. Omit `--projects` for three self-contained HTML files and notices, then skip both checks. `zh|en|ja|fr` selects the Gym language only. The still has no menu and the Cube web demo uses Chinese. The project checker expects all three unmodified examples.

| Choice | Web page and Ink project | Integration |
| --- | --- | --- |
| Still character | `static.html` · `projects/static` | [createRunner](../skills/aiui-mono3d/references/pages.md#static) only draws. Pass seconds and yaw in radians. |
| 3DoF tour | `cube.html` · `projects/cube` | [bindCube](../skills/aiui-mono3d/references/pages.md#cube) replaces the frame. Simulate face selection on the web. Ink uses Enter to pause and R to recenter. Back belongs to the host. |
| Gym | `gym.html` · `projects/gym` | [createGym](../skills/aiui-mono3d/references/pages.md#gym) uses matching local catalog, model and motion assets. Keep the stock default. |

## Existing page

1. Point `check-page.mjs` at your HTML or Ink file. Omit the id for a single canvas. It reads literal markup. Check dynamic dimensions at runtime. Map pointer coordinates back to 480 × 352, including the 960 × 704 Gym web surface.
2. For Canvas, reuse the loop, clear once, paint the actor between background and HUD, then submit once if needed. In Ink, merge the [dedicated canvas callbacks](../skills/aiui-mono3d/references/pages.md#ink). To add a whole page, copy the generated `pages/index/index.ink` to `pages/coach/index.ink` and its required files to `assets/`. Resolve collisions and update imports first. Append `pages/coach/index` to `pages` in the existing `app.json`. Keep the host’s `agent.json`, `.aix/agent-id`, routes and license notices.
3. Start only when ready and visible. Stop your callbacks or call `hide()` when hidden. Call `dispose()` on unload and recheck ownership after async work. Use the [copyable examples](../skills/aiui-mono3d/references/engine.en.md) to check inputs and error handling.

## Architecture, API and hosts

- The [package exports](../package.json) include `defineScene` and `createMono3DPlayer` under `aiui-mono3d/scene`. A single layer describes the actor, and `mount` supplies the renderer. Import `createGym` from `aiui-mono3d/misa-gym`. Keep JS, Wasm, the `AssetLoader` manifest and motions from one build.
- `defineStage` and `createStage` under `aiui-mono3d/stage` support layers and triggers. Reuse the [two-coach scene](../examples/stage-lab/training.js) or [menu](../examples/stage-lab/menu.js) with the [Stage adapter](../skills/aiui-mono3d/references/pages.md#stage). Pass functions separately from scene data.
- See [host capabilities](HOST-COMPATIBILITY.md) for browser presentation, optional Ink `flush` and cancellable clocks. `SceneCamera` starts in `fixed`. Use `simulate` on desktop or opt into `head` after permission. 3DoF tracks rotation in place. `GazeController` uses head direction for dwell and cannot measure eyes or position. Call `recenter()` for drift and keep fixed view and manual input on signal loss.

## Migration and rollback

Keep existing `bindCube` and `createGym` callers. Switch to Stage when you need layers or triggers. Check [compatibility](COMPATIBILITY.md) against the local `characterABI`, manifest `format` and exact asset `version`. Retain a complete known-good set for rollback. A 0.x deprecation period remains a proposal with no release commitment. See [local build and recovery](RELEASE.en.md).
