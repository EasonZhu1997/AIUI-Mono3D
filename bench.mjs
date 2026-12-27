// Offline benchmark. Only the sample horse (geometry + animation) comes from demo.html.
// Both render paths always load the WASM module from assets/.
import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {transform} from './lib/matrix.js';
import {preparePasture, stations} from './examples/horse.js';
import {report, median} from './tools/bench-report.mjs';

const json = process.argv.includes('--json');
const read = name => readFileSync(new URL(name, import.meta.url));
const html = read('demo.html').toString('utf8');
const encoded = html.match(/const scene=.*?bytes\('([A-Za-z0-9+/=]+)'\)/);
assert(encoded, 'Missing demo model');
const {instance} = await WebAssembly.instantiate(Buffer.from(encoded[1], 'base64'), {});
const room = await preparePasture(instance.exports, read('assets/mono3d.wasm'));
if (!json) console.log('Node '+process.version+' | 480 × 352 | '+room.mesh.count+' vertices | '+room.mesh.length/3+' triangles');
function measure() {
  const rows = [];
  for (const [view,index] of [0,1,2,1].entries()) {
    const runs = [[], []];
    for (let i = -12; i < 72; ++i) {
      const t = (i+12)/15;
      const camera = transform(0,0,0,(view===3?.303:0)+.032*Math.sin(3*t),.048*Math.cos(t*2),.025*Math.sin(2.1*t));
      for (const scale of (i%2===0 ? [1,2] : [2,1])) {
        const start = performance.now();
        const visible = room.frame(camera, stations[index], t, scale);
        const duration = performance.now()-start;
        assert(visible>2500, 'Unexpected empty scene');
        if (i>=0) runs[scale-1].push(duration);
      }
    }
    for (const [s,times] of runs.entries()) {
      times.sort((a,b)=>a-b);
      const pick = p => Number(times[Math.ceil(times.length*p)-1].toFixed(3));
      rows.push({view:['body','shoulder','head','hoof'][view],sample:(s+1)+'x'+(s+1),
        frames:times.length, median_ms:pick(.5), p95_ms:pick(.95)});
    }
  }
  return rows;
}
if (json) {
  const rounds = [measure(), measure(), measure()];
  const rows = rounds[0].map((row,i)=>({...row,
    median_ms:median(rounds.map(run=>run[i].median_ms)),
    p95_ms:median(rounds.map(run=>run[i].p95_ms))}));
  console.log(JSON.stringify(report('horse-cpu',{width:480,height:352,vertices:room.mesh.count,
    triangles:room.mesh.length/3,rows,rounds}),null,2));
} else {
  console.table(measure());
  console.log('CPU rendering only. Display refresh, sensor timing and canvas transfer are excluded.');
}
