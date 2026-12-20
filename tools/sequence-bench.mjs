// Fixed camera and 40 distinct time samples. Use the current renderer, not the demo's kernel.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {transform} from '../lib/matrix.js';
import {preparePasture,stations} from '../examples/horse.js';
import {bakeSequence,SequencePlayer} from '../lib/sequence.js';

const read=file=>readFileSync(new URL('../'+file,import.meta.url));
const scene=read('demo.html').toString().match(/const scene=.*?bytes\('([A-Za-z0-9+/=]+)'\)/)[1];
const wasm=read('assets/mono3d.wasm');
const {instance}=await WebAssembly.instantiate(Buffer.from(scene,'base64'),{});
const room=await preparePasture(instance.exports,wasm);
const camera=transform(),count=40;
function bake(view){
  function draw(i){
    room.frame(camera,stations[view],i/40,1);
    return room.renderer.pixels;
  }
  const start=performance.now();
  const bytes=bakeSequence({count,draw});
  const bakeMs=performance.now()-start;
  const player=new SequencePlayer(bytes);
  const previous=new Uint8Array(player.pixels.length);
  for(let i=0;i<count;i++){
    const pixels=player.seek(i);
    assert.equal(Buffer.compare(pixels,draw(i)),0,'pixels differ at '+i);
    assert.notEqual(Buffer.compare(pixels,previous),0,'duplicate pose at '+i);
    previous.set(pixels);
  }
  assert.equal(Buffer.compare(player.seek(0),draw(0)),0,'loop seam mismatch');
  return {bytes,bakeMs,draw,player};
}
function benchmark(view){
  const {bytes,bakeMs,draw,player}=bake(view);
  const paths=[draw,i=>player.seek(i)], samples=[[],[]];
  const dst=new Uint8Array(player.pixels.length);
  for(let pass=-2;pass<8;pass++){
    for(const k of (pass%2?[1,0]:[0,1])){
      const begin=performance.now();
      for(let i=0;i<count;i++)dst.set(paths[k](i));
      if(pass>=0)samples[k].push((performance.now()-begin)/count);
    }
  }
  const [live,replay]=samples.map(a=>Number((a.reduce((x,y)=>x+y)/a.length).toFixed(4)));
  return {view:['body','shoulder','head'][view],bytes:bytes.length,bake_ms:+bakeMs.toFixed(2),
    live_ms:live,replay_ms:replay};
}

if(process.argv.length===2){
  console.log('Node '+process.version+' | 480 × 352 | '+room.mesh.length/3+' triangles | 1x');
  console.table(stations.map((_,i)=>benchmark(i)));
  console.log('Mean ms per frame including one RGBA copy. 8 × 40 per path. No canvas or display.');
}else if(process.argv[2]==='--app'&&process.argv.length===4){
  const dir=process.argv[3];
  mkdirSync(dir);
  for(const name of ['pages/index','assets','lib','examples'])mkdirSync(join(dir,name),{recursive:true});
  const put=(file,content)=>writeFileSync(join(dir,file),content,{flag:'wx'});
  put('app.json',JSON.stringify({pages:['pages/index/index'],agentName:'Mono3D 回放测试',
    nativeVersion:'0.0.1',engine:'>=0.20.0'}));
  for(const name of ['lib/matrix.js','lib/mono3d.js','lib/pacing.js','lib/sequence.js','examples/horse.js','LICENSE'])
    put(name,read(name));
  put('assets/scene.wasm',Buffer.from(scene,'base64'));
  put('assets/mono3d.wasm',wasm);
  // Ink imports .wasm as binary assets. Wrap the clip in a valid, data-only
  // Wasm custom section named M3S, keeping its payload aligned at byte 16.
  const clip=bake(0).bytes, n=clip.length+4;
  assert(n>=16384&&n<2097152);
  const prefix=Buffer.from([0,97,115,109,1,0,0,0,0,128|(n&127),128|((n>>7)&127),n>>14,3,77,51,83]);
  const asset=Buffer.concat([prefix,clip]);
  assert(WebAssembly.validate(asset));
  put('assets/motion.wasm',asset);
  put('pages/index/index.ink',read('examples/sequence.ink.in'));
}else throw Error('usage: node tools/sequence-bench.mjs [--app new-directory]');
