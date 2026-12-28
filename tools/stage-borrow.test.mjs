import test from 'node:test'
import assert from 'node:assert/strict'
import {Clock,plane} from './playback-fixtures.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {eyeLayout} from '../examples/characters/misa-360/direct.js'
import {createQualityStage} from '../lib/quality.js'

const {meta,files}=gymAssets()
const original=meta.cast.find(d=>d.id==='original')
const catalog={...meta,cast:[original,meta.cast.find(d=>d.id==='boxing'),{...original,id:'peer'}]}
const viewport={x:27,y:18,width:420,height:299}
const a={asset:'original',clip:'jog'}

// Gym normally has no imported callbacks. Inject faults after the real B
// raster so a detached A or a pressure boundary cannot pass unnoticed.
function observe(t){
  const instantiate=WebAssembly.instantiate,memories=[]
  let once
  t.mock.method(WebAssembly,'instantiate',async(...args)=>{
    const result=await instantiate(...args),w=result.instance.exports
    if(w.abi?.()!==1||!w.render)return result
    memories.push(w.memory)
    if(memories.length!==2)return result
    return {instance:{exports:{...w,render(...params){
      const output=w.render(...params),call=once
      once=null
      call?.()
      return output
    }}}}
  })
  return {memories,duringB:f=>{once=f}}
}

async function setup(t,independent=false){
  const ctx=plane(),host=new Clock(),puts=[],errors=[]
  const scene={viewport,ownsSurface:false,camera:{mode:'simulate',yaw:15},layers:[
    {...a,z:2,asset:independent?'peer':'original',transform:{x:255,scale:.88},crop:{x:160,y:0,width:260,height:245}},
    {...a,asset:'boxing',transform:{x:200,yaw:36}},
    {...a,z:-1,transform:{x:157}}]}
  const put=ctx.putImageData
  ctx.putImageData=(image,x,y)=>{puts.push([x,y,image.w,image.h]);put(image,x,y)}
  let plugin
  const p=createQualityStage(ctx,{host,scene,meta:catalog,read:id=>files[id==='peer'?'original':id],
    profile:{warm:true},now:()=>0,plugins:[{onFrame(){const fn=plugin;plugin=null;fn?.()}}],
    onError:(e,s)=>errors.push(s.phase)})
  t.after(async()=>{
    await p.dispose()
    assert(!host.timer&&!host.raf)
    assert.deepEqual(errors,[])
    for(const put of puts)assert.deepEqual(put,[27,18,420,299])
  })
  p.setPaused(true)
  assert(await p.prepare())
  assert(await p.show())
  return {ctx,p,puts,errors,onFrame:f=>{plugin=f}}
}

for(const index of [0,1])test('actor '+index+' can refresh its detached output within the same frame',async t=>{
  const {memories,duringB}=observe(t)
  const {p,ctx,puts,errors}=await setup(t)
  const expected=ctx.bytes.slice(),before=memories[index].buffer
  duringB(()=>memories[index].grow(0))
  assert(p.seek('0',0))
  assert.equal(before.byteLength,0)
  assert.notEqual(before,memories[index].buffer)
  assert.equal(p.stats().renderCalls,index===0?5:4)
  assert.equal(p.stats().submissions,2)
  assert.equal(puts.length,2)
  assert.deepEqual(errors,[])
  assert.deepEqual(ctx.bytes,expected)
  await p.hide()
  assert(await p.show())
  assert.deepEqual(ctx.bytes,expected)
  assert.equal(ctx.flushes,3)
})

for(const index of [0,1])test('detached actor '+index+' cannot publish a torn frame and a fresh activation recovers',async t=>{
  const {memories,duringB}=observe(t)
  const {p,ctx,puts,errors}=await setup(t)
  const expected=ctx.bytes.slice()
  // Fixed heaps can now rebind after grow(0). Exercise the actual failure
  // path by refusing the next view refresh, not by assuming growth is fatal.
  let rejected=0
  duringB(()=>{
    const memory=memories[index]
    memory.grow(0)
    Object.defineProperty(memory,'buffer',{configurable:true,get(){
      delete memory.buffer
      rejected++
      throw RangeError('cannot refresh heap views')
    }})
  })
  assert(p.seek('0',0))
  assert.equal(rejected,1)
  t.diagnostic(JSON.stringify({puts:puts.length,submissions:p.stats().submissions,errors,
    torn:!Buffer.from(expected.buffer).equals(Buffer.from(ctx.bytes.buffer))}))
  assert.deepEqual(errors.splice(0),['draw'])
  assert.equal(puts.length,1)
  assert.deepEqual(ctx.bytes,expected)
  await p.hide()
  assert(await p.show())
  assert.deepEqual(ctx.bytes,expected)
  assert.equal(ctx.flushes,2)
})

