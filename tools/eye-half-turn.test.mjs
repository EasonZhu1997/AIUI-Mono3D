import test from 'node:test'
import assert from 'node:assert/strict'
import {buildTurn} from '../examples/characters/misa-eye-v3/turn-build.mjs'
import {HalfTurnMisa} from '../examples/characters/misa-eye-v3/half-turn.js'
import {Clock} from './playback-fixtures.mjs'
import {compareTurn} from './turn-compare.mjs'
import {color,depth,transferStage,view} from './raster-transfer-fixtures.mjs'

const open=b=>new WebAssembly.Instance(new WebAssembly.Module(b.bytes)).exports
const base=await buildTurn('r2'),trial=await buildTurn('r2',{half:true})

test('short spans preserve both renderers and the default builds',async()=>{
  for(const [profile,opts] of [['stock',{}],['r2',{scan:false}],['r2',{mask:false}],['r2',{shortSpans:1}]])
    await assert.rejects(buildTurn(profile,{shortSpans:true,...opts}),RangeError)
  for(const half of [false,true]){
    const ref=half?trial:base
    assert((await buildTurn('r2',{half,shortSpans:false})).bytes.equals(ref.bytes))
    const {bytes}=await buildTurn('r2',{half,shortSpans:true})
    assert(!bytes.equals(ref.bytes))
    const degrees=process.env.MONO3D_ALL==='1'?1:15
    compareTurn(base.bytes,bytes,{full:true,degrees})
    if(half)compareTurn(base.bytes,bytes,{half:true,degrees})
  }
})

test('span lighting only changes covered half-row intensities',async t=>{
  for(const opts of [{spanLight:true},{half:true,spanLight:1}])
    await assert.rejects(buildTurn('r2',opts),RangeError)
  const degrees=process.env.MONO3D_ALL==='1'?1:15
  for(const shortSpans of [false,true]){
    const {bytes}=await buildTurn('r2',{half:true,shortSpans,spanLight:true})
    const stats=compareTurn(base.bytes,bytes,{half:true,light:true,degrees})
    assert(stats.meanAbsolute>0&&stats.meanAbsolute<=stats.max)
    t.diagnostic(JSON.stringify({shortSpans,...stats}))
  }
})

test('half rows sample exactly the original even lines and preserve wide and cache calls',async t=>{
  for(const [profile,opts] of [['stock',{half:true}],['r2',{half:1}],['r2',{half:true,scan:false}],['r2',{half:true,mask:false}]])
    await assert.rejects(buildTurn(profile,opts),RangeError)
  const a=open(base),b=open(trial)
  a.init();b.init()
  assert.equal(b.memory.buffer.byteLength,43*65536)
  assert.throws(()=>b.turn(-1,1,0,1,0,.95),WebAssembly.RuntimeError)
  const args=[900,1,0,1,0,.95,false]
  assert.equal(a.present(...args),b.present(...args))
  assert(color(a).equals(color(b))&&depth(a).equals(depth(b)))
  t.diagnostic(JSON.stringify(compareTurn(base.bytes,trial.bytes,{half:true,degrees:5})))
})

test('rolling median latches once per turn, never caches reduced images and restores fixed views',()=>{
  const host=new Clock(),ctx=transferStage(false),ref=open(base),w=open(trial)
  ref.init()
  const actor=new HalfTurnMisa(w,26,()=>host.now())
  const put=ctx.putImageData
  let cost=0
  ctx.putImageData=(...args)=>{put(...args);host.nowMs+=cost}
  function draw(ms,live=true,id=6){
    cost=ms
    const half=live&&actor.half,yaw=.35
    assert(actor.paintTurn(ctx,id,.25,yaw,.95,live))
    ref.render(150*id+15,Math.cos(yaw),Math.sin(yaw),1,0,.95,480,352)
    const expected=color(ref)
    if(half)for(let i=0;i<352;i+=2)expected.copyWithin((i+1)*1920,i*1920,(i+1)*1920)
    assert(view(ctx.pixels).equals(expected))
    if(live)assert.equal(actor.used,0)
  }
  for(const ms of [16,17,18,19,18,17,95,18,19,18,17,18,26,26,26,26,26]){
    draw(ms)
    assert(!actor.half)
  }
  for(let round=0;round<3;round++){
    actor.invalidate()
    for(let i=0;i<7;i++){draw(34);assert.equal(actor.half,i===6)}
    for(let i=0;i<10;i++){draw(4,true,i%2);assert(actor.half)}
    for(let i=0;i<7;i++)draw(1,false)
    assert(!actor.half&&actor.recalled&&actor.used>0)
  }
  actor.invalidate()
  assert.throws(()=>new HalfTurnMisa(w,0),RangeError)
  const custom=new HalfTurnMisa(w,36,()=>host.now())
  cost=34
  for(let i=0;i<10;i++)custom.paintTurn(ctx,0,0,0,.95,true)
  assert(!custom.half)
  delete ctx.clearRect
  for(let i=0;i<10;i++)draw(40)
  assert(!actor.half)
})
