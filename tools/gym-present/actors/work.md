# Count work in a local Gym export

Use Node 22 or 24 from the source root. Use a fresh directory and leave
`MONO3D_LOCAL_GYM` unset. This control counts the standard 480 × 352 boxing
actor and compares two independent copies of it.

```sh
out=$(mktemp -d)
node tools/gym.mjs "$out/gym-stock" zh
node tools/gym-present/actors/work.mjs . "$out/gym-stock" > "$out/work.jsonl"
node --test tools/gym.test.mjs
```

The first argument identifies the checkout containing this tool. Subsequent
arguments are project directories. If you have a matching 1× segment-clipped
export, pass its directory instead of the stock one or after it. No compiler
or live host is needed for the comparison. Use local projects you trust.
The tool reads only `assets/boxing.wasm` and `assets/motion.wasm` from each.
It checks both digests before parsing the actor and never imports project code.

Only the pinned stock and clipped actors are supported. Both use ABI 1, 25
memory pages, 999 vertices and 1,152 faces. Counter storage starts at byte
170,000 in each private copy, after the projected vertices and before the
index table. A change to the kernel or mesh requires a new layout review.
The export and checked-in Wasm are never modified.

Each project produces 44 JSON lines. `project` is a one-based argument index.
`variant` identifies the checked build. The seven ordinary views include
rope motion, partial visibility, roll and a turn away. The 37 synthetic
scenes use 380 segments each to cover the length threshold, a corner at the
unsampled endpoint, a single point and nearly visible lines. Every scene runs
with and without the room and rope. Both full color and full depth buffers
must match an uninstrumented stock draw byte for byte.

Each pair lists stock first and the selected export second. `total` counts
executed Wasm instructions, excluding block delimiters and the counters.
`actor` disables the room and rope. `scene` subtracts actor from total.
`div` counts f32 divisions and `stores` counts f32 stores in the full draw.
`savedPct` and `scenePct` give relative reductions for the total and scene.
A bulk memory clear counts once. These counts measure work in the Wasm
instruction stream. They cannot establish elapsed time, CPU load or frame rate.
