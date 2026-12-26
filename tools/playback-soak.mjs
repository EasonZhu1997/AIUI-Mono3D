// node --expose-gc tools/playback-soak.mjs
// Synthetic clock and tiny poses exercise lifetime/ownership independently
// of Wasm speed, display availability or battery/thermal measurements.
import assert from 'node:assert/strict'
import {createDynamicPlayer} from '../lib/dynamic.js'
import {Clock} from './playback-fixtures.mjs'

if(!global.gc)throw Error('Run with --expose-gc')
const clip={count:20,maxBytes:512,fps:40},source=new Uint8Array(clip.maxBytes)
let opened=0,closed=0,peak=0,frames=0
function round(){
  const host=new Clock()
  const p=createDynamicPlayer({clips:[clip,clip],clock:()=>host.now(),
    request:f=>host.requestAnimationFrame(f),cancel:id=>host.cancelAnimationFrame(id),
    open(){
      opened++
      return {render:i=>source.fill(i),present(){},compose(){frames++},close(){closed++}}
    }})
  p.show()
  for(let i=0;i<20;i++){
    for(let j=0;j<50;j++)host.pulse(host.now()+25)
    const late=host.raf
    const stats=p.stats()
    assert.equal(stats.bytes,clip.count*clip.maxBytes)
    peak=Math.max(peak,stats.peak)
    p.pressure()
    assert.equal(p.stats().bytes,0)
    assert(p.resumeCache())
    p.select(i%2)
    p.hide()
    assert.equal(p.stats().bytes,0)
    assert(!host.timer&&!host.raf)
    p.show()
    const current=host.raf
    late()
    assert.equal(host.raf,current)
  }
  p.dispose()
  assert(!host.timer&&!host.raf)
  assert.equal(opened,closed)
  assert.equal(p.stats().bytes,0)
  assert.equal(p.stats().lastError,null)
}
for(let i=0;i<10;i++)round()
opened=closed=frames=0
async function memory(){
  // Let V8 finish sweeping external ArrayBuffers before sampling.
  global.gc()
  await new Promise(resolve=>setImmediate(resolve))
  global.gc()
  const {heapUsed,arrayBuffers,rss}=process.memoryUsage()
  return {heapUsed,arrayBuffers,rss}
}
const before=await memory(),samples=[]
for(let i=1;i<=100;i++){
  round()
  if(i%10===0)samples.push(await memory())
}
const after=samples.at(-1)
const heapDelta=after.heapUsed-before.heapUsed,bufferDelta=after.arrayBuffers-before.arrayBuffers
console.log(JSON.stringify({node:process.version,frames,pressureCycles:2000,opened,closed,peak,
  heapDelta,bufferDelta,before,samples},null,2))
// Leave headroom for V8 code/metadata and lazy buffers. RSS includes VM pools.
assert(frames>=100000)
assert.equal(peak,clip.count*clip.maxBytes)
assert(heapDelta<4*1024*1024)
assert(bufferDelta<1024*1024)
