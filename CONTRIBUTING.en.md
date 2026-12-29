# Contributing to Mono3D

[简体中文](CONTRIBUTING.md) · **English** · [日本語](CONTRIBUTING.ja.md) · [Français](CONTRIBUTING.fr.md) · [Project overview](README.en.md)

You can contribute from a browser. Extract the repository and use Node.js 22 or 24 at the root. Run `npm run setup:tests` followed by `npm test`, then open [recording.html](recording.html). The project uses the [MIT licence](LICENSE). Share only code and assets you have permission to publish.

## Your first pull request

[Issue #1](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/1) asks for a button that copies the current run’s performance data. The lab template is [examples/lab.html.in](examples/lab.html.in).

1. Check the issue for work in progress. Leave a comment if you plan to work on it, or browse [other starter issues](https://github.com/EasonZhu1997/AIUI-Mono3D/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22).
2. Fork the repository, clone your fork and branch from the latest `main`. Run the checks below and push the branch to your fork.
3. Open a pull request against `main` in `EasonZhu1997/AIUI-Mono3D`. Describe how to reproduce the problem and verify the fix. If the change fully resolves an issue, include a closing reference such as `Closes #1`.

## Ideas for experiments

- **Occlusion.** Pause the rings and find an angle where midpoint sorting and per-pixel depth testing disagree. Try splitting segments near intersections. Compare screenshots, segment counts and render times at the same angle.
- **Preparing the next pose.** Use `FramePacer.idleMs` for small tasks with deadlines. Simulate delayed wake-ups, lost callbacks and rapid motion changes. Record missed deadlines and the longest wait.
- **Rasterization.** Try skipping empty regions or reducing colour and depth writes in MoonBit. Check pixel positions and occlusion at 1× and 2×. Include reproducible timings.

## Before submitting

- Keep each commit focused and include a small regression test.
- After JS changes, run `npm run demo`, `npm test` and `npm run bench`. Edit the templates in `examples/` and commit both generated recording files. Run `npm run check:offline` to verify the generated files against the source.
- Run `npm run bench:compare -- ../baseline` with a trusted local source snapshot. The benchmark alternates both versions and checks RGBA, lit counts and adaptive sequence bytes. Add `--glb` for three more models when both copies have the dependencies in `tools/glb`. Timings measure local CPU work only.
- After MoonBit changes, follow the [kernel build instructions](README.en.md#building-the-kernel). Include the source and updated `assets/mono3d.wasm`. Use the command-line benchmark to exercise the current kernel. Run `npm run demo` and include the synchronized horse page, `demo.html`.
- Use the same scene and device for both versions, then reverse the order. Report browser, ordinary recording and AR camera recording separately. If you tested only on a computer, say so. Keep the motion intact. Repeating frames or skipping poses invalidates a comparison.

## Reporting a performance problem

You can [open a report](https://github.com/EasonZhu1997/AIUI-Mono3D/issues/new?template=performance.md) with just a short reproduction. The following details help others repeat the test.

- Commit, device or browser, runtime and reproduction steps. Can you reproduce it with the cube or rings?
- Triangles, line segments, sampling mode, target FPS, fixed or moving view, cold or sustained run and recording mode.
- Sample start and end times, motion transitions, draw FPS, P95 render time, longest frame gap and optional video FPS. See the [recording guide](reports/recording.en.md).
- Expected and actual results. Remove device serial numbers, account information, absolute paths, tokens, sensitive footage, proprietary packages and assets you cannot redistribute. A simple geometric reproduction is ideal.
