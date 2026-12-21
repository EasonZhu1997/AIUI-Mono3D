import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {FramePacer} from './lib/pacing.js';
import {reducePatch} from './lib/lod.js';
import {createTubes} from './lib/tubes.js';
import {transform} from './lib/matrix.js';
import {tubeOrbit} from './examples/tubes.js';
import {createOrbit} from './examples/orbit.js';
import {orbitTest} from './examples/replay.js';
import {formatRoundText} from './examples/lab-report.js';
import {videoStats} from './tools/video.mjs';
const wasm=readFileSync(new URL('./assets/mono3d.wasm',import.meta.url));
const points=[-1,-1,0,1,-1,0,1,1,0,-1,1,0],faces=[0,1,2,0,2,3];
function canvas(){
  const strokes=[];
  return {save(){},restore(){},clearRect(){},beginPath(){},moveTo(x,y){assert(Number.isFinite(x+y))},
    lineTo(x,y){assert(Number.isFinite(x+y))},stroke(){strokes.push(this.lineWidth)},
    createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)}},putImageData(){},strokes};
}
test('60 Hz display, 40 Hz cap with warm idle budget',()=>{
  const p=new FramePacer();
  let count=0;
  for(let i=0;i<600;i++){
    if(p.ready(i*1000/60)){
      count++;p.submit(7,i);
      assert(p.idleMs(i*1000/60+7)<=6);
    }
  }
  assert.equal(count,400);assert.equal(p.hz,40);
  assert.throws(()=>p.submit(3));
});
test('one slow callback does not lock a cold start at half rate',()=>{
  const p=new FramePacer();
  p.ready(0);p.submit(2);
  for(let i=0;i<120;i++)if(p.ready(248+i*1000/60))p.submit(7,i);
  assert.equal(p.hz,40);
});
test('stalled motion, repeated misses, recovery and reset',()=>{
  const p=new FramePacer();
  for(let i=0;i<=5;i++){assert(p.ready(34*i));p.submit(5,1)}
  assert.equal(p.hz,10);
  for(let i=12;i<360;i++)if(p.ready(i*1000/60))p.submit(5,i,false);
  assert.equal(p.hz,10);
  for(let i=360;i<2160;i++)if(p.ready(i*1000/60))p.submit(5,i,true);
  assert.equal(p.hz,40);p.reset();
  for(let i=0;i<4;i++){assert(p.ready(i*110));p.submit(1,i)}
  assert.equal(p.hz,10);assert(p.ready(1));assert.equal(p.hz,40);
});
test('sustained cost backs off while manual rate stays locked',()=>{
  const p=new FramePacer(),q=new FramePacer({rates:[30]});
  for(let t=0;t<1200;t+=1000/60)for(const r of [p,q])if(r.ready(t))r.submit(26);
  assert.equal(p.hz,30);assert.equal(q.hz,30);
  assert.throws(()=>new FramePacer({rates:[10,30]}));
  assert.throws(()=>q.ready(NaN));
});
test('collapse keeps a pinned boundary, valid indices and untouched source',()=>{
  const original=faces.slice();
  const r=reducePatch(points,faces,1,{locked:[0,2]});
  assert.equal(r.indices.length,3);
  assert.equal(r.root[0],0);assert.equal(r.root[2],2);
  assert(r.indices.every(i=>i>=0&&i<r.sources.length));
  assert.deepEqual(faces,original);assert.deepEqual(r,reducePatch(points,faces,1,{locked:[0,2]}));
  assert.equal(reducePatch(points,faces,1,{locked:[0,1,2,3]}).indices.length,6);
  assert.throws(()=>reducePatch(points,[0,2,4],1));
});
test('clip unsupported near plane, cap capacity, draw far to near',()=>{
  const c=canvas(),a=createTubes(2,250);
  a.begin();a.path([0,0,0,1,0,0],transform(),1);assert.equal(a.draw(c),0);
  const pts=[0,0,-1,0,.1,-1];a.path(pts,transform(),.1);
  a.path(pts,transform(0,0,-1),.1);
  assert.throws(()=>a.path(pts,transform(),.1));
  assert.equal(a.draw(c),2);assert.deepEqual(c.strokes,[12.5,25]);
  a.begin();assert.equal(a.draw(c),0);
  assert.equal(tubeOrbit(c)(1),96);
});
test('triangles and tubes share a clock, pinned canvas and memory',async()=>{
  const r=await createOrbit(wasm),buffer=r.memory.buffer;
  assert.deepEqual(r.triangles,[6144,1536]);
  for(const lean of [true,false]){
    for(let i=0;i<6;i++)assert(r.draw(i,lean,.04*Math.sin(i))>2500);
    assert.equal(r.memory.buffer,buffer);
  }
  let time=0;const tick=await orbitTest(wasm,canvas(),()=>time+6,()=>{},true);
  for(let i=0;i<4;i++)for(let j=0;j<4;j++)tick(time=i*10000+j*34);
  assert.deepEqual(tick(40000).map(x=>x.frames),[4,4,4,4]);
});
test('lab round report keeps units and browser drawing source',()=>{
  assert.equal(formatRoundText({mode:'原生线段',count:'96 段',limit:'固定 30',fps:'29.8',cost:'1.20',gap:'34.0'}),
    '浏览器绘制 · 原生线段 96 段 · 固定 30\n绘制 29.8 帧/秒 · 耗时 P95 1.20 ms · 间隔 P95 34.0 ms');
  assert.equal(formatRoundText({mode:'精细网格',count:'6,144 面',limit:'自动 · 最高 40',fps:'14.9',cost:'68.21',gap:'84.6'}),
    '浏览器绘制 · 精细网格 6,144 面 · 自动 · 最高 40\n绘制 14.9 帧/秒 · 耗时 P95 68.21 ms · 间隔 P95 84.6 ms');
});
test('video counts intervals and rejects duplicate timestamps',()=>{
  const t=Array.from({length:31},(_,i)=>i/30);
  assert.equal(videoStats(t).fps,30);
  assert.equal(videoStats(t,.2,.8).frames,18);
  assert.throws(()=>videoStats([0,.2,.2]));
  assert.throws(()=>videoStats([]));
});
