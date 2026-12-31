import test from 'node:test'
import assert from 'node:assert/strict'
import {DirectMisa} from '../examples/characters/misa-360/direct.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {eyeKernel,plane,Clock} from './playback-fixtures.mjs'

function fixture(){
  const ctx=plane(),actor=new DirectMisa(eyeKernel('b'))
  const draw=(i=4)=>actor.paint(ctx,0,i/60,0,0,1.025)
  for(let i=0;i<5;i++)draw(i)
  assert(actor.saved[4])
  return {ctx,actor,draw}
}

for(const mode of ['r2','b']){
  test(mode+' still admission never revisits earlier native buffers',()=>{
    const actor=new DirectMisa(eyeKernel(mode)),ctx=plane(),make=ctx.createImageData
    const reads=[]
    ctx.createImageData=(w,h)=>{
      const pic=make(w,h),buffer=pic.data.buffer,i=reads.length
      reads.push(0)
      Object.defineProperty(pic.data,'buffer',{get(){reads[i]++;return buffer}})
      return pic
    }
    const draw=row=>actor.paint(ctx,0,row/60,0,0,1.025)
    for(let i=0;i<150;i++)draw(i)
    const fills=reads.filter(n=>n>0)
    assert(fills.length>=100)
    assert.equal(fills.reduce((n,k)=>n+k,0),fills.length)
    for(let i=4;i<150;i++){
      draw(i)
      assert(actor.recalled)
    }
    assert.equal(reads.reduce((n,k)=>n+k,0),fills.length)
    actor.dispose()
  })
}

test('two crop views sharing a native buffer disable stills until a fresh canvas',()=>{
  const {actor,ctx,draw}=fixture()
  const ref=new Misa360(eyeKernel('misa-eye-v3'))
  const equal=i=>assert(Buffer.from(ctx.bytes).equals(Buffer.from(ref.frame(0,i/60,0,0,1.025))))
  const make=ctx.createImageData
  let alias,match
  ctx.createImageData=(w,h)=>{
    match=actor.saved.findIndex(e=>e?.data.byteLength===w*h*4)
    if(match<0)return make(w,h)
    alias=new Uint8ClampedArray(actor.saved[match].data.buffer)
    return {w,h,data:alias}
  }
  for(let i=5;i<150&&!alias;i++){
    draw(i)
    equal(i)
  }
  assert(alias)
  assert.equal(actor.resourceStats().bytes,0)
  ctx.createImageData=make
  draw(match)
  assert(!actor.recalled)
  equal(match)
  const next=plane()
  for(let i=0;i<6;i++)actor.paint(next,0,4/60,0,0,1.025)
  assert(actor.recalled)
  actor.dispose()
})

for(const when of ['recall','after put','admit']){
  test('data getter cannot debit or publish after pressure at '+when,()=>{
    const {actor,draw,ctx}=fixture()
    let fired=false
    function trigger(pic){
      const data=pic.data
      Object.defineProperty(pic,'data',{get(){
        if(!fired){fired=true;actor.pressure()}
        return new Uint8ClampedArray(data.length)
      }})
      return pic
    }
    if(when==='recall')trigger(actor.saved[4].pic)
    if(when==='after put'){
      const put=ctx.putImageData
      ctx.putImageData=(pic,...args)=>{put(pic,...args);trigger(pic)}
    }
    if(when==='admit'){
      const make=ctx.createImageData
      ctx.createImageData=(...args)=>trigger(make(...args))
    }
    assert.equal(draw(when==='admit'?5:4),false)
    assert(fired)
    assert.equal(actor.resourceStats().bytes,0)
    assert.equal(actor.prev,null)
    assert.equal(actor.pic,null)
    assert(actor.resume())
    assert.equal(draw(10),true)
    actor.dispose()
  })
}

