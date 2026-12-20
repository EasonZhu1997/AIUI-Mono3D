import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,rmSync,mkdtempSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {PNG} from 'pngjs';
import {SequencePlayer} from '../../lib/sequence.js';
import {createScene,loadModel} from './scene.mjs';

const glb=fileURLToPath(new URL('../../examples/characters/monkey-v3/Honey.glb',import.meta.url));
const cli=fileURLToPath(new URL('./bake.mjs',import.meta.url));
const run=(...args)=>execFileSync(process.execPath,[cli,glb,...args],{stdio:'pipe'});

test('GLB to a 40 Hz Ink asset, including skin motion, texture and transparency',async t=>{
  const root=mkdtempSync(join(tmpdir(),'mono3d-glb-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const dir=join(root,'test');
  const list=JSON.parse(run('--list'));
  assert.equal(list[0].name,'KneeLift');
  const meta=JSON.parse(run(dir,'--clip','KneeLift','--scale','2'));
  const file=name=>readFileSync(join(dir,name));
  assert.deepEqual(meta,JSON.parse(file('motion.json')));
  assert.deepEqual([meta.width,meta.height,meta.count,meta.fps],[480,352,40,40]);
  const bytes=file('motion.m3s');
  const wasm=file('motion.wasm');
  assert(WebAssembly.validate(wasm));
  assert.deepEqual(wasm.subarray(meta.wasmOffset),bytes);
  const p=new SequencePlayer(bytes);
  const first=p.seek(0).slice();
  assert.equal(Buffer.compare(first,PNG.sync.read(file('poster.png')).data),0);
  const colors=new Set(new Uint32Array(first.buffer));
  assert(colors.has(0)&&colors.size>=7&&colors.size<=12);
  assert.notEqual(Buffer.compare(first,p.seek(10)),0);
  const model=await loadModel(readFileSync(glb));
  const scene=await createScene(model,{clip:0,fps:40,levels:11,scale:2,yaw:0});
  for(const i of [12,20,39,0,1,33])assert.equal(Buffer.compare(p.seek(i),scene.draw(i)),0);
  assert.throws(()=>run(dir,'--clip','unknown'),/unknown animation/);
  assert.throws(()=>run(dir,'--fps','0'),/invalid --fps/);
  assert.throws(()=>run(dir,'--fps','1'),/EEXIST/);
  assert.deepEqual(file('motion.m3s'),bytes);
});

test('static turntable and invalid input',async()=>{
  await assert.rejects(loadModel(Buffer.from('wrong')),/binary glTF/);
  const model=await loadModel(readFileSync(glb));
  model.animations=[];
  const {draw,count}=await createScene(model,{clip:0,fps:10,levels:11,scale:1,yaw:10});
  assert.equal(count,20);
  const front=draw(0).slice();
  assert.notEqual(Buffer.compare(front,draw(5)),0);
});
