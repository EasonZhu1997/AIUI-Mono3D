<div align="center">
  <a id="aiui-mono3d--3d-graphics-for-monochrome-green-displays"></a>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/mono3d-dark.svg">
    <img src="assets/brand/mono3d.svg" alt="AIUI Mono3D" width="196">
  </picture>

[简体中文](README.md) · **English** · [日本語](README.ja.md) · [Français](README.fr.md)

Build 3D apps for Rokid AI Glasses with **AIUI Mono3D**, using shading and occlusion to show depth in monochrome green.

[![Four rings in the same pose. Canvas draws strokes on the left. Wasm shades and depth-tests the mesh on the right.](docs/images/orbit.png)](examples/lab.html.in)

[Desktop preview · 4.6 s](docs/ENGINE.en.md#four-rings) · [Canvas](examples/tubes.js) / [Wasm](examples/orbit.js)

</div>

**Ink 0.22**　From a current source checkout, run `npm run build:ink -- ../eye eye --lang=en` for a native Ink 0.22 project. Use Up/Down to change clips and Enter to pause or resume. Keep the original player for precise timing, head tracking or angle steps. Each package has one renderer. If it fails, open a separate compatibility build manually. [Migration matrix](docs/NATIVE-INK.en.md)

For production, select one outfit and only the actions you need. `npm run dist:ink -- ../jog gym --model=original --actions=jog --lang=en`

**How many triangles?** Start around 200,000 for one rotating character on RG1. At 300,000, one 15 s trial reached 59.53 FPS. Sustained rates can vary. Test shared meshes separately. [RG1, RG2 and Ink Web results and how to check your GLB](reports/rg-native.en.md)

<a id="recording-lab"></a>

## Quick start

1. Extract the **v0.21.0** [source ZIP](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-source.zip). Open [`recording.html`](recording.html) from the root folder in your browser. Four rings spin on different axes. No setup or glasses required.
2. Click **暂停** (pause) as two rings cross. Switch from **原生线段** (strokes) to **精细网格** (fine mesh). Which ring passes in front?
3. Drag horizontally to change the view. Double-click to recenter. All three modes use [the same motion](examples/orbit.js).

<a id="drawing-a-solid-cube"></a>

**Try picking a face on a cube.** Run these commands from the source root with Node.js 22 or 24.

```sh
node check.mjs
node examples/cube-lab/build.mjs
```

Expect three `PASS` lines followed by `Built cube-lab.html`. Open `cube-lab.html` offline. In **点选** (pick) mode, click a visible face. The same face lights up on the unfolded cube. [Scene code](examples/cube-lab/scene.js) · [Controls (Chinese)](examples/cube-lab/README.md)

## Choosing a renderer

<a id="drawing-rings-with-canvas"></a>

**Canvas works well for paths, rings and skeletons.** [`createTubes`](lib/tubes.js) sorts segments by midpoint depth. The four rings take just 96 segments, but thick strokes can overlap in the wrong order. With a 480 × 352 Canvas 2D context `ctx`, this browser module at the source root draws the left frame.

```js
import {
  tubeOrbit
} from './examples/tubes.js'

const draw = tubeOrbit(ctx)
draw(4.6)
```

For long lines, try splitting each into at least 8 segments to reduce midpoint sorting errors. Where thick rods intersect, explicitly pass `{depth: pass, vertices: reserved}` as the third argument to `createTubes` so tubes and meshes [share a depth buffer (Chinese)](examples/shading-lab/README.md).

<a id="using-the-rasterizer-directly"></a>

**Use MoonBit / Wasm for solid objects.** [`loadMono3D`](lib/mono3d.js) loads the software rasterizer, which compares depth at each sample across the 6,144 triangles on the right. Start with the [12-triangle cube](examples/cube.js), then try [sharing depth across meshes and lines (Chinese)](examples/shading-lab/README.md). Both 1× and 2× sampling output 480 × 352 pixels.

<a id="fixed-view-playback-and-live-3d"></a>

When the camera and lighting stay fixed, [pre-render short loops (Chinese)](reports/sequence.md). Switch back to [live rendering](reports/hybrid.en.md) when the viewer turns.

## Integrating with the web or AIUI Ink

Use the [Hyper3D / GLB importer](docs/HYPER3D.en.md) to preview a local model in monochrome green or turn an embedded animation into an Ink project. Both work offline without an API key.

1. **Connect a canvas.** Follow the [integration guide](docs/INTEGRATION.en.md) to generate a page or add a painter to your own loop. Draw the model before labels. Use [`FramePacer`](lib/pacing.js) to schedule frames and stop callbacks when the page hides.
2. **Add input.** [Keys, taps and dwell (Chinese)](docs/INTERACTION.md) work with manual controls or simulated rotation on desktop. On glasses, 3DoF requires orientation permission and tracks rotation in place. It cannot measure eye movement or position. Keep a fixed view and manual controls available. The host must recognize voice and gesture events first.
3. **Go deeper.** [Rendering API and memory layout](docs/ENGINE.en.md#using-the-rasterizer-directly) · [Host compatibility (Chinese)](docs/HOST-COMPATIBILITY.md) · [Debug panel (Chinese)](examples/debug-panel/README.md) · [Builds and rollback](docs/RELEASE.en.md)

<a id="how-many-triangles-fit-on-rg"></a>

Measure drawing, submission and presentation separately. Start with the [scene budgets and historical results](docs/ENGINE.en.md#how-many-triangles-fit-on-rg), then retest on your device. The [recording lab](reports/recording.en.md) displays browser drawing times only.

## [Misa Gym](index.html)

Open `index.html` in the extracted source, choose a sport, drag to orbit and press Space to pause. If the page is blank, check for the five `gym-*.js` files and `gym-engine.js.map` alongside it. For a single file, download [Misa Gym](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-Gym.html) or open `web/Misa-Gym.html` in the [showcase ZIP](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Mono3D-v0.21.0-showcase.zip).

<a id="misa-songfeng--tai-chi-in-24-forms"></a>

Under **Classic demos**, jump to any of the [24 Tai Chi forms](examples/characters/misa-taichi/README.md) or download the [standalone viewer](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-TaiChi.html).

[Gym API](examples/characters/misa-gym/README.md) · [AIX downloads in four languages](DOWNLOADS.md) · [SHA256SUMS](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/SHA256SUMS)

## [Misa 360 · 1,000 triangles](examples/characters/misa-360/README.md)

<a id="character-models"></a>
<a id="choosing-a-character-style"></a>

Download [Misa 360](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-360.html) or [eye-v3](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.21.0/Misa-eye-v3.html), open it offline and drag to inspect the silhouette from behind. Compare [lightweight skeletons](reports/rg-style-guide.en.md) with [full meshes](examples/characters/README.en.md) before budgeting for a character.

<a id="misa-3dof--spatial-frame-cache"></a>
<a id="misa-live--on-device-frame-cache"></a>

Choose between [fixed-view caching](reports/dynamic.en.md), [3DoF reprojection](examples/dynamic/SPATIAL.md#english) and [pre-rendered clips](reports/motion.en.md). See [older examples and reproduction steps](docs/ENGINE.en.md#examples-and-measurements) for the limits of each approach.

<details>
<summary>Playback, frame pacing and cache limits</summary>

Configure [preheating and reuse (Chinese)](examples/characters/misa-eye-v3/PLAYBACK.md) with `createEyePlayback`. Append [`#mono3d-performance`](index.html#mono3d-performance) to the local `index.html` URL to try load-based pacing. The regular page keeps its usual cadence. Use `createResourceBudget` to release resources under pressure. See [performance options and rollback (Chinese)](docs/PERFORMANCE.md).

</details>

<a id="install-with-npm-and-run-misa"></a>
<a id="misa-live-mesh--real-time-3d"></a>

<details>
<summary>Generate a Misa Live Mesh warm-up project with npm</summary>

The [npm CLI](https://www.npmjs.com/package/aiui-mono3d) ships separately at `0.14.0`. Run these commands in your own project and choose a new output folder. The rings and cube run without this package.

```sh
npm install aiui-mono3d@0.14.0
npx aiui-mono3d ./misa-live en
```

Choose `zh`, `en` or `ja`. Omit the language to generate all three projects. For French, run `npm run demo:live-mesh -- ../misa-fr fr` from the full source root. [AIX checks and simulator preview](examples/characters/misa-live/README.en.md) · [RG measurements](reports/rg-live-mesh.en.md)

</details>

<a id="ai-skill"></a>

<details>
<summary>Generate examples with the AI skill</summary>

The [skill guide](skills/aiui-mono3d/SKILL.en.md) covers character styles and integration. To pin a release, ask Codex to use `$skill-installer` with the [v0.21.0 skill directory](https://github.com/EasonZhu1997/AIUI-Mono3D/tree/v0.21.0/skills/aiui-mono3d). This [Skills CLI](https://skills.sh/docs/cli) command follows the repository without pinning a version.

`npx skills add EasonZhu1997/AIUI-Mono3D --skill aiui-mono3d`

</details>

<a id="building-the-kernel"></a>

## Contributing

Before the first full test run and after lockfile changes, run both commands from the source root. For just the renderer, use `node check.mjs`.

```sh
npm run setup:tests
npm test
```

After engine changes, follow the [kernel build instructions](docs/ENGINE.en.md#building-the-kernel) to refresh offline pages. When reporting a problem, include reproduction steps, the host and whether recording was on.

[Contribution guide](CONTRIBUTING.en.md) · [Changelog](CHANGELOG.en.md) · [Recording lab issue](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/1) · [Performance feedback](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/new?template=performance.md) · [Report an issue](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/new/choose)

## Credits and licence

Original engine and example code use the [MIT licence](LICENSE). Check each asset separately. The Songfeng mesh, choreography, derived character assets and brand are included for this project’s demos. Confirm [rights with the owner](examples/characters/misa-taichi/ASSETS.md) before redistribution or reuse. Check the individual notices for other characters, outfits and motions.

[CC0](https://creativecommons.org/publicdomain/zero/1.0/) applies only to Mint’s [Black Stallion Horse](https://mint.gg/free-3d-models/black-stallion-horse) base mesh. [Acknowledgements and third-party references](docs/ENGINE.en.md#credits-and-licence) · [Canvas Boost licence](vendor/canvas-boost/LICENSE)
