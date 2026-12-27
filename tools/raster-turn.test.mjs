import assert from 'node:assert/strict'
import test from 'node:test'
import {DirectMisa,eyeLayout} from '../examples/characters/misa-360/direct.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {createEyePlayback} from 'aiui-mono3d/misa-eye-v3/playback'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {color,depth,transferStage,turnInputs,view} from './raster-transfer-fixtures.mjs'

const stripBudget=4*1024*1024
function verify(actor,ctx,ref,args){
  actor.paint(ctx,...args)
  const expected=view(ref.frame(...args))
  assert(!actor.recalled)
  assert(view(ctx.pixels).equals(expected))
  assert(color(actor.wasm).equals(expected))
  assert(depth(actor.wasm).equals(depth(ref.wasm)))
  assert(actor.stats().stripBytes<=stripBudget)
}

for(const name of ['r2','b'])test(name+' exact turn uses smaller uploads at source-clock poses and preserves both planes',()=>{
  const ctx=transferStage(),actor=new DirectMisa(eyeKernel(name)).configure({turnStrips:true}),ref=new Misa360(eyeKernel('misa-eye-v3'))
  const frames=turnInputs(),{traffic}=ctx
  for(const frame of frames)verify(actor,ctx,ref,frame)
  assert.equal(traffic.puts,frames.length)
  const bandBytes=frames.length*eyeLayout.bandWidth*eyeLayout.height*4
  assert(traffic.setBytes+traffic.fillBytes<bandBytes)
  assert(traffic.putBytes+traffic.clearBytes<bandBytes)
  assert(actor.stats().stripPeak>0&&actor.stats().stripPeak<=stripBudget)
  assert.equal(actor.used,0)
  actor.pressure()
  assert.equal(actor.stats().stripBytes,0)
  for(const f of frames.slice(0,5))verify(actor,ctx,ref,f)
  assert.equal(actor.stats().stripBytes,0)
  assert(actor.resume())
  for(const f of frames.slice(9,12))verify(actor,ctx,ref,f)
  assert(actor.stats().stripBytes>0)
  actor.dispose()
  assert.equal(actor.stats().stripBytes,0)
})

test('turn strips release on context change, rebinding, stills and transitions to the full or guarded frame',()=>{
  const a=new DirectMisa(eyeKernel()).configure({turnStrips:true}),ref=new Misa360(eyeKernel('misa-eye-v3'))
  let ctx=transferStage()
  for(let i=0;i<300;i++){
    const zoom=[.95,1.025,1.25,1.75,.5,4][Math.floor(i/50)]
    if(i%43===21)a.wasm.memory.grow(0)
    if(i%67===28)ctx=transferStage()
    if(i%49===29){a.invalidate();ctx.pixels.fill(52)}
    const angle=(i%37)*.17
    verify(a,ctx,ref,[3,i/60,angle,.3*Math.sin(i/7),zoom])
  }
  for(const angle of [.01,.02,.02])verify(a,ctx,ref,[6,0,angle,0,.95])
  assert.equal(a.stats().stripBytes,0)
})

test('checked allocation pressure and rejected native submissions do not reuse partial strips',()=>{
  for(const failure of ['allocation','submit']){
    const ctx=transferStage(),a=new DirectMisa(eyeKernel()).configure({turnStrips:true}),ref=new Misa360(eyeKernel('misa-eye-v3'))
    const [first,second,third,fourth]=turnInputs({count:4})
    verify(a,ctx,ref,first)
    const allocate=ctx.createImageData,put=ctx.putImageData
    let attempts=0
    ctx.createImageData=(w,h)=>{
      if(w<eyeLayout.bandWidth&&failure==='allocation'){attempts++;throw RangeError('strip pressure')}
      return allocate(w,h)
    }
    ctx.putImageData=(pic,x,y)=>{
      if(pic.w<eyeLayout.bandWidth&&failure==='submit'){
        attempts++;ctx.pixels.fill(85);throw Error('lost native upload')
      }
      put(pic,x,y)
    }
    if(failure==='allocation'){
      verify(a,ctx,ref,second)
      assert(a.stats().blocked)
    }else assert.throws(()=>a.paint(ctx,...second),/lost native/)
    verify(a,ctx,ref,third)
    verify(a,ctx,ref,fourth)
    assert.equal(attempts,1)
    assert.equal(a.stats().stripBytes,0)
  }
})

test('ordinary guarded-band upload stays the default and strips never pin a second native upload buffer',()=>{
  const a=new DirectMisa(eyeKernel()),ref=new Misa360(eyeKernel('misa-eye-v3'))
  const ctx=transferStage(),frames=turnInputs({count:8})
  for(const frame of frames)verify(a,ctx,ref,frame)
  assert(!a.stats().turnStrips)
  assert.equal(a.stats().stripPeak,0)
  assert.equal(ctx.traffic.putBytes,8*eyeLayout.bandWidth*eyeLayout.height*4)
  assert.throws(()=>a.configure({turnStrips:'on'}),/strip/)
  a.configure({turnStrips:true})
  for(const frame of frames)verify(a,ctx,ref,frame)
  assert(a.stats().stripBytes>0)
  assert(!a.bandPic&&!a.fullPic&&!a.region)
  a.configure()
  assert.equal(a.stats().stripBytes,0)
  for(const frame of frames)verify(a,ctx,ref,frame)
  assert.equal(a.stats().stripBytes,0)
  a.dispose()
})

test('eye playback requires explicit strip opt-in even while the scene keeps turning',()=>{
  for(const enabled of [false,true]){
    const host=new Clock(),ctx=transferStage()
    const p=createEyePlayback(ctx,eyeKernel(),{host,turn:.4,liveOnly:true,...(enabled&&{turnStrips:true})})
    p.play(6)
    host.advance(400)
    assert.equal(p.stats().errors,0)
    assert.equal(p.stats().cache.turnStrips,enabled)
    assert.equal(p.stats().cache.stripBytes>0,enabled)
    p.pressure()
    assert.equal(p.stats().cache.stripBytes,0)
    p.dispose()
  }
})
