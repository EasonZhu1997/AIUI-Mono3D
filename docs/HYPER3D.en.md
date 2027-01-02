# Preview Hyper3D and local GLBs in monochrome green

[简体中文](HYPER3D.md) · **English** · [日本語](HYPER3D.ja.md) · [Français](HYPER3D.fr.md)

Models from the Hyper3D website, CLI, MCP or another exporter all enter through `import`. Only developer commands explicitly enabled for API access use the network. The default install, tests, examples and glasses need no Hyper3D account, SDK or key.

For offline import add `--renderer auto --pack`. Check `ink` in `mesh.json`, `aiui.readback` and, for a selected clip, `motion-aiui.readback`. Opaque models get a native turntable and selected skeletal motion. Use `--renderer wasm` for masked materials. [Migration matrix](NATIVE-INK.en.md)

**Honey · MASK**  `npm run hyper3d -- import examples/characters/monkey-v3/Honey.glb ../honey-compat --preset character --renderer wasm --clip 0`

## Offline orbit

Use Node.js 22 or 24 at the root of a checkout containing `tools/glb/hyper3d/`. The v0.21.0 release archive predates this tool. Install the existing GLB tool dependencies once. With a warm npm cache, add `--offline` to the install command.

Point directly to regular files and avoid symlinks. Keep private models and previews outside the repository. Receipts must stay outside Git worktrees for both submission and resumption.

```sh
npm ci --ignore-scripts --prefix tools/glb
npm run hyper3d -- --help
npm run hyper3d -- sample surveyor.glb
npm run hyper3d -- import surveyor.glb robot --preset prop
```

Open `robot/preview.html` directly. Pause or scrub the ten-second turn. With reduced motion enabled, press Play to start. This is an original [MIT geometry sample](../tools/glb/hyper3d/sample.mjs) with 268 triangles and 504 vertices, rendered locally in Mono3D.

![Survey robot at 22.5 degrees](images/hyper3d-surveyor.png)

Use a new output directory for each import. The source is read-only. `poster.png` shows the most illuminated of 16 views. `mesh.json` records lit pixel counts, source and mesh byte lengths and SHA-256, world bounds, scale, brightness range, triangle count and warnings.

| `--preset` | Local target | Rodin `quality_override` | PolyGen default `face_count` |
| --- | ---: | ---: | ---: |
| `prop` (default) | 300 | 500 | 300 |
| `character` | 750 | 750 | 750 |
| `coach` | 1200 | 1200 | 1200 |

Counts include instances and degenerate triangles. The importer stops above target and reports the actual count. Simplify in a DCC, choose PolyGen separately, or preview all faces with `--allow-over`. There is no automatic decimation or upload. The ceiling is 10,000 triangles and 65,536 vertices.

## Skin and motion

```sh
npm run bake:glb -- examples/characters/monkey-v3/Honey.glb --list
npm run hyper3d -- import examples/characters/monkey-v3/Honey.glb honey --preset character --clip 0
npm run hyper3d -- import examples/characters/misa-360/Misa.glb misa --preset coach --clip 0
```

Choose `--rest` for the default pose alone or `--clip N` for a zero-based embedded clip whenever a rig or animation is present. Rigging alone provides no motion. `preview.html` and `aiui/` always turn the default pose. The separate `motion.html`, `motion.png`, `motion.m3s` and `motion-aiui/` use the [existing baker](../tools/glb/scene.mjs) for translation, rotation, scale and four-weight skinning. Fixed-view replay runs at 24 fps, with a minimum of two frames and a maximum of 30 seconds. Clips with no visible change are rejected. Neither runtime retargeting to `misa28` nor a free camera on the replay is available.

- Use one GLB 2.0 scene, one embedded BIN, at most 64 MiB overall and 8 MiB JSON. Triangles can be sequential or use unsigned 8/16/32-bit indices. Expand instances, embed dependencies and decompress Draco, meshopt or KTX2 first. Sparse accessors and morph targets are rejected here. Try `bake:glb` separately for morphs.
- `mesh.bin` combines world transforms in right-handed Y-up coordinates, flips mirrored winding, centers referenced positions and normalizes the longest side to 1. Read `vertices × 16` bytes as little-endian Float32 XYZ and green intensity, then `faces × 3` little-endian Uint16 indices. The [orbit renderer](../examples/glb-preview/turntable.js) uses Mono3D area normals and luminance from material and vertex colors.
- Mesh intensity is opaque and per vertex. Base color maps or alpha cutouts trigger a baked `orbit.m3s` at 16 fps. Use UV0 and at most eight embedded PNG/JPEG textures of up to 16 MP each. Alpha uses a cutoff. Full PBR, wrapping and alpha blending are outside this preview. Each sequence is capped at 16 MiB.

## Rebuild and check

