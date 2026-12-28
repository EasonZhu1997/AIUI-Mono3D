import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {livePlayer} from '../examples/dynamic/player.js'
import {motions,misa} from '../examples/characters/misa-4062/render.mjs'
import {transferStage,view} from './raster-transfer-fixtures.mjs'

const kernel=readFileSync(new URL('../examples/dynamic/live.wasm',import.meta.url))
const model=new ArrayBuffer(971616)
new Uint8Array(model,16).set(readFileSync(new URL('../examples/characters/misa-4062/poses.bin',import.meta.url)))
let start=0
const clips=motions.map(([id,count,x,y,width,height])=>{
  const clip={id,count,x,y,width,height,start,maxBytes:(width+4)*height}
  start+=count
  return clip
})
const ref=await misa()
const palette=new Uint32Array(ref.palette.buffer,ref.palette.byteOffset,256)
function check(ctx,index,row){
  const {x,y,width:w,height:h}=clips[index]
  const expected=new Uint32Array(480*352),values=ref.clips[index].draw(row)
  for(let j=0;j<h;j++)for(let i=0;i<w;i++)expected[(j+y)*480+x+i]=palette[values[j*w+i]]
  assert(view(ctx.pixels).equals(view(expected)),'dynamic canvas row '+row)
}

for(const mode of ['default','renew','consumed','deferred','reenter'])test('dynamic '+mode+' keeps native uploads valid across renders and releases on hide',async t=>{
  let time=0,pending=null,memory,p
  const real=WebAssembly.instantiate,ctx=transferStage(),put=ctx.putImageData
  t.mock.method(WebAssembly,'instantiate',(bytes,imports)=>{memory=imports.env.memory;return real(bytes,imports)})
  t.mock.method(globalThis,'setTimeout',fn=>{pending=fn;return 0})
  t.mock.method(globalThis,'clearTimeout',()=>{pending=null})
  const held=[]
  ctx.putImageData=(image,...args)=>{
    assert.notEqual(image.data.buffer,memory.buffer)
    put(image,...args)
    if(mode==='deferred')held.push([image.data,Buffer.from(image.data)])
    if(mode==='consumed')structuredClone(image.data.buffer,{transfer:[image.data.buffer]})
    if(mode==='renew')memory.grow(0)
    if(mode==='reenter'&&ctx.traffic.puts===1)p.select(2)
  }
  p=await livePlayer({ctx,clips,kernel,model,clock:()=>time,
    surface:mode==='deferred'?{retainsUploads:true}:undefined})
  t.after(()=>p.dispose())
  p.show()
  const index=mode==='reenter'?2:6
  for(let i=0;i<12;i++){
    if(i){
      time+=25
      const fn=pending
      pending=null
      fn()
    }
    assert.equal(p.stats().lastError,null)
    assert.equal(ctx.traffic.flushes,i+1)
    check(ctx,index,Math.floor(i*1.5))
  }
  for(const [data,prior] of held)assert(view(data).equals(prior))
  if(mode==='default')assert.equal(ctx.traffic.alloc,1)
  p.hide()
  assert.equal(p.stats().bytes,0)
  assert(!pending)
  p.show()
  check(ctx,index,16)
  p.dispose()
  assert(!pending)
})
