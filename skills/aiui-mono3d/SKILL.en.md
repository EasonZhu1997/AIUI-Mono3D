# AIUI Mono3D · Quick start

[简体中文](SKILL.md) · **English** · [日本語](SKILL.ja.md) · [Français](SKILL.fr.md)

Choose a local preview, a drawing layer for an existing page, or a separate scene. Keep the host’s app identity, controls and frame loop. A preview requires no deployment.

Native projects need the full repository. The standalone skill keeps its Canvas templates. `node tools/create-starters.mjs ./native en --projects --renderer=auto` · [Migration matrix](../../docs/NATIVE-INK.en.md)

## Standalone skill

Use Node.js 22 or 24. Replace `<skill>` with this directory and choose a new folder under an existing parent. The generator uses the Node standard library. Its UI supports `--lang zh` (default) and `--lang fr` only.

```sh
node "<skill>/scripts/create.mjs" ./mono3d-demo --style misa
node "<skill>/scripts/check-page.mjs" ./mono3d-demo/app/pages/index/index.ink stage
```

Open `mono3d-demo/preview.html` offline. Compare `misa`, `monkey`, `space` and `tianyi`, pause, rotate and resume. In `mono3d-demo/app`, tap or press Enter to switch styles. The four characters share a running pose. The target is 40 FPS by default. Set `--fps` to an integer from 1 to 240 when needed. Actual speed depends on the host.

## Existing page

Run [check-page.mjs](scripts/check-page.mjs) on your own HTML or Ink file and pass its canvas id if needed. Copy `mono3d-runner.js` and `LICENSE`. Create one `createRunner(ctx, 'misa')`, then call `runner.draw(elapsedMs / 1000, 0)` after the background and before the HUD. The second argument is yaw in radians. Call `runner.setStyle('space')` to change the appearance.

Choose the [static Canvas layer](references/pages.md#static) or [dedicated Ink canvas](references/pages.md#ink). The host clears once, submits once if needed, stops callbacks when hidden and resets the time origin on return. Keep the 480 × 352 aspect ratio. Check that the old controls still work and repeated visits do not speed up playback.

## Repository checkout

From the root, run `node tools/create-starters.mjs ./starters en --projects` then `node tools/check-starter-projects.mjs ./starters/projects`. Use the [3DoF Cube](references/pages.md#cube), [Gym coach](references/pages.md#gym) or [Stage training and menu](references/pages.md#stage). The [engine guide](references/engine.en.md) explains the host inputs. See [integration](../../docs/INTEGRATION.en.md) for migration.

Try the [three interaction templates](references/interaction-lab.md) for coaching, a spatial tour and a menu. They simulate head orientation locally. The JSON export contains configuration only, with no assets.

The [home page](../../index.html) opens Gym. For tai chi alone, run `npm run preview:taichi -- ../Misa-TaiChi.html en`. Check [asset rights](../../examples/characters/misa-taichi/ASSETS.md). For full rotation see [Misa 360](../../examples/characters/misa-360/README.md).

With an existing local AIX CLI, `aix check ./mono3d-demo/app` checks the example. Record offline, simulated and hardware evidence separately. See [local builds](../../docs/RELEASE.en.md).
