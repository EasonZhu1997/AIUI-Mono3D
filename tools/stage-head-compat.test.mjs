// Old consumers update a visible clock from onFrame. A held frame must not
// invent a submission. Only pages that explicitly opt in can lose callbacks.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {Clock,plane} from './playback-fixtures.mjs'
import {stillMeta} from './stage-hold-fixture.mjs'
import {createStage} from '../lib/stage.js'
import {createQualityStage,qualityProfile} from '../lib/quality.js'

const {meta,files}=stillMeta()
const scene={camera:{mode:'head'},layers:[{id:'one',asset:'original',clip:'hold'}],
  hotspots:[{id:'center',x:215,y:150,width:50,height:50,dwellMs:150}]}

async function replay(options,{quality=false,turn=false,hide=false}={}){
  const ctx=plane(),host=new Clock(),listeners=new Map(),frames=[],confirm=[],errors=[],pixels=[]
  let stale,starts=0,stops=0,closed=0
  const sensor=()=>({
    addEventListener(k,f){listeners.set(k,f);if(k==='reading')stale=f},
    removeEventListener(k,f){if(listeners.get(k)===f)listeners.delete(k)},
    start(){starts++},stop(){stops++}
  })
  const config={hz:40,...options}
  const stage=(quality?createQualityStage:createStage)(ctx,{meta,scene,read:id=>files[id],host,sensor,
    ...(quality?{profile:config,now:()=>host.nowMs}:{playback:config}),
    plugins:[{onFrame:f=>frames.push([host.nowMs,f.elapsedMs,f.layers[0].row]),dispose(){closed++}}],
    onError:e=>errors.push(e.message),onConfirm:()=>confirm.push(host.nowMs)})
  try{
    assert(await stage.show())
    for(let t=25;t<=3000;t+=25){
      host.advance(t)
      if(hide&&t===1900){
        await stage.hide()
        assert(!host.timer&&!host.raf&&!listeners.size)
        ctx.bytes.fill(0)
      }
      if(hide&&t===2150){
        const n=ctx.flushes
        assert(await stage.show())
        assert.equal(ctx.flushes,n+1)
        assert(ctx.bytes.some(Boolean))
      }
      if(t%50===0&&listeners.has('reading')){
        const a=turn?Math.max(0,Math.min(t,1200)-600)*.00025:0
        listeners.get('reading')({timestamp:t,quaternion:[0,Math.sin(a),0,Math.cos(a)]})
      }
      if(host.raf)host.pulse(t)
      pixels.push(createHash('sha256').update(ctx.bytes).digest('hex'))
    }
    const {heldFrames=0,renderCalls,submissions}=stage.stats()
    assert.equal(renderCalls,submissions)
    assert.equal(ctx.flushes,submissions)
    assert.equal(frames.length,submissions)
    return {frames,confirm,pixels,heldFrames}
  }finally{
    const late=host.timer?.fn??host.raf,flushes=ctx.flushes,n=frames.length
    await stage.dispose()
    await stage.dispose()
    late?.()
    stale?.({timestamp:3050,quaternion:[0,0,0,1]})
    host.advance(3500)
    assert.deepEqual([closed,starts,stops,listeners.size,ctx.flushes,frames.length,errors],
      [1,hide?2:1,hide?2:1,0,flushes,n,[]])
    assert(!host.timer&&!host.raf)
  }
}

for(const [name,options,quality] of [
  ['legacy',{onDemand:true}],['disabled',{onDemand:true,holdStill:false}],
  ['profile default',{profile:{onDemand:true}}],['profile overridden',{profile:{onDemand:true,holdStill:true},holdStill:false}],
  ['onDemand disabled',{onDemand:false,holdStill:true}],['onDemand omitted',{holdStill:true}],
  ['quality legacy',{onDemand:true},true],['quality disabled',{onDemand:true,holdStill:false},true]
])test('head clock matches 0.21: '+name,async()=>{
  const {frames,confirm,heldFrames}=await replay(options,{quality})
  assert.equal(frames.length,121)
  assert.deepEqual(frames,Array.from({length:121},(_,i)=>[25*i,25*i,i%4]))
  assert.deepEqual(confirm,[525])
  assert.equal(heldFrames,0)
})

for(const quality of [false,true])test('explicit hold samples dwell without extra submissions, quality='+quality,async()=>{
  const {frames,confirm,heldFrames}=await replay({onDemand:true,holdStill:true},{quality})
  assert.deepEqual(frames,[[0,0,0],[375,375,3]])
  assert.deepEqual(confirm,[525])
  assert.equal(heldFrames,119)
})

for(const hide of [false,true])test('head turn, final stopped pose and disposal, hide/show='+hide,async()=>{
  const run=options=>replay(options,{turn:true,hide})
  const ref=await run({onDemand:false}),legacy=await run({onDemand:true})
  const held=await run({onDemand:true,holdStill:true})
  assert.deepEqual(legacy,ref)
  assert.deepEqual(held.pixels,ref.pixels)
  assert.deepEqual(held.confirm,hide?[525,2625]:[525])
  assert.deepEqual(held.confirm,ref.confirm)
  assert.deepEqual(held.frames.map(f=>f[0]),[0,375,...Array.from({length:12},(_,i)=>675+50*i),...hide?[2150,2475]:[]])
  assert.equal(held.frames.length+held.heldFrames,ref.frames.length)
  assert.notEqual(held.pixels[0],held.pixels[48])
})

test('a quality profile preserves its old shape unless holdStill is enabled',()=>{
  assert.deepEqual(qualityProfile({holdStill:false}),qualityProfile())
  assert.throws(()=>qualityProfile({holdStill:'false'}),RangeError)
  assert.throws(()=>qualityProfile({character:'eye-v3',holdStill:true}),RangeError)
})
