// Offline benchmark. Only the sample horse (geometry + animation) comes from demo.html.
// Add --tubes for the depth-pass rings, --phases for stage medians, or
// --jog for the separate eye-v3 workload (requires npm run setup:tests).
import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {transform,product} from './lib/matrix.js';
import {preparePasture, stations} from './examples/horse.js';
import {report, median} from './tools/bench-report.mjs';

const json = process.argv.includes('--json');
const phases = process.argv.includes('--phases');
const tubes = process.argv.includes('--tubes');
const jog = process.argv.slice(2).find(a=>a==='--jog'||a.startsWith('--jog='));
const windowArg = process.argv.slice(2).find(a=>a.startsWith('--jog-window='));
if (windowArg) assert(jog?.startsWith('--jog='),'--jog-window requires a recorded --jog=trace.json');
const read = name => readFileSync(new URL(name, import.meta.url));
const html = read('demo.html').toString('utf8');
const encoded = html.match(/const scene=.*?bytes\('([A-Za-z0-9+/=]+)'\)/);
assert(encoded, 'Missing demo model');
const {instance} = await WebAssembly.instantiate(Buffer.from(encoded[1], 'base64'), {});
const room = await preparePasture(instance.exports, read('assets/mono3d.wasm'));
if (!json) console.log('Node '+process.version+' | 480 × 352 | '+room.mesh.count+' vertices | '+room.mesh.length/3+' triangles');

// Instrument the benchmark-owned renderer only on request. Keep the usual
// frame call, including deformation before begin() and one finish per pass.
function observe(renderer) {
  if (!phases) return null;
  const {begin,finish} = renderer;
  let clearing,drawing,resolving,done;
  renderer.begin = function(scale) {
    clearing = performance.now();
    begin.call(this,scale);
    drawing = performance.now();
  };
  renderer.finish = function() {
    resolving = performance.now();
    const visible = finish.call(this);
    done = performance.now();
    return visible;
  };
  return start=>[clearing-start,drawing-clearing,resolving-drawing,done-resolving];
}
const horsePhases = observe(room.renderer);
function summarize(view,scale,times,stages) {
  times.sort((a,b)=>a-b);
  const pick = p => Number(times[Math.ceil(times.length*p)-1].toFixed(3));
  const row = {view,sample:scale+'x'+scale,frames:times.length,median_ms:pick(.5),p95_ms:pick(.95)};
  if (phases) {
    row.p99_ms = pick(.99);
    for (const [i,key] of ['prepare_ms','clear_ms','draw_ms','finish_ms'].entries()) {
      const values = stages.map(t=>t[i]).sort((a,b)=>a-b);
      row[key] = Number(values[Math.ceil(values.length/2)-1].toFixed(6));
    }
  }
  return row;
}
function measure() {
  const rows = [];
  for (const [view,index] of [0,1,2,1].entries()) {
    const runs = [[], []];
    const stages = [[], []];
    for (let i = -12; i < 72; ++i) {
      const t = (i+12)/15;
      const camera = transform(0,0,0,(view===3?.303:0)+.032*Math.sin(3*t),.048*Math.cos(t*2),.025*Math.sin(2.1*t));
      for (const scale of (i%2===0 ? [1,2] : [2,1])) {
        const start = performance.now();
        const visible = room.frame(camera, stations[index], t, scale);
        const duration = performance.now()-start;
        assert(visible>2500, 'Unexpected empty scene');
        if (i>=0) runs[scale-1].push(duration);
        if (i>=0 && horsePhases) stages[scale-1].push(horsePhases(start));
      }
    }
    for (const [s,times] of runs.entries()) {
      rows.push(summarize(['body','shoulder','head','hoof'][view],s+1,times,stages[s]));
    }
  }
  return rows;
}
async function ringWorkload() {
  const {loadMono3D,workBytes} = await import('./lib/mono3d.js');
  const {createDepthPass} = await import('./lib/depth-pass.js');
  const {createTubes} = await import('./lib/tubes.js');
  const {rings,pose} = await import('./examples/orbit.js');
  const memory = new WebAssembly.Memory({initial:80,maximum:80});
  const renderer = await loadMono3D(read('assets/mono3d.wasm'),memory,65536,65536+workBytes(2));
  const clock = observe(renderer), pass = createDepthPass(renderer), focal = 1110.9;
  return function measureRings() {
    const rows = [];
    for (const steps of [24,48]) for (const scale of [1,2]) {
      const queue = createTubes(4*steps,focal,{depth:pass,vertices:4096});
      const loops = rings.map(([radius])=>{
        const points = new Float32Array(3*steps);
        for (let i=0;i<steps;i++) {
          const a = i*2*Math.PI/steps;
          points[i*3] = radius*Math.cos(a);
          points[i*3+1] = radius*Math.sin(a);
        }
        return points;
      });
      const times = [],stages = [];
      for (let f=-20;f<120;f++) {
        let count;
        const start = performance.now();
        pass.renderPose(null,{},null,()=>{
          queue.begin();
          const view = transform(0,0,0,0,.05*Math.sin(f*.05));
          rings.forEach((g,i)=>queue.path(loops[i],product(view,pose(i,f/30)),2*g[1],g[2],true));
          count = queue.draw();
        },{scale,focal});
        const duration = performance.now()-start;
        assert.equal(count,4*steps);
        assert(renderer.pixels.some(v=>v!==0),'Unexpected empty rings');
        if (f>=0) {
          times.push(duration);
          if (clock) stages.push(clock(start));
        }
      }
      rows.push(summarize('rings-'+4*steps,scale,times,stages));
    }
    return rows;
  };
}
function run(measure) {
  if (!json) return console.table(measure());
  const rounds = [measure(),measure(),measure()];
  const rows = rounds[0].map((first,i)=>{
    const row = {...first};
    for (const key of Object.keys(row)) {
      if (key.endsWith('_ms')) row[key] = median(rounds.map(run=>run[i][key]));
    }
    return row;
  });
  return {rows,rounds};
}
const result = {width:480,height:352,vertices:room.mesh.count,triangles:room.mesh.length/3,...run(measure)};
if (tubes) result.tubes = run(await ringWorkload());
if (jog) {
  const {measureJog} = await import('./tools/bench-jog.mjs');
  result.jog = measureJog(jog==='--jog'?null:jog.slice(6),windowArg?.slice('--jog-window='.length));
  if (!json) {
    console.log('R2 Jog | '+result.jog.source+' | simulated synchronous canvas, ms. No device or layer timing.');
    if (result.jog.selected) console.log('Submission window (ms)',result.jog.windowMs,'history',result.jog.history,'selected',result.jog.selected);
    console.table(result.jog.rows);
  }
}
if (json) console.log(JSON.stringify(report('horse-cpu',result),null,2));
else {
  console.log('Horse and ring timings cover CPU rendering only. Display refresh, sensor timing and canvas transfer are excluded.');
}