test('mid-frame pressure requires a fresh A, and a nested cut owns the only upload',async t=>{
  const {duringB}=observe(t)
  const {p,ctx,puts}=await setup(t)
  let pending
  duringB(()=>{pending=p.pressure()})
  assert(p.seek('0',0))
  await pending
  const calls=p.stats().renderCalls
  assert(p.seek('0',0))
  duringB(()=>p.seek('2',13))
  assert(p.seek('0',0))
  t.diagnostic(JSON.stringify({pressureFrame:calls-2,uploads:puts.length,flushes:ctx.flushes}))
  assert.equal(calls,5)
  assert.equal(puts.length,4)
  assert.equal(ctx.flushes,4)
  assert.equal(p.stats().layers.find(l=>l.id==='2').row,13)
})

test('multiple cuts inside the actor publish only the newest complete surface',async t=>{
  const {duringB}=observe(t)
  const shared=await setup(t),control=await setup(t,true)
  const {p,ctx,puts}=shared
  duringB(()=>{
    p.seek('2',4)
    p.recenter()
    p.seek('2',13)
  })
  assert(p.seek('0',0))
  control.p.recenter()
  assert(control.p.seek('2',13))
  assert.equal(puts.length,2)
  assert.equal(ctx.flushes,2)
  assert.equal(p.stats().submissions,2)
  assert.equal(p.stats().errors,0)
  const rows=stage=>stage.stats().layers.map(({id,clip,row})=>({id,clip,row}))
  assert.deepEqual(rows(p),rows(control.p))
  assert.deepEqual(ctx.bytes,control.ctx.bytes)
})

test('a hide during the actor cancels the queued redraw and preserves the cursor',async t=>{
  const {duringB}=observe(t)
  const {p,ctx,puts}=await setup(t)
  let hiding
  duringB(()=>{
    p.seek('2',13)
    hiding=p.hide()
  })
  assert(p.seek('0',0))
  await hiding
  assert.equal(puts.length,1)
  assert.equal(ctx.flushes,1)
  assert(await p.show())
  assert.equal(ctx.flushes,2)
  assert.equal(p.stats().layers.find(l=>l.id==='2').row,13)
})

test('overlap, clips, pressure, plugin cuts and a reentrant projection match three independent instances',async t=>{
  const {memories}=observe(t)
  const shared=await setup(t),control=await setup(t,true)
  const pairs=[[0,2],[1,3],[0,4]]
  function compare(){
    assert.deepEqual(shared.ctx.bytes,control.ctx.bytes)
    for(const [i,j] of pairs)for(const at of [eyeLayout.rgba,eyeLayout.depth]){
      const plane=k=>Buffer.from(memories[k].buffer,at,480*352*4)
      assert(plane(i).equals(plane(j)),'actor plane '+i+' against '+j+' at '+at)
    }
  }
  compare()
  for(const f of [shared,control]){
    await f.p.pressure()
    const put=f.ctx.putImageData
    f.ctx.putImageData=(...args)=>{
      put(...args)
      f.ctx.putImageData=put
      f.p.simulate([0,.045,0,1])
    }
    f.p.recenter()
  }
  compare()
  for(const f of [shared,control]){
    f.onFrame(()=>f.p.simulate([.015,0,0,1]))
    f.p.recenter()
  }
  compare()
  assert.equal(shared.ctx.flushes,4)
  assert.equal(shared.p.stats().renderCalls,10)
  assert.equal(control.p.stats().renderCalls,15)
  assert.equal(shared.ctx.bytes[0],255)
})
