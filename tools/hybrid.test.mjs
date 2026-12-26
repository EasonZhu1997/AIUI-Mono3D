import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {makeCube} from '../examples/cube.js';
import {transform} from '../lib/matrix.js';
import {bakeSequence,SequencePlayer} from '../lib/sequence.js';
import {HybridPlayer} from '../lib/hybrid.js';
import {FramePacer} from '../lib/pacing.js';
import {wrapSequence} from './sequence-asset.mjs';

const kernel=readFileSync(new URL('../assets/mono3d.wasm',import.meta.url));
const tiny=(value=0)=>bakeSequence({width:2,height:2,count:2,draw:i=>new Uint8Array(16).fill(i+value)});

test('adaptive keys are optimal for all legal placements, including cuts and empty poses',()=>{
  for(const values of [[5,6,0,1,2,3,2,11],[8,8,8,8,8,8,8,8],[0,4,1,0,1,2,0,5]]){
    const count=values.length;
    const draw=i=>new Uint8Array(64).fill(255,0,4*values[i]);
    const options={width:16,height:1,count,draw};
    for(let bound=1;bound<=count;bound++){
      const encoded=bakeSequence({...options,keyInterval:'auto',maxKeyInterval:bound});
      const p=new SequencePlayer(encoded);
      let optimum=Infinity;
      for(let mask=1;mask<1<<count;mask+=2){
        let last=0,words=0;
        for(let i=0;i<count;i++){
          if(mask>>i&1){last=i;words+=values[i];}
          else words+=Math.abs(values[i]-values[i-1]);
          if(i-last>=bound)words=Infinity;
        }
        optimum=Math.min(optimum,words);
      }
      assert.equal(p.offsets[count],optimum);
      for(const i of [7,0,4,1,6,5,2,3,0]){
        assert(i-p.keyAt(i)<bound);
        assert.deepEqual(p.seek(i),draw(i));
      }
      assert.throws(()=>bakeSequence({...options,keyInterval:'auto',maxKeyInterval:bound,
        maxBytes:encoded.length-1}),/budget/);
    }
  }
});

test('a 47-frame loop avoids the extra frame-40 key without resampling',()=>{
  const pixels=new Uint8Array(480*4).fill(255);
  const draw=i=>{pixels[3]=i;return pixels;};
  const opts={width:480,height:1,count:47,draw};
  const fixed=bakeSequence(opts);
  let calls=0;
  const bytes=bakeSequence({...opts,keyInterval:'auto',draw(i){calls++;return draw(i);}});
  assert.equal(calls,47);assert(bytes.length<fixed.length);
  const p=new SequencePlayer(bytes);
  assert.equal(p.keyAt(46),0);
  for(let i=0;i<94;i++)assert.deepEqual(p.seek(i%47),draw(i%47));
});

test('irregular keys do not corrupt input, partial output or malformed offsets',()=>{
  const pixels=new Uint8Array(160);
  const bytes=bakeSequence({width:40,height:1,count:9,keyInterval:'auto',maxKeyInterval:4,
    draw(i){pixels.fill(i===3||i===5?0:1);return pixels;}});
  const original=bytes.slice(),p=new SequencePlayer(bytes);
  assert.equal(Buffer.from(bytes.subarray(0,4)).toString(),'M3S2');
  assert.deepEqual(bytes,original);
  assert.equal(p.prime(1),false);
  assert.deepEqual(p.seek(3),new Uint8Array(160));
  assert(p.seek(8).every(v=>v===1));
  assert.throws(()=>p.prime(0),RangeError);
  const bad=bytes.slice();
  bad[1043]&=127;
  assert.throws(()=>new SequencePlayer(bad),/spacing/);
  const tooFar=bytes.slice();
  new Uint16Array(tooFar.buffer)[6]=1;
  assert.throws(()=>new SequencePlayer(tooFar),/spacing/);
});

test('live and replay use the same clock, even after an observation crosses the loop',async()=>{
  const draw=await makeCube(kernel);
  const bytes=bakeSequence({count:16,draw:(i,t)=>draw(t)});
  const h=new HybridPlayer(new SequencePlayer(bytes),draw);
  const look=transform(0,0,0,0,.12);
  for(const [ms,cam] of [[0,null],[150,look],[175,null],[425,look],[500,null],[800,null]]){
    assert.deepEqual(h.frame(ms,cam),draw((ms%400)/1000,cam));
    assert.equal(h.mode,cam?'live':'replay');
  }
});