Keep `robot/aiui/.aix/agent-id` with `agent.json` when copying the project. New imports get fresh identities. Substitute `motion-aiui` for a clip. The last two commands require the local official AIX CLI 1.0.0 and an unused output name.

```sh
npm run test:hyper3d
node tools/offline-smoke.mjs robot/preview.html honey/motion.html
node skills/aiui-mono3d/scripts/check-page.mjs robot/aiui/pages/index/index.ink stage
aix check robot/aiui --format json
aix pack robot/aiui -o robot.aix
```

The manifest targets Ink `>=0.20.0`. Browser, simulated canvas and package checks cannot establish hardware display, performance or power use. Tests use mock API responses.

## Optional API v2

These commands only print a redacted plan. They do not read uploads offline. Use `--silent` to keep npm from echoing arguments. Shell history can still contain prompts and filenames. Never put keys, subscription keys or signed URLs on the command line.

```sh
npm --silent run hyper3d -- generate --prompt "small survey robot" --preset prop
npm --silent run hyper3d -- generate --image front.png --image side.jpg --preset character --tier Gen-2.5-Low
npm --silent run hyper3d -- polygen --model surveyor.glb --faces 300
npm --silent run hyper3d -- rig --model person.glb --preset coach --animation human_000017
```

- [Access](https://docs.hyper3d.ai/zh/get-started/quick-start) and [Gen-2.5](https://docs.hyper3d.ai/zh/api-specification/rodin-gen2-5). The tool explicitly requests `Gen-2.5-Extreme-Low` by default. Basic also supports `Gen-2.5-Low`. Other tiers require Full. Use up to 1024 prompt characters or 1–5 repeated PNG, JPEG or WebP images. Geometry requests use `Raw`, `glb` and no new textures.
- [PolyGen](https://docs.hyper3d.ai/zh/api-specification/polygen) requires Full and accepts `--faces 200` through `10000`. Choose `--model` (GLB, texture transfer disabled), `--asset UUID` (completed Gen-2/2.5), text or images. Download upload-based results before processing them again with `--model`.
- [Rigging](https://docs.hyper3d.ai/zh/api-specification/rigging) supports Basic or Full. `rig` requests `human` with `core` skinning from either a GLB or an owned Rodin task. Choose one compatible `human_…` animation ID or omit it for a rig only. Other skeletons and custom clips can be prepared in the official tools. Custom motions must already match the skeleton.
- For a deliberate upload and billable submission, supply `RODIN_API_KEY` securely through the developer environment. Append `--online --confirm-charge --job "$HOME/one.rodin-job.json"` to one command. Use a new file outside Git. Uploads total at most 64 MiB. The private receipt contains a sensitive subscription key and is created with mode 0600. Never share it. An empty receipt after a failure means you should check the dashboard before submitting anything else. Submissions are never retried.

Resume a task using the same receipt or a private v2 JSON containing the original top-level `uuid` and `jobs.subscription_key`. Keep `jobs.uuids` if provided. Exclude credentials and signed links. Only `--online` enables requests.

```sh
npm --silent run hyper3d -- status --job "$HOME/one.rodin-job.json" --online
npm --silent run hyper3d -- download --job "$HOME/one.rodin-job.json" --online --out received --timeout 300
```

[Status](https://docs.hyper3d.ai/zh/api-specification/check-status) starts after 5 s. `status` checks once. `download` polls with backoff and respects `Retry-After`. Failure, empty or unknown jobs and [body errors](https://docs.hyper3d.ai/zh/api-specification/errors) including HTTP 201 stop the operation. All jobs must be Done before [download](https://docs.hyper3d.ai/zh/api-specification/download-results) with the top-level UUID. Resume after timeout with the same file. Use `--file NAME.glb` to select among multiple GLBs.

Only Hyper3D HTTPS hosts are allowed by default. `--cdn-host` can explicitly pin one trusted hostname under `amazonaws.com`, `cloudfront.net` or `aliyuncs.com`. Redirects are rejected. File GETs carry no Bearer token. For other origins, download manually from the official site. `received/source.glb` is preserved. If `received/preview/` fails the budget or clip check, run local `import` on that source.

## Existing official tools

With the [official CLI](https://docs.hyper3d.ai/zh/get-started/use-cli), check `hyper3d auth status`. Once you accept charges, use `hyper3d generate --prompt "small robot" --format glb`, then `hyper3d poll "$ID" --timeout 300` and `hyper3d result "$ID"`. Keep download links private. Official generation IDs and local receipts are distinct.

For an already authorized [HTTP MCP workspace](https://docs.hyper3d.ai/zh/get-started/use-mcp), request `rodin_list_animation_presets` first. Approve any paid operation separately, request a single submission, poll its ID and save the GLB. Mono3D does not configure MCP. In either case, run `npm run hyper3d -- import model.glb my-view --preset character` and add `--rest` or `--clip 0` as needed. Check rights before uploading or distributing.