test('detaching or replacing an evicted picture releases its backing identity',()=>{
  const {actor,draw,ctx}=fixture(),first=actor.saved[4],{data}=first
  first.pic.data=new Uint8ClampedArray(data.length)
  const make=ctx.createImageData
  ctx.createImageData=(w,h)=>({w,h,data:new Uint8ClampedArray(data.buffer)})
  draw()
  assert.equal(actor.recalled,false)
  assert.equal(actor.resourceStats().bytes,data.byteLength)
  draw()
  assert.equal(actor.recalled,true)
  structuredClone(data,{transfer:[data.buffer]})
  ctx.createImageData=make
  draw()
  assert.equal(actor.recalled,false)
  draw()
  assert.equal(actor.recalled,true)
  actor.dispose()
  assert.equal(actor.resourceStats().bytes,0)
})

test('a replacement clip owns memory, flush and timing after reentrant crop admission',()=>{
  const host=new Clock(),ctx=plane(),make=ctx.createImageData,frames=[],errors=[]
  const p=createEyePlayback(ctx,eyeKernel('b'),{host,hz:44,zoom:1.025,
    onSubmit(f,{at}){frames.push([f.clip.id,f.row,at])},onError:e=>errors.push(e)})
  p.play(0)
  for(let i=1;i<5;i++)host.wake()
  let fired=false
  ctx.createImageData=(...args)=>{
    const pic=make(...args),data=pic.data
    Object.defineProperty(pic,'data',{get(){
      if(!fired){fired=true;p.play(6)}
      return data
    }})
    return pic
  }
  const cut=host.timer.at
  host.wake()
  assert(fired)
  assert.deepEqual(frames.at(-1),[6,0,cut])
  assert.equal(frames.length,6)
  const ref=new Misa360(eyeKernel('misa-eye-v3'))
  assert(Buffer.from(ctx.bytes.buffer).equals(Buffer.from(ref.frame(6,0,0,0,1.025))))
  for(let i=0;i<8;i++)host.wake()
  assert.equal(ctx.flushes,frames.length)
  assert.deepEqual(errors,[])
  const old=host.timer.fn
  p.dispose()
  old()
  assert.equal(host.timer,null)
  assert.equal(p.resourceStats().bytes,0)
})

test('stable second read cannot resume a retired admission',()=>{
  const {ctx,actor,draw}=fixture(),make=ctx.createImageData
  let reads=0
  ctx.createImageData=(...args)=>{
    const pic=make(...args),data=pic.data
    Object.defineProperty(pic,'data',{get(){if(++reads===2)actor.dispose();return data}})
    return pic
  }
  assert.equal(draw(5),false)
  assert.equal(reads,2)
  assert.equal(actor.resourceStats().bytes,0)
  assert(actor.resourceStats().disposed)
})

test('a native getter renewing the fixed Wasm heap cannot detach the crop source',()=>{
  const {ctx,actor,draw}=fixture(),make=ctx.createImageData
  let grown=false
  ctx.createImageData=(...args)=>{
    const pic=make(...args),data=pic.data
    Object.defineProperty(pic,'data',{get(){
      if(!grown){grown=true;actor.wasm.memory.grow(0)}
      return data
    }})
    return pic
  }
  assert(draw(5))
  assert(grown)
  const ref=new Misa360(eyeKernel('misa-eye-v3'))
  assert(Buffer.from(ctx.bytes.buffer).equals(Buffer.from(ref.frame(0,5/60,0,0,1.025))))
  actor.dispose()
})

