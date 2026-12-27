import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {createVariantStage} from 'aiui-mono3d/stage/variants'
import {createResourceLifecycle} from '../lib/host-capabilities.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {eyeLayout} from '../examples/characters/misa-360/direct.js'
import {eyeKernel,Clock} from './playback-fixtures.mjs'
import {depth,view,transferStage,planeBytes} from './raster-transfer-fixtures.mjs'

const read=path=>readFileSync(new URL('../examples/characters/'+path,import.meta.url))
const retained={exclusive:true,retained:true}
const side={character:'eye-v3',kernel:'r2',id:6,yaw:Math.PI/2,zoom:1.025}
const wide={...side,id:0,zoom:2.1,yaw:0}
const bandBytes=eyeLayout.bandWidth*352*4
function fixture(t,{ctx=transferStage(),host=new Clock(),surface=retained}={}){
  const events=[],errors=[],truth=new Misa360(eyeKernel('misa-eye-v3'))
  const stage=createVariantStage(ctx,{read,surface,playback:{host,hz:40},now:()=>0,
    onError:(e,d)=>errors.push([e.message,d.phase]),onSubmit:f=>events.push(f)})
  t.after(()=>stage.dispose())
  function compare(spec){
    const {id,key,row,elapsedMs}=events.at(-1)
    assert.equal(id,spec.id)
    assert.equal(key,'eye-v3:'+spec.kernel)
    const rgba=truth.frame(id,row/60,spec.yaw+(spec.turn??0)*elapsedMs/1000,spec.pitch??0,spec.zoom)
    assert(view(ctx.pixels).equals(view(rgba)),'complete color including margins at '+row)
    const sample=new Uint32Array(480*352)
    assert(stage.copyDepth(sample))
    assert(view(sample).equals(depth(truth.wasm)),'inverse depth at '+row)
  }
  return {stage,ctx,host,events,errors,compare}
}

// Count overlap AND the vacated footprint of an actor, so an all-clear,
// frozen image or stale transparent portion cannot satisfy the movement case.
function movement(a,b){
  let left=0,overlap=0,entered=0
  for(let i=3;i<planeBytes;i+=4){
    if(a[i]&&b[i])overlap++
    else if(a[i])left++
    else if(b[i])entered++
  }
  assert(left&&overlap&&entered)
}

for(const kernel of ['r2','b']){
  test(kernel+' switches between band and full projection within a continuous orbit',t=>{
    const {stage,ctx,host,compare,events}=fixture(t)
    const spec={...side,id:0,kernel,turn:10}
    let widths='',old=0,previous
    assert(stage.play(spec))
    for(let i=0;i<21;i++){
      if(i)host.wake(i*25)
      assert.equal(events.at(-1).row,Math.floor(1.5*i))
      compare(spec)
      if(previous)movement(previous,ctx.pixels)
      previous=ctx.pixels.slice()
      const bytes=ctx.traffic.putBytes-old
      widths+=bytes===bandBytes?'N':bytes===planeBytes?'F':'?'
      old+=bytes
    }
    assert.equal(widths,'NNNNNFFFNNNNNNNNFFFFN')
    assert.equal(ctx.traffic.clears,3)
  })

  test(kernel+' paints moving intersections, full exits and band returns on a dirty canvas',t=>{
    const {stage,ctx,host,compare,errors}=fixture(t)
    const spec={...side,kernel,turn:.65}
    assert(stage.play(spec))
    compare(spec)
    const start=ctx.pixels.slice()
    for(const at of [25,50,125,175]){
      host.wake(at)
      compare(spec)
    }
    movement(start,ctx.pixels)
    const {traffic}=ctx
    assert.equal(traffic.putBytes,5*bandBytes)
    assert.equal(traffic.clears,1)
    const large={...wide,kernel}
    assert(stage.play(large))
    compare(large)
    assert.equal(traffic.putBytes,5*bandBytes+planeBytes)
    const changed={...side,kernel:kernel==='b'?'r2':'b',row:87,id:0,pitch:.1}
    assert(stage.play(changed))
    compare(changed)
    assert.equal(traffic.clears,2)
    const stock={...side,kernel:'stock'}
    assert(stage.play(stock))
    compare(stock)
    assert(stage.play(spec))
    compare(spec)
    const v=stage.stats().variants
    assert.deepEqual([v.bandPuts,v.fullPuts,v.clears],[7,2,3])
    assert.equal(v.imageBytes,bandBytes)
    assert.equal(v.putBytes,traffic.putBytes)
    assert.equal(traffic.putBytes,traffic.setBytes)
    assert.equal(traffic.puts,traffic.flushes)
    assert.deepEqual(errors,[])
  })
}

