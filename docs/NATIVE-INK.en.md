# Move to Ink 0.22

[简体中文](NATIVE-INK.md) · [English](NATIVE-INK.en.md) · [日本語](NATIVE-INK.ja.md) · [Français](NATIVE-INK.fr.md)

From a current source checkout, run `npm run build:ink -- ../eye eye --lang=en` for a native Ink 0.22 project. Use Up/Down to change clips and Enter to pause or resume. Keep the original player for precise timing, head tracking or angle steps. Each package has one renderer. If it fails, open a separate compatibility build manually.

Run in a current checkout with Node 22 or 24. Choose fresh output paths. Set `AIX_CLI` to the executable from `@yodaos-pkg/aix-cli@1.0.0` for packaging and readback.

For production, select one outfit and only the actions you need. `npm run dist:ink -- ../jog gym --model=original --actions=jog --lang=en`

```sh
npm run setup:tests
npm run build:ink -- ../eye eye --lang=en
node tools/create-starters.mjs ../start en --projects --renderer=auto
node tools/check-starter-projects.mjs ../start/projects --pack ../proof
npm run demo:gym -- ../gym en --renderer=auto --pack
npm run demo:misa-eye-v3 -- ../timed en timed --renderer=auto --pack
npm run dist:ink -- ../stage gym --descriptor=examples/ink/stage.json --stage
npm run dist:ink -- ../hurdle geometry --hurdle
npm run dist:ink -- ../bench eye --bench
npm run dist:ink -- ../control eye --bench --renderer=wasm
npm run dist:ink -- ../old dynamic --host=0.21.1
npm run dist:local -- ../batch all --renderer=auto --no-preview
npm run dist:local -- ../batch all --renderer=auto --no-preview --check
```

## Migration matrix

| Entry | Native preview | Keep the original player for |
|---|---|---|
| Starter | Still model, orbit cube, Gym clips | Canvas pose, 3DoF and menus with plain `--projects` |
| Demo | `misa-eye-v3`, `misa-360`, `gym`, `taichi`, `dynamic`, four-locale `motion` | Old profiles, six-second sequence, 45° steps, crossfade, live mesh, trajectory, tracking and checkpoints |
| Geometry and models | Primitives, static mesh layers, opaque self-contained GLB, skinning and named clips | Dynamic composition, picking and unsupported materials |
| Scene and Stage | One fixed actor in the default layout, named clips and key triggers | Markers, seek, custom clock, crop, plugins and camera calibration |
| Lighting | `--light=dual` approximates key and fill. `--native-contact` adds two draws on a fixed dark background | Precise outline and contact with Eye R2 or Gym |
| Distribution | `dist:local` with `--renderer=auto` builds 24 previews with fresh IDs on 0.22 | Keep the plain 32-package build for existing controls and `--identity-from` |

Existing demo, starter and distribution commands keep their controls when you omit the target. A simple input with `--renderer=auto` or `--host=0.22.1` requests clip preview. Use `--renderer=native` to require native support or `--renderer=wasm` to select the compatibility project. Legacy packages require a stable host. For a supported 0.22 RC use a separate `dist:ink` build. A veto stops drawing. Each project contains one renderer. A load failure needs a manual exit and a separately built compatible project.

Full Gym shares one GLB, animation data and rope across outfits to avoid source swaps. Hidden meshes still cost GPU work. On Ink Web 0.22.1 a full submission took four indexed draws (10,704 indices). Single-outfit jogging took one (3,000). Omit rope to omit its mesh. A smaller package alone says nothing about frame rate. `--bench` starts at 90°, holds 5 s, turns for 15 s at 24°/s and holds 5 s. `--paused` only affects initial playback. For Tai Chi, `--forms` enables individual forms and R restarts and plays the selected form. With a Scene or Stage descriptor, replay preserves pause. Repeated requests for the same clip within one frame restart it once.

## Local import

Use `model --glb=FILE` for a complete supported GLB. MASK and BLEND can look active while drawing nothing. Direct native builds reject them. Select the matching offline budget (prop 300, character 750, coach 1200 triangles). `--clip` adds a second project for the selected motion. Keep imported builds private. The native BIN can retain unused source data, including textures and unselected clips.

```sh
npm ci --ignore-scripts --prefix tools/glb
npm run hyper3d -- sample ../robot.glb
npm run hyper3d -- import ../robot.glb ../orbit --renderer auto --pack
npm run hyper3d -- import examples/characters/misa-360/Misa.glb ../rig --preset coach --clip 6 --renderer native --pack
npm run hyper3d -- import examples/characters/monkey-v3/Honey.glb ../honey-compat --preset character --renderer wasm --clip 0
```

Read `mesh.json` and the `aiui` and `motion-aiui` projects. Add `--pack` to the Honey example for Reader verification. Inspect the picture, motion, hide/show and pause on the target host. Neither Reader checks nor a playing flag confirm a visible frame.

## Application wiring

Use the Stage build above with [its descriptor](../examples/ink/stage.json). Save the catalog at build time. Supply the page and the existing adapter in your app. A URL alone cannot verify a model. Set `assetReady:false` for unverified assets. Each repeated trigger needs a verified replay alias reusing the original samplers. Without one the adapter handles the entire session or construction is refused. Use `openInkScene` for Scene. Existing `createStage` and `createMono3DPlayer` retain their original semantics.

```js
// Node
import {readFileSync} from 'node:fs'
import {inkModel} from 'aiui-mono3d/ink/build'
const catalog = {original: {src: '/assets/actor.glb',
  ...inkModel(readFileSync('../stage/assets/actor.glb'))}}
```

```js
// Ink
import {openInkStage} from 'aiui-mono3d/stage'
const {decision, player} = openInkStage(descriptor, {
  assets: catalog, write: patch => page.setData(patch),
  wasm: () => mountExistingStage(descriptor)
}, navigator)
player?.show()
```