for(const stage of ['data','copy','put','flush','cancel']){
  test('retire during '+stage+' leaves a successor on the same canvas intact',()=>{
    const ctx=plane(),host=new Clock(),make=ctx.createImageData,errors=[],frames=[]
    const old=createEyePlayback(ctx,eyeKernel('b'),{host,hz:44,zoom:1.025,onError:e=>errors.push(e),
      onSubmit(f){frames.push(f.row)}})
    const retire=()=>{
      if(current)return
      current=true
      old.dispose()
      old.dispose()
      next=createEyePlayback(ctx,eyeKernel('r2'),{host,hz:44,zoom:1.025,onError:e=>errors.push(e)})
      next.play(6)
    }
    let current=false,next,writes=0,armed=false,cancels=0
    const clear=host.clearTimeout.bind(host),put=ctx.putImageData,flush=ctx.flush
    host.clearTimeout=()=>{
      clear()
      cancels++
      if(armed&&stage==='cancel')retire()
    }
    ctx.createImageData=(...args)=>{
      const pic=make(...args),data=pic.data
      if(armed&&!current){
        const copy=data.set.bind(data)
        data.set=(...a)=>{if(current)writes++;copy(...a);if(stage==='copy')retire()}
        Object.defineProperty(pic,'data',{get(){if(stage==='data')retire();return data}})
      }
      return pic
    }
    ctx.putImageData=(...args)=>{
      put(...args)
      if(armed&&stage==='put')retire()
    }
    ctx.flush=()=>{flush.call(ctx);if(armed&&stage==='flush')retire()}
    old.play(0)
    for(let i=1;i<5;i++)host.wake()
    const stale=host.timer.fn
    armed=true
    if(stage==='cancel')old.hide()
    else host.wake()
    assert(current)
    assert.equal(old.resourceStats().bytes,0)
    assert.equal(old.resourceStats().disposed,true)
    assert.equal(writes,0)
    assert.equal(frames.length,5)
    const f=ctx.flushes,timer=host.timer,callbacks=cancels
    assert.equal(f,stage==='flush'?7:6)
    assert(timer)
    stale()
    old.dispose()
    old.show()
    assert.equal(ctx.flushes,f)
    assert.equal(host.timer,timer)
    assert.equal(cancels,callbacks)
    assert.equal(next.stats().submissions,1)
    const ref=new Misa360(eyeKernel('misa-eye-v3'))
    assert(Buffer.from(ctx.bytes.buffer).equals(Buffer.from(ref.frame(6,0,0,0,1.025))))
    host.wake()
    assert.equal(next.stats().submissions,2)
    next.dispose()
    assert.equal(next.resourceStats().bytes,0)
    assert.equal(host.timer,null)
    assert.equal(host.raf,null)
    assert.deepEqual(errors,[])
  })
}

test('the initial band and full upload do not copy after the data getter releases them',()=>{
  for(const zoom of [1.025,4]){
    const actor=new DirectMisa(eyeKernel('r2')),ctx=plane(),make=ctx.createImageData
    let copied=0
    ctx.createImageData=(...args)=>{
      const pic=make(...args),data=pic.data,copy=data.set.bind(data)
      data.set=(...args)=>{copied++;copy(...args)}
      Object.defineProperty(pic,'data',{get(){actor.dispose();return data}})
      return pic
    }
    assert.equal(actor.paint(ctx,0,0,0,0,zoom),false)
    assert.equal(copied,0)
  }
})

for(const operation of ['set','putImageData']){
  test('lookup of '+operation+' may unload before the method runs',()=>{
    const {actor,ctx,draw}=fixture(),make=ctx.createImageData
    let stale=0
    function watch(obj){
      Object.defineProperty(obj,operation,{get(){
        actor.dispose()
        return ()=>{stale++}
      }})
    }
    if(operation==='set')ctx.createImageData=(...args)=>{
      const pic=make(...args)
      watch(pic.data)
      return pic
    }
    else watch(ctx)
    assert.equal(draw(5),false)
    assert.equal(stale,0)
    assert.equal(actor.resourceStats().bytes,0)
  })
}

test('a real getter failure reports once, leaves one job, then repairs the frame',()=>{
  const ctx=plane(),host=new Clock(),make=ctx.createImageData,errors=[],failure=Error('native')
  const p=createEyePlayback(ctx,eyeKernel('b'),{host,hz:44,zoom:1.025,onError:e=>errors.push(e)})
  p.play(0)
  for(let i=1;i<5;i++)host.wake()
  ctx.createImageData=(...args)=>{
    const pic=make(...args)
    Object.defineProperty(pic,'data',{get(){throw failure}})
    return pic
  }
  host.wake()
  assert.deepEqual(errors,[failure])
  assert.equal(p.stats().errors,1)
  assert.equal(p.resourceStats().bytes,0)
  assert.equal(ctx.flushes,5)
  ctx.createImageData=make
  host.wake()
  assert.equal(ctx.flushes,6)
  assert.equal(p.stats().consecutiveFailures,0)
  p.dispose()
  assert.equal(host.timer,null)
  assert.equal(host.raf,null)
})