test('shared, non-retained, explicitly asynchronous or clear-less targets always replace both margins',t=>{
  for(const surface of [{},{exclusive:true},{retained:true},{...retained,synchronous:false},retained]){
    const ctx=transferStage()
    let probes=0
    if(surface===retained)delete ctx.clearRect
    else Object.defineProperty(ctx,'clearRect',{get(){probes++;throw Error('clear')}})
    const {stage,host,compare}=fixture(t,{ctx,surface})
    stage.play(side)
    ctx.pixels.fill(99)
    host.wake(25)
    compare(side)
    assert.equal(probes,0)
    assert.equal(ctx.traffic.clears,0)
    assert.equal(ctx.traffic.putBytes,2*planeBytes)
  }
})

test('bound submit takes precedence and explicit host vetoes are never probed',t=>{
  for(const bound of [true,false]){
    const host=new Clock(),ctx=transferStage(),reads=[]
    for(const name of ['clearRect','flush','drawImage','imageDataView'])
      Object.defineProperty(ctx,name,{get(){reads.push(name);throw Error(name)}})
    const capabilities={clearRect:false,flush:bound,drawImage:false,imageDataView:false}
    let sends=0
    if(bound){
      host.bindContext=()=>({capabilities,submit(){assert.equal(this.capabilities,capabilities);sends++}})
      host.probeContext=assert.fail
    }else host.probeContext=()=>capabilities
    const {stage,compare}=fixture(t,{host,ctx})
    stage.play(side)
    compare(side)
    assert.equal(sends,+bound)
    assert.deepEqual(reads,[])
    assert.equal(ctx.traffic.putBytes,planeBytes)
  }
  for(const name of ['createImageData','putImageData']){
    const host=new Clock(),ctx=transferStage()
    host.probeContext=()=>({[name]:false})
    Object.defineProperty(ctx,name,{get:assert.fail})
    assert.throws(()=>fixture(t,{host,ctx}),/Variant canvas/)
    assert.equal(ctx.traffic.clears,0)
  }
})

test('a live host losing and restoring clearRect switches full, then repairs both margins',t=>{
  const {stage,ctx,host,compare}=fixture(t)
  const clear=ctx.clearRect
  stage.play(side)
  let submits=0
  ctx.flush=()=>submits++
  ctx.pixels.fill(55)
  delete ctx.clearRect
  host.wake()
  compare(side)
  assert.equal(ctx.traffic.clears,1)
  ctx.clearRect=clear
  ctx.pixels.fill(13)
  host.wake()
  compare(side)
  assert.equal(ctx.traffic.clears,2)
  assert.equal(ctx.traffic.putBytes,2*bandBytes+planeBytes)
  assert.equal(submits,2)
})

test('unexpected allocator errors retain the draw error channel and retry without a clear',t=>{
  const {stage,ctx,host,errors,compare}=fixture(t)
  const create=ctx.createImageData
  ctx.createImageData=(w,h)=>{
    if(w===192)throw Error('host interrupted')
    return create(w,h)
  }
  stage.play(side)
  assert.deepEqual(errors,[['host interrupted','draw']])
  assert.equal(ctx.traffic.clears+ctx.traffic.puts,0)
  host.wake()
  compare(side)
  assert.equal(ctx.traffic.putBytes,planeBytes)
})

