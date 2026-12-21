import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync as read } from 'node:fs'
import { bakeRows, createRowDecoder } from '../lib/rows.js'
import { misa, motions } from '../examples/characters/misa-4062/render.mjs'
import { labels } from '../examples/motion/labels.js'
import { actor, width, height, greens } from '../examples/motion/space.js'
import { motionPlayer } from '../examples/motion/player.js'

const asset=p=>read(new URL('../'+p,import.meta.url))
const kernel=asset('assets/rows.wasm')
const glb=asset('examples/characters/misa-4062/Misa.glb')
test('Misa GLB contains 4,062 faces and all localised motions',()=>{
  assert.equal(glb.toString('ascii',0,4),'glTF')
  assert.equal(glb.readUInt32LE(8),glb.length)
  const json=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)))
  assert.equal(json.buffers.length,1)
  assert.equal(json.buffers[0].uri,undefined)
  const faces=json.meshes.flatMap(m=>m.primitives).reduce((sum,p)=>sum+json.accessors[p.indices].count/3,0)
  assert.equal(faces,4062)
  assert.deepEqual(json.animations.map(a=>a.name),motions.map(m=>m[0]))
  assert.equal(json.nodes.filter(n=>n.name?.startsWith('Joint')).length,26)
  for(const lang of ['zh','en','ja','fr']){
    for(const [name] of motions)assert.ok(labels[lang].list[name])
    assert.deepEqual(Object.keys(labels[lang]).sort(),Object.keys(labels.en).sort())
  }
})
test('arbitrary seeks preserve native colours, blank rows and odd ends',async()=>{
  const palette=greens(),decode=await createRowDecoder(kernel,palette)
  for(const w of [1,7,9,255,256,480]){
    const h=w===480?352:11
    const planes=[new Uint8Array(w*h).fill(255),new Uint8Array(w*h),Uint8Array.from({length:w*h},(_,i)=>(i*59)%256)]
    const clip=bakeRows(w,h,3,i=>planes[i])
    const out=new Uint8ClampedArray(w*h*4)
    for(const idx of [2,0,1,2]){
      const rgba=new Uint32Array(out.buffer),colours=new Uint32Array(palette.buffer)
      decode(clip,idx,out)
      assert(rgba.every((c,i)=>c===colours[planes[idx][i]]))
    }
    assert.throws(()=>decode(clip,3,out))
    assert.throws(()=>decode(clip,0,new Uint8Array(3)))
    clip.data[0]=1
    assert.throws(()=>decode(clip,0,out))
  }
  assert.throws(()=>bakeRows(2,2,2,()=>new Uint8Array(4),2))
  assert.throws(()=>bakeRows(481,1,1,()=>null))
})
test('three Space motions and every Misa clip produce seekable non-empty frames',async()=>{
  const model=await misa()
  assert.equal(model.clips.reduce((s,c)=>s+c.count,0),1350)
  const decode=await createRowDecoder(kernel,model.palette)
  for(const clip of model.clips){
    const source=[clip.draw(0),clip.draw(clip.count-1)]
    const rows=bakeRows(clip.width,clip.height,2,i=>source[i])
    const out=new Uint8Array(clip.width*clip.height*4)
    for(const i of [1,0]){
      decode(rows,i,out)
      assert(out.some(x=>x))
      assert(source[i].every((v,j)=>out[4*j+1]===v))
    }
  }
  for(let m=0;m<3;m++){
    const frame=actor(m,.35)
    assert.equal(frame.length,width*height)
    assert.notDeepEqual(frame,actor(m,.65))
  }
})
test('player prepares neighbours, swaps immediately and stops on hide',async()=>{
  let now=0,id=0,count=0,state
  const jobs=new Map(),clip={id:'Jog',x:0,y:0,width:2,height:1,count:2,offset:0,bytes:20,quiet:'11'}
  const bytes=new Uint8Array([12,0,0,0,16,0,0,0,20,0,0,0,0,2,1,3,0,2,2,4])
  const ctx={clearRect(){},createImageData(){return {data:new Uint8Array(8)}},putImageData(){count++}}
  const player=await motionPlayer({ctx,clips:[clip,clip,clip],palette:greens(),kernel,
    bytes:()=>bytes.buffer,clock:()=>now,request:f=>{jobs.set(++id,f);return id},
    cancel:k=>jobs.delete(k),update:x=>{state=x}})
  await player.show()
  for(let i=0;i<95;i++){
    assert.equal(jobs.size,1)
    const [k,fn]=jobs.entries().next().value
    jobs.delete(k);now+=1000/60;fn();await Promise.resolve()
  }
  assert.equal(state.hz,60);assert.equal(state.ready,4)
  await player.move(1)
  assert.equal(state.hit,2)
  player.toggle();assert.equal(jobs.size,0)
  await player.move(-1);assert(state.paused);assert.equal(jobs.size,0)
  player.toggle();assert.equal(jobs.size,1)
  await player.switchMode();assert(!state.enabled)
  const before=count
  const loading=player.move(1)
  player.hide()
  await loading
  assert.equal(count,before)
  await player.show()
  assert.equal(jobs.size,1)
  player.dispose();assert.equal(jobs.size,0)
})
