# Optional Gym segment clipping

From a source checkout with Node 22 or 24 and the existing
[misa-live](../../examples/characters/misa-live/package.json) AssemblyScript
0.27.31 dependency available locally, run the following at the repository root.
Use a new destination for each export and leave `MONO3D_LOCAL_GYM` unset for the
public outfits. The locale may be `zh`, `en`, `ja` or `fr`.

```sh
node tools/gym-present/verify-segments.mjs
node tools/gym-present/segments.mjs ./gym-clipped zh
node tools/gym.mjs ./gym-stock zh
```

The second command compiles one 480 × 352 kernel in memory for three outfits
and writes an offline project. It adds no runtime dependencies, cache, or Wasm
memory pages. The last command selects the stock build for comparison or
rollback. The regular build, HD viewer and checked-in Wasm stay unchanged.

The optional kernel keeps the existing endpoint projection, near-plane rule
and sample count. For finite projected deltas and at least 16 samples, the
original rounded coordinate is monotone along each axis. A binary search at
each crossed edge intersects the two half-open ranges of visible sample
indices. Each search takes at most 13 probes for the 4096-sample cap. The
loop still computes `t` from the original index and denominator, in order, so
the same pixels compete for depth and ties keep the first writer. Fully
visible runs need no searches. Short runs and overflow use the stock loop.

The check compares the exported actors with the stock actors across all color
and depth bytes and checks submissions with a simulated clock and camera.
Short or barely clipped lines can cost more. Measure the chosen target and
scene separately before adopting this build.