test('missing upload, unusable crop or allocation failure cannot first clear the canvas',t=>{
  for(const action of ['allocation','layout','clear-lost','put-lost']){
    const {stage,ctx,host,errors,compare}=fixture(t),create=ctx.createImageData,put=ctx.putImageData
    let attempts=0
    ctx.createImageData=(w,h)=>{
      if(w===192){
        attempts++
        if(action==='allocation')throw RangeError('memory')
        if(action==='layout')return create(w-1,h)
        if(action==='clear-lost')delete ctx.clearRect
        if(action==='put-lost')delete ctx.putImageData
      }
      return create(w,h)
    }
    stage.play(side)
    assert.equal(ctx.traffic.clears,0)
    if(action==='put-lost'){
      assert.equal(ctx.traffic.puts,0)
      assert(ctx.pixels.every(x=>x===91))
      assert.deepEqual(errors,[['Variant canvas upload','draw']])
      ctx.putImageData=put
      ctx.createImageData=create
      host.wake()
      compare(side)
      continue
    }
    compare(side)
    host.wake()
    compare(side)
    assert.equal(attempts,1)
    assert.equal(ctx.traffic.putBytes,2*planeBytes)
    assert.deepEqual(errors,[])
    if(action!=='clear-lost'){
      assert.equal(stage.stats().variants.bandFailures,1)
      assert(stage.resume())
      ctx.createImageData=create
      host.wake()
      compare(side)
      assert.equal(stage.stats().variants.bandPuts,1)
    }
  }
})

test('surface loss, paused invalidation, hide and pressure release the prior footprint',t=>{
  const {stage,ctx,host,events,compare}=fixture(t)
  stage.play(side)
  host.wake(25)
  stage.setPaused(true)
  const held=events.at(-1)
  ctx.pixels.fill(117)
  stage.invalidate()
  compare(side)
  assert.equal(events.at(-1).row,held.row)
  stage.hide()
  assert.equal(stage.stats().variants.imageBytes,0)
  ctx.pixels.fill(55)
  stage.show()
  compare(side)
  stage.pressure()
  assert.equal(stage.stats().variants.imageBytes,0)
  ctx.pixels.fill(27)
  stage.invalidate()
  compare(side)
  assert.equal(stage.stats().variants.fullPuts,1)
  assert(stage.resume())
  stage.invalidate()
  compare(side)
  assert.equal(stage.stats().variants.imageBytes,bandBytes)
  stage.dispose()
  assert.equal(stage.stats().variants.imageBytes,0)
  assert(!host.timer&&!host.raf)
})

test('a show-time allocation failure survives hide/show and recovers only after a successful repaint',async t=>{
  for(const fullFails of [false,true]){
    const host=new Clock(),ctx=transferStage()
    let flushReads=0
    host.probeContext=()=>({flush:false,imageDataView:false,drawImage:false})
    Object.defineProperty(ctx,'flush',{get(){flushReads++;throw Error('vetoed')}})
    const {stage,events,errors,compare}=fixture(t,{ctx,host})
    const lifecycle=createResourceLifecycle([stage])
    assert(stage.play(side))
    await lifecycle.hide()
    const alloc=ctx.createImageData,widths=[]
    ctx.pixels.fill(71)
    ctx.createImageData=(w,h)=>{
      widths.push(w)
      if(w===192||fullFails)throw RangeError('restore allocation')
      return alloc(w,h)
    }
    await lifecycle.show()
    assert.deepEqual(widths,[192,480])
    assert.equal(ctx.traffic.clears,1)
    assert(stage.stats().variants.bandBlocked)
    if(fullFails){
      assert.deepEqual(errors,[['restore allocation','draw']])
      assert.equal(events.length,1)
      assert(ctx.pixels.every(x=>x===71))
      assert(!stage.copyDepth(new Uint32Array(480*352)))
    }else{
      assert.deepEqual(errors,[])
      compare(side)
    }
    ctx.createImageData=alloc
    await lifecycle.hide()
    await lifecycle.show()
    compare(side)
    assert.equal(stage.stats().variants.imageBytes,planeBytes)
    await lifecycle.resume()
    host.wake()
    compare(side)
    assert.equal(stage.stats().variants.imageBytes,bandBytes)
    assert.equal(flushReads,0)
    await lifecycle.dispose()
    assert(!host.timer&&!host.raf)
  }
})

