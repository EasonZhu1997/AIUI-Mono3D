import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {makeCube} from '../examples/cube.js';
import {bakeSequence,SequencePlayer} from '../lib/sequence.js';

test('real Mono3D pixels, reused framebuffer, skips, loop and backwards seeks',async()=>{
  const wasm=readFileSync(new URL('../assets/mono3d.wasm',import.meta.url));
  const cube=await makeCube(wasm);
  let calls=0;
  const bytes=bakeSequence({count:11,keyInterval:4,draw(i,t){
    assert.equal(i,calls++);assert.equal(t,i/40);
    return cube(t);
  }});
  assert.equal(calls,11);
  const target=new Uint8ClampedArray(480*352*4);
  target.fill(121);
  const p=new SequencePlayer(bytes,target);
  assert.deepEqual([p.width,p.height,p.count,p.fps,p.keyInterval],[480,352,11,40,4]);
  for(const i of [0,1,3,4,7,8,10,0,0,5,2,9,6,10,0]){
    const frame=p.seek(i);
    assert.equal(frame.buffer,target.buffer);
    assert.equal(Buffer.compare(frame,cube(i/40)),0,'frame '+i);
    assert.equal(p.index,i);
  }
});

test('256 colours, long skips, erasure and unchanged frames',()=>{
  const words=new Uint32Array(480*352);
  const frames=[];
  for(let i=0;i<255;i++)words[i]=0xff000000+i;
  // Erasing pixel 510 on frame 1 requires colour 255 after 255 skipped pixels.
  words[510]=0xff000000;
  frames.push(words.slice());
  words.fill(0);words[words.length-1]=0xff000001;
  frames.push(words.slice(),words.slice());
  const clip=bakeSequence({count:3,draw:i=>new Uint8Array(frames[i].buffer)});
  const padded=new Uint8Array(clip.length+3);
  padded.set(clip,3);
  const p=new SequencePlayer(padded.subarray(3));
  for(const i of [0,1,2,0,2,1,0])assert.deepEqual(new Uint32Array(p.seek(i).buffer),frames[i]);
});

test('loop delta is small even when the first pose fills the screen',()=>{
  const data=new Uint8Array(480*352*4).fill(255);
  const clip=bakeSequence({count:2,draw(i){data[data.length-1]=i;return data;}});
  const p=new SequencePlayer(clip);
  assert(clip.length<480*352*2+1200);
  assert.equal(p.seek(1).at(-1),1);
  assert.equal(p.seek(0).at(-1),0);
});

test('storage limit, palette overflow, invalid source and frame indices',()=>{
  const options={width:1,height:1,count:1,draw:()=>new Uint8Array([1,2,3,4])};
  const bytes=bakeSequence(options);
  assert.deepEqual(bakeSequence({...options,maxBytes:bytes.length}),bytes);
  assert.throws(()=>bakeSequence({...options,maxBytes:bytes.length-1}),/budget/);
  assert.throws(()=>bakeSequence({...options,width:0}),RangeError);
  assert.throws(()=>bakeSequence({...options,fps:0}),RangeError);
  assert.throws(()=>bakeSequence({...options,keyInterval:-1}),RangeError);
  assert.throws(()=>bakeSequence({...options,width:2}),/RGBA/);
  const tooMany=Uint32Array.from({length:257},(_,i)=>i+1);
  assert.throws(()=>bakeSequence({...options,width:257,draw:()=>new Uint8Array(tooMany.buffer)}),/256/);
  const p=new SequencePlayer(bytes);
  for(const bad of [-1,1,0.5,NaN])assert.throws(()=>p.seek(bad),RangeError);
  assert.throws(()=>new SequencePlayer(bytes,bytes.subarray(0,4)),/overlaps/);
  assert.throws(()=>new SequencePlayer(bytes.subarray(0,-2)),/frame table/);
  const broken=bytes.slice();
  broken[broken.length-1]=255;
  const q=new SequencePlayer(broken);
  assert.throws(()=>q.seek(0),/outside/);
  assert.equal(q.index,-1);
});

test('offline RG example packages the same bytes that Ink reads',t=>{
  const root=mkdtempSync(join(tmpdir(),'mono3d-sequence-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const dir=join(root,'example');
  const script=fileURLToPath(new URL('./sequence-bench.mjs',import.meta.url));
  execFileSync(process.execPath,[script,'--app',dir]);
  const bytes=readFileSync(join(dir,'assets/motion.wasm'));
  const sections=WebAssembly.Module.customSections(new WebAssembly.Module(bytes),'M3S');
  assert.equal(sections.length,1);
  assert.equal(Buffer.compare(bytes.subarray(16),new Uint8Array(sections[0])),0);
  const player=new SequencePlayer(bytes.subarray(16));
  assert.equal(player.count,40);
  const first=player.seek(0).slice();
  assert.notDeepEqual(first,player.seek(39));
  assert.deepEqual(first,player.seek(0));
});

test('an unaligned clip still protects its original bytes from overlapping output',()=>{
  const bytes=bakeSequence({width:1,height:1,count:1,draw:()=>Uint8Array.of(1,2,3,4)});
  const padded=new Uint8Array(4*Math.ceil((bytes.length+5)/4));
  padded.set(bytes,1);
  const source=padded.subarray(1,1+bytes.length);
  assert.throws(()=>new SequencePlayer(source,padded.subarray(0,4)),/overlaps/);
  const player=new SequencePlayer(source,padded.subarray(-4));
  assert.deepEqual(player.seek(0),Uint8Array.of(1,2,3,4));
  assert.deepEqual(source,bytes);
});

test('auto key selection reuses an optimal spool without a second decode',t=>{
  const seek=t.mock.method(SequencePlayer.prototype,'seek');
  const draw=i=>new Uint8Array(1024).fill(255,0,4*(10+i));
  const params={count:8,width:256,height:1,draw};
  const fixed=bakeSequence({...params,keyInterval:8});
  const auto=bakeSequence({...params,keyInterval:'auto',maxKeyInterval:8,maxBytes:fixed.length});
  assert.deepEqual(auto,fixed);
  assert.equal(seek.mock.callCount(),0);
});