test('deduplicated preload yields to the pacer, never damages the current picture and swaps atomically',async()=>{
  let time=0,reads=0;
  const pacer=new FramePacer(),h=new HybridPlayer(new SequencePlayer(tiny()),()=>0,{now:()=>time++});
  const current=h.frame(25),copy=current.slice();
  const clip=bakeSequence({count:1,draw:()=>new Uint8Array(480*352*4).fill(25)});
  const first=h.preload('feed',async()=>{reads++;return clip;},()=>9);
  assert.equal(h.preload('feed',()=>null),first);assert(await first);
  assert.equal(reads,1);
  assert.equal(h.idle(0),false);
  assert.equal(h.activate('feed'),false);
  assert(pacer.ready(0));
  assert.equal(h.idle(pacer.idleMs(time)),false);
  pacer.submit(time);
  assert.deepEqual(current,copy);
  let n=0;
  while(!h.idle(4))assert(++n<200);
  assert.equal(h.activate('walk'),false);
  assert(h.activate('feed'));assert(!h.next);
  assert.equal(h.player.index,0);assert(h.frame(0).every(v=>v===25));
  assert.equal(h.frame(0,transform()),9);
});

test('cancel, stale completions, errors, retry and the preload size limit',async()=>{
  const h=new HybridPlayer(new SequencePlayer(tiny()),()=>0,{maxPreloadBytes:2048});
  let release;
  const old=h.preload('slow',()=>new Promise(r=>{release=r;}));
  await Promise.resolve();
  await h.preload('new',async()=>tiny(2));
  release(tiny(1));assert.equal(await old,false);
  assert(h.idle(10));assert(h.activate('new'));assert.equal(h.frame(0)[0],2);
  const hidden=h.preload('hidden',()=>assert.fail());
  h.cancel();assert.equal(await hidden,false);
  await assert.rejects(h.preload('invalid',()=>new Uint8Array(2049)),/limit/);
  await assert.rejects(h.preload('invalid',()=>Promise.reject(Error('read'))),/read/);
  await h.preload('bad',()=>new Uint8Array(4));
  assert.throws(()=>h.idle(1),RangeError);assert.equal(h.next,null);
  assert.equal(h.frame(0)[0],2);
});

test('hybrid Ink sample carries two independent, decodable views and a live scene',t=>{
  const root=mkdtempSync(join(tmpdir(),'hybrid-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const dest=join(root,'app');
  execFileSync(process.execPath,[fileURLToPath(new URL('sequence-bench.mjs',import.meta.url)),'--hybrid',dest]);
  const frame=name=>new SequencePlayer(readFileSync(join(dest,'assets',name+'.wasm')).subarray(16)).seek(0);
  assert.notEqual(Buffer.compare(frame('motion'),frame('shoulder')),0);
  assert(WebAssembly.validate(readFileSync(join(dest,'assets/scene.wasm'))));
  for(const length of [1,16379,2**21-5,2**21-4]){
    const b=new Uint8Array(length).fill(9);
    const {data,offset}=wrapSequence(b);
    assert.equal(offset%4,0);
    const section=WebAssembly.Module.customSections(new WebAssembly.Module(data),'M3S')[0];
    assert.deepEqual(new Uint8Array(section),b);
  }
});

test('fractional millisecond loop periods keep live and replay aligned at every boundary',()=>{
  for(const [count,fps] of [[7,60],[16,60],[13,24],[17,59],[50,60],[61,120]]){
    const bytes=bakeSequence({width:1,height:1,count,fps,draw:i=>Uint8Array.of(i,0,0,0)});
    const h=new HybridPlayer(new SequencePlayer(bytes),seconds=>seconds);
    const camera=transform();
    for(let frame=1;frame<=count*100;frame++){
      const t=frame*1000/fps;
      assert.equal(h.frame(t)[0],frame%count,'at '+t+' ms');
      assert.equal(h.frame(t,camera),frame%count/fps);
      assert.equal(h.frame(t-.001)[0],(frame-1)%count);
    }
    assert.equal(h.frame(1000*count)[0],0);
    assert(Number.isFinite(h.frame(Number.MAX_VALUE,camera)));
  }
});

test('unaligned preload releases its input after parsing and can finish in later slices',async()=>{
  const h=new HybridPlayer(new SequencePlayer(tiny()),()=>0,{now:()=>0});
  const clip=bakeSequence({count:1,draw:()=>new Uint8Array(480*352*4).fill(33)});
  const padded=new Uint8Array(clip.length+1);
  padded.set(clip,1);
  await h.preload('next',()=>padded.subarray(1));
  assert.equal(h.idle(4),false);
  assert.notEqual(h.next.player.ops.buffer,padded.buffer);
  assert.ok(!h.next.bytes);
  for(let i=0;i<12&&!h.next.ready;i++)h.idle(4);
  assert(h.activate('next'));
  assert(h.frame(0).every(v=>v===33));
});