test('a newer cut during allocation, copy, clear, put or flush owns color and depth',t=>{
  for(const hook of ['createImageData','set','clearRect','putImageData','flush']){
    const {stage,ctx,events,errors,compare}=fixture(t)
    function interrupt(){
      stage.play({...wide,kernel:'b'})
      throw Error('old callback')
    }
    if(hook==='set'){
      const create=ctx.createImageData
      ctx.createImageData=(w,h)=>{
        const image=create(w,h)
        ctx.createImageData=create
        image.data.set=interrupt
        return image
      }
    }else{
      const original=ctx[hook]
      ctx[hook]=(...args)=>{
        ctx[hook]=original
        original(...args)
        interrupt()
      }
    }
    assert(!stage.play(side))
    assert.equal(events.length,1)
    assert.equal(stage.stats().submissions,1)
    assert.equal(ctx.traffic.puts,hook==='putImageData'||hook==='flush'?2:1)
    assert.equal(ctx.traffic.flushes,hook==='flush'?2:1)
    assert.equal(stage.stats().variants.bandFailures,0)
    assert.deepEqual(errors,[])
    compare({...wide,kernel:'b'})
  }
})

test('failure after clear never marks the band valid and the next live frame repairs the whole surface',t=>{
  for(const hook of ['clearRect','putImageData','flush']){
    const {stage,ctx,host,errors,compare}=fixture(t)
    const original=ctx[hook]
    ctx[hook]=(...args)=>{
      ctx[hook]=original
      original(...args)
      throw Error('rejected '+hook)
    }
    stage.play(side)
    assert.deepEqual(errors,[['rejected '+hook,'draw']])
    assert.equal(stage.stats().submissions,0)
    assert(!stage.copyDepth(new Uint32Array(480*352)))
    ctx.pixels.fill(237)
    host.wake()
    compare(side)
    assert.equal(stage.stats().variants.fullPuts,1)
    assert.equal(stage.stats().submissions,1)
  }
})

test('hide, pressure or disposal inside a clear cancels all older writes',t=>{
  for(const action of ['pressure','hide','dispose']){
    const {stage,ctx,host,compare}=fixture(t)
    const erase=ctx.clearRect
    ctx.clearRect=(...args)=>{
      ctx.clearRect=erase
      erase(...args)
      stage[action]()
    }
    assert(!stage.play(side))
    assert.equal(ctx.traffic.puts+ctx.traffic.flushes,0)
    assert.equal(stage.stats().submissions,0)
    assert.equal(stage.stats().variants.imageBytes,0)
    if(action==='dispose'){assert(!host.timer&&!host.raf);continue}
    if(action==='hide')stage.show()
    else host.wake()
    compare(side)
  }
})

test('renewed heap, detached host image and same-color replay always produce fresh inverse depth',t=>{
  for(const hook of ['createImageData','set','clearRect','putImageData','flush']){
    const {stage,ctx,host,compare}=fixture(t),Native=WebAssembly.Instance
    let mem
    try{
      WebAssembly.Instance=class extends Native{
        constructor(...args){super(...args);mem=this.exports.memory}
      }
      assert.equal(stage.prepare([side]),1)
    }finally{WebAssembly.Instance=Native}
    assert.throws(()=>mem.grow(1),RangeError)
    if(hook==='set'){
      const create=ctx.createImageData
      ctx.createImageData=(w,h)=>{
        ctx.createImageData=create
        const pic=create(w,h),set=pic.data.set
        pic.data.set=function(src){this.set=set;mem.grow(0);set.call(this,src)}
        return pic
      }
    }else{
      const original=ctx[hook]
      ctx[hook]=(...args)=>{
        ctx[hook]=original
        const result=original(...args)
        mem.grow(0)
        if(hook==='putImageData')structuredClone(args[0].data.buffer,{transfer:[args[0].data.buffer]})
        return result
      }
    }
    assert(stage.play(side))
    compare(side)
    // Same source and camera, but the private inverse-depth bits are gone.
    new Uint32Array(mem.buffer,eyeLayout.depth,480*352).fill(0x7fc0fede)
    assert(stage.play(side))
    compare(side)
    host.wake(25)
    compare(side)
    assert.equal(ctx.traffic.puts,3)
    assert.equal(stage.stats().submissions,3)
  }
})
