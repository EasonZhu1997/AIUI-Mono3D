<!-- mono3d-report {"date":"未记录","version":"motion-preview-1","revision":"未记录","device":"未记录","host":"未记录","clock":"60 Hz 源帧","conditions":"固定镜头，录屏未记录","summary":"1,350 个预渲染姿势，转头需实时路径","reproduced":"未复测","files":[]} -->

# Misa motion transitions · Preview

This page covers the pre-rendered preview. [Misa Live](dynamic.en.md) renders and caches poses on the glasses.

[简体中文](motion.md) · [English](motion.en.md) · [日本語](motion.ja.md) · [Français](motion.fr.md) · [GitHub Release](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/tag/motion-preview-1)

![Misa · 4,062](../examples/characters/misa-4062/Misa.png)

## Try it

1. Download [Mono3D-Misa.html](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/motion-preview-1/Mono3D-Misa.html), save it and open it in a browser. It works offline. Switch between English, 简体中文 and 日本語 in the upper right.
2. Choose **Adaptive** and restart. Watch the target rate climb. Once neighbours are ready, select **Next** and check the number of frames available at the switch. Repeat with **Fixed 60**. Arrow keys change motion. Space pauses or resumes.
3. For RG glasses, download the [English AIX](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/motion-preview-1/Mono3D-Misa-en.aix) and install it on a compatible AIUI development device. Swipe to switch and tap to pause or resume. The glasses demo runs in adaptive mode. Compare modes in the browser.

Download [Misa.glb](https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/motion-preview-1/Misa.glb) to use the character in your own animation. The [model and eight clips](../examples/characters/misa-4062/) are available under the [MIT license](../LICENSE). Modification, redistribution and commercial use are allowed with the copyright and license notice. The mesh has 4,062 triangles, 26 joint nodes and incomplete back geometry.

## How it works

The build renders the 3D character at 60 samples per second with a fixed camera. The glasses seek to one of 1,350 poses by elapsed time. A [row decoder](../lib/rows.js) restores the exact indexed green pixels for that pose. Use a live 3D renderer for free camera motion or lighting changes. The GLB is an exchange copy. The demo uses compact pose data, so editing the GLB alone does not change the demo.

- [MotionTransition](../lib/transition.js) increases the target from 40 through 45, 50 and 55 to 60 FPS when work fits the frame budget. It favours starting the ramp during quiet motion and steps back on sustained overload. A manual switch is immediate. Prepared switches can keep the current rate.
- MotionWarmup uses idle ticks to prepare up to 12 frames each for the previous and next actions. Both share a 4 MiB image budget. Larger frames may fill it earlier. Source bytes and working memory are separate. Leaving the page releases the queue and invalidates stale loads.
- **Fixed 60** requests 60 FPS directly with the same data and all three scheduling features disabled. Canvas draws count browser submissions. The requested rate, submissions and frames displayed on glasses can differ.

## Build locally

Run in the repository root with Node.js 22 or 24. Choose new destination directories. The optional second command builds the Space example without Misa. Only the last two commands need the AIX CLI.


```sh
npm run demo:motion -- ../misa-preview
npm run demo:motion -- ../space-preview --space
aix check ../misa-preview/en
aix pack ../misa-preview/en -o ../Misa-en.aix
```

The output contains a standalone HTML file, LICENSE and four glasses projects under zh, en, ja and fr. The [shared loop](../examples/motion/player.js) shows how to integrate the player using one scheduler per display callback and a monotonic motion clock. To rebuild the optional Wasm kernels, run the commands below.


```sh
npx --package=assemblyscript@0.27.31 asc tools/rows.ts --outFile assets/rows.wasm --runtime stub --noAssert --importMemory --optimize --noExportMemory
npx --package=assemblyscript@0.27.31 asc examples/characters/misa-4062/raster.ts --outFile examples/characters/misa-4062/raster.wasm --runtime stub --noAssert --importMemory --optimize --noExportMemory
npm test
```
