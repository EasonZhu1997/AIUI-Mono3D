// Fixed camera and 40 distinct time samples. Use the current renderer, not the demo's kernel.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {transform} from '../lib/matrix.js';
import {preparePasture,stations} from '../examples/horse.js';
import {bakeSequence,SequencePlayer} from '../lib/sequence.js';
import {wrapSequence} from './sequence-asset.mjs';
import {report} from './bench-report.mjs';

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

if(process.argv.length===3&&process.argv[2]==='--json'){
  console.log(JSON.stringify(report('sequence',{passes:8,count,rows:stations.map((_,i)=>benchmark(i))}),null,2));
}else if(process.argv.length===2){
  console.log('Node '+process.version+' | 480 × 352 | '+room.mesh.length/3+' triangles | 1x');
  console.table(stations.map((_,i)=>benchmark(i)));
  console.log('Mean ms per frame including one RGBA copy. 8 × 40 per path. No canvas or display.');
}else if(['--app','--hybrid'].includes(process.argv[2])&&
  (process.argv.length===4||(process.argv.length===5&&process.argv[4]==='fr'))){
  const french=process.argv[4]==='fr';
  const hybrid=process.argv[2]==='--hybrid';
  const dir=process.argv[3];
  mkdirSync(dir);
  for(const name of ['pages/index','assets','lib','examples'])mkdirSync(join(dir,name),{recursive:true});
  const put=(file,content)=>writeFileSync(join(dir,file),content,{flag:'wx'});
  put('app.json',JSON.stringify({pages:['pages/index/index'],agentName:french
    ?(hybrid?'Mono3D Hybride':'Mono3D Lecture'):(hybrid?'Mono3D 混合渲染':'Mono3D 回放测试'),
    nativeVersion:'0.0.1',engine:'>=0.20.0'}));
  for(const name of ['lib/host-submit.js','lib/host-capabilities.js','lib/matrix.js','lib/mono3d.js','lib/pacing.js','lib/sequence.js','examples/horse.js','LICENSE'])
    put(name,read(name));
  put('assets/scene.wasm',Buffer.from(scene,'base64'));
  put('assets/mono3d.wasm',wasm);
  function asset(name,index){
    const {data,offset}=wrapSequence(bake(index).bytes);
    assert.equal(offset,16);
    assert(WebAssembly.validate(data));
    put('assets/'+name+'.wasm',data);
  }
  asset('motion',0);
  if(hybrid){
    asset('shoulder',1);
    for(const file of ['lib/hybrid.js','lib/orientation.js'])put(file,read(file));
  }
  let page=read(hybrid?'examples/hybrid.ink.in':'examples/sequence.ink.in').toString('utf8');
  if(french){
    const labels={
      '全身':'Corps','肩侧':'Épaule','准备中':'Préparation','加载失败':'Échec du chargement',
      '已结束':'Terminé','转头观察   ·   轻点回跟练':'Tournez la tête · Touchez pour revenir',
      '轻点自由观察   ·   滑动切换镜头':'Touchez pour observer · Balayez pour changer',
      '自由观察':'Vue libre','跟练':'Exercice','准备下一镜头…':'Préparation de la vue…',
      '预加载失败   ·   滑动重试':'Échec · Balayez pour réessayer',
    };
    for(const [key,value] of Object.entries(labels))page=page.replaceAll(key,value);
  }
  put('pages/index/index.ink',page);
}else throw Error('usage: node tools/sequence-bench.mjs [--json | --app|--hybrid new-directory [fr]]');
