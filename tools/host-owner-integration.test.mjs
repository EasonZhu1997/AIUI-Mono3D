import test from 'node:test'
import assert from 'node:assert/strict'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {Clock,eyeKernel,plane} from './playback-fixtures.mjs'
import {probeTiming} from '../lib/host-capabilities.js'

function timed(){
  const native=new Clock(),closed=[]
  native.requestAnimationFrame=()=>assert.fail('unpaired request')
  native.cancelAnimationFrame=undefined
  native.clearTimeout=function(id){
    assert.equal(this,native)
    assert.equal(id,0)
    closed.push(id)
    this.timer=null
  }
  const host=probeTiming(native,false)
  return {native,host,closed}
}

test('masked direct lease yields the canvas and the same Wasm during the copy getter',()=>{
  for(const kernel of ['r2','b']){
    const {native,host,closed}=timed(),ctx=plane(),wasm=eyeKernel(kernel)
    const forbidden=[],failures=[],writes=[],make=ctx.createImageData
    const blocked=name=>{forbidden.push(name);throw Error('unexpected native property')}
    host.bindContext=function(screen,requested){
      assert.equal(this,host)
      assert.equal(screen,ctx)
      assert.equal(requested.createPattern,false)
      return {capabilities:{flush:false,imageDataView:false},
        get submit(){return blocked('submit')}}
    }
    const surface={exclusive:true,synchronous:true,get ImageData(){return blocked('view')}}
    Object.defineProperty(ctx,'flush',{get(){return blocked('flush')}})
    const mount=()=>createEyePlayback(ctx,wasm,{host,hz:44,zoom:1.025,surface,onError:e=>failures.push(e.message)})
    const old=mount()
    let next,armed=false,after=0
    ctx.createImageData=(...dims)=>{
      const pic=make(...dims)
      if(armed){
        const {data}=pic,copy=data.set
        Object.defineProperty(data,'set',{get(){
          if(armed){
            armed=false
            old.dispose()
            next=mount()
            next.play(6)
          }
          return function(...args){after++;return copy.apply(this,args)}
        }})
      }
      return pic
    }
    const put=ctx.putImageData
    ctx.putImageData=function(...args){assert.equal(this,ctx);writes.push(!!next);return put.apply(ctx,args)}
    try{
      old.play(0)
      for(let i=0;i<4;i++)native.wake()
      assert.equal(old.stats().submissions,5)
      armed=true
      const pending=native.timer.fn
      native.wake()
      assert(next)
      const owner=native.timer
      pending()
      old.dispose()
      assert.equal(native.timer,owner)
      assert.equal(after,0,'a stale copy wrote after handoff')
      assert.equal(writes.length,6)
      assert.equal(old.resourceStats().bytes,0)
      assert.equal(next.stats().submissions,1)
      const reference=new Misa360(eyeKernel('misa-eye-v3'))
      assert.deepEqual(Buffer.from(ctx.bytes),Buffer.from(reference.frame(6,0,0,0,1.025)))
      const stale=native.timer.fn
      next.hide()
      next.show()
      const renewed=native.timer
      stale()
      assert.equal(native.timer,renewed)
      native.wake()
      assert.equal(next.stats().errors,0)
      assert.deepEqual([forbidden,failures],[[],[]])
    }finally{old.dispose();next?.dispose()}
    assert.ok(closed.length>0)
    assert.equal(native.timer,null)
  }
})

test('a retaining native host can renew its heap and keep every submitted image past disposal',()=>{
  const {native,host}=timed(),ctx=plane(),wasm=eyeKernel('b'),records=[]
  let reads=0,approvals=0,commits=0
  const binding={capabilities:{retainsUploads:true,flush:true},get submit(){
    assert.equal(++reads,1)
    return function(){assert.equal(this,binding);commits++}
  }}
  host.bindContext=()=>binding
  const surface={exclusive:true,synchronous:true,get ImageData(){approvals++;throw Error('not synchronous')}}
  const put=ctx.putImageData
  ctx.putImageData=function(image,x,y){
    assert.equal(this,ctx)
    const data=image.data
    assert.notEqual(data.buffer,wasm.memory.buffer)
    records.push({image,bytes:Buffer.from(data)})
    put(image,x,y)
    if(records.length===5)wasm.memory.grow(0)
  }
  const p=createEyePlayback(ctx,wasm,{host,surface,zoom:1.025,hz:48})
  try{
    p.play(0)
    for(let i=0;i<8;i++)native.wake()
    p.pressure()
    assert.equal(p.resourceStats().bytes,0)
    assert.equal(p.resume(),true)
    native.wake()
    assert.equal(p.stats().errors,0)
    assert.ok(commits>=10)
    assert.equal(commits,records.length)
  }finally{p.dispose()}
  for(const {image,bytes} of records)
    assert.ok(Buffer.from(image.data).equals(bytes),'retained pixels mutated')
  assert.equal(approvals,0)
  assert.equal(native.timer,null)
})

test('failed registration after direct flush reports one fatal even when its observer disposes twice',()=>{
  const {native,host}=timed(),ctx=plane(),failures=[]
  let flushes=0,wake
  const binding={capabilities:{flush:true},submit(){
    assert.equal(this,binding)
    flushes++
  }}
  host.bindContext=()=>binding
  host.setTimeout=fn=>{wake=fn;throw Error('registration')}
  const p=createEyePlayback(ctx,eyeKernel(),{host,onError(error,info){
    failures.push([error.message,info.fatal])
    p.dispose()
    p.dispose()
    throw Error('observer')
  }})
  p.play(0)
  wake()
  assert.deepEqual(failures,[['registration',true]])
  assert.equal(flushes,1)
  assert.equal(native.timer,null)
  assert.equal(p.resourceStats().disposed,true)
})
