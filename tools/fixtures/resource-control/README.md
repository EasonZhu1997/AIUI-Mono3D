# Resource allocation control

These two text files are unmodified Mono3D 0.16.1 sources from experiment `4255309bb8f91bfeb758620f9d3c328cdfaf527b`, immediately before the resource Promise changes. They are covered by the project's [MIT license](../../../LICENSE). The ID identifies a historical experiment. It does not need to resolve in a public checkout.

| Original file | Bytes | SHA-256 |
| --- | ---: | --- |
| `lib/asset-io.js` | 11209 | `01dff651b62a25d60cd135b291194b34dda9eb5a4c5270e01b25dd667e3b8abc` |
| `lib/assets.js` | 15124 | `1034969df67dbdd0d56d453678ccbe244f9abc2bbd385074091b2a3c9b22001f` |

Only [the benchmark](../../resource-promises.mjs) uses these files. It verifies their hashes and writes isolated copies in a temporary directory before importing them. The published API, offline pages and AIX builds use the current modules. The fixtures exclude generated assets. Preserve the original LF bytes.

Run `node tools/resource-promises.mjs trace --base 4255309` and `node tools/resource-promises.mjs timing --base 4255309` in separate processes. The default uses the same control. The output records hashes for both sides. Other explicit commit IDs use local Git and must identify trusted code with the same resource counters and pressure API. The original public baseline `4f6fe35` predates these counters and cannot stand in for this experiment.
