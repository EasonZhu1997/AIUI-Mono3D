import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {buildTurn} from '../examples/characters/misa-eye-v3/turn-build.mjs'
import {packOcclusion,verifyOcclusion} from '../examples/characters/misa-eye-v3/turn-occlusion.mjs'
import {HalfTurnMisa} from '../examples/characters/misa-eye-v3/half-turn.js'
import {Clock} from './playback-fixtures.mjs'
import {compareTurn} from './turn-compare.mjs'
import {color,depth,transferStage,view} from './raster-transfer-fixtures.mjs'

const open=b=>new WebAssembly.Instance(new WebAssembly.Module(b.bytes)).exports
const base=await buildTurn('r2'),trial=await buildTurn('r2',{half:true})

test('compression preserves every bit required by a sector, even when rows share a code',()=>{
  // Exercise the partition independently of the slow C++ geometry proof.
  const sectors=readFileSync(new URL('../examples/characters/misa-eye-v3/sectors.bin',import.meta.url))
  const [jog,easy]=[6,7].map(clip=>{
    const count=clip===6?150:300,proof=Buffer.alloc(count*4096)
    for(let k=0;k<32;k++)for(let r=0;r<count;r++){
      const q=clip*4+Math.floor(4*r/count),src=(q*32+k)*128,dst=(k*count+r)*128
      sectors.copy(proof,dst,src,src+128)
      proof[dst+r%125]=0
    }
    return proof
  })
  const table=packOcclusion(jog,easy)
  assert.equal(verifyOcclusion(jog,easy,table).words,460800)
  table.fill(0,14400)
  assert.throws(()=>verifyOcclusion(jog,easy,table))
})

test('smooth-turn checks all three mask regions and preserves moving, fixed and saved images',async()=>{
  for(const opts of [{occlusion:true},{occlusion:1,shortSpans:true}])
    await assert.rejects(buildTurn('r2',opts),RangeError)
  const options={half:true,shortSpans:true}
  const control=await buildTurn('r2',{...options,occlusion:false})
  const full=await buildTurn('r2',{shortSpans:true,occlusion:false})
  const digest=w=>createHash('sha256').update(w.bytes).digest('hex')
  assert.equal(digest(control),'5fc5b91c91143d8613e8a505a37f262bd6406c063996c35b7399833ffba6f117')
  assert.equal(digest(full),'3f079401d713f883c97dc7696f1ad827a756815d86b9057f0594ff6c8e8041cb')
  const build=await buildTurn('r2',options),a=open(control),b=open(build)
  for(const address of [262912,277311,1635840,1663999,141536,153567]){
    const bad=open(build)
    new Uint8Array(bad.memory.buffer)[address]^=1
    assert.throws(()=>bad.init(),WebAssembly.RuntimeError)
  }
  a.init();b.init()
  assert.deepEqual(Object.keys(a),Object.keys(b))
  assert.equal(b.memory.buffer.byteLength,43*65536)
  const packed=w=>Buffer.from(w.memory.buffer,2540000,192*352*4)
  const box=w=>Buffer.from(w.memory.buffer,74000,16)
  function check(row,yaw,zoom){
    const args=[row,Math.cos(yaw),Math.sin(yaw),1,0,zoom]
    for(const [entry,save] of [['turn',false],['present',false],['present',true]]){
      assert.equal(b[entry](...args,save),a[entry](...args,save))
      assert(color(a).equals(color(b))&&depth(a).equals(depth(b)))
      assert(packed(a).equals(packed(b))&&box(a).equals(box(b)))
    }
  }
  for(const row of [899,900,937,938,1049,1050,1124,1125,1275,1349])
    for(const yaw of [0,.01,Math.PI/2,2.7,5.9])for(const zoom of [.95,1.025])check(row,yaw,zoom)
  if(process.env.MONO3D_ALL==='1')for(let row=900;row<1350;row++)for(let k=0;k<32;k++)
    check(row,(k+((row+k)%2?.49999:-.49999))*Math.PI/16,.95)

  // Make the lookup observable in this disposable instance. With no bits
  // set, only the two eligible moving views should become blank.
  new Uint8Array(b.memory.buffer,1635840,220*128).fill(0)
  new Uint8Array(b.memory.buffer,141536,94*128).fill(0)
  for(const row of [900,1050]){
    a.present(row,.8,.6,1,0,.95,false)
    b.present(row,.8,.6,1,0,.95,false)
    assert(color(a).some(Boolean))
    assert(!color(b).some(Boolean))
    // Restore both full scratch planes before comparing reduced calls.
    for(const w of [a,b])w.present(row,1,0,1,0,.95,false)
    assert(color(a).equals(color(b))&&depth(a).equals(depth(b)))
    check(row,0,.95)
    check(row,.35,1.025)
  }
  check(899,.35,.95)
})

test('prebuilt direct R2 preserves fixed views and cache writes across all eight motions',()=>{
  const read=name=>readFileSync(new URL('../examples/characters/misa-eye-v3/'+name,import.meta.url))
  const a=open({bytes:read('r2.wasm')}),b=open({bytes:read('r2-turn.wasm')})
  a.init();b.init()
  assert.deepEqual(Object.keys(b),Object.keys(a))
  assert.equal(b.memory.buffer.byteLength,a.memory.buffer.byteLength)
  const packed=w=>Buffer.from(w.memory.buffer,2540000,192*352*4)
  const box=w=>Buffer.from(w.memory.buffer,74000,16)
  const step=process.env.MONO3D_ALL==='1'?1:25
  for(let row=0;row<1350;row+=step)for(const yaw of [0,Math.PI/2])for(const save of [false,true]){
    const args=[row,Math.cos(yaw),Math.sin(yaw),1,0,.95,save]
    assert.equal(b.present(...args),a.present(...args))
    for(const plane of [color,depth,packed,box])assert(plane(a).equals(plane(b)),args.join(','))
  }
})

test('short spans preserve both renderers and reproduce the default R2 kernel',async()=>{
  for(const [profile,opts] of [['stock',{}],['r2',{scan:false}],['r2',{mask:false}],['r2',{shortSpans:1}]])
    await assert.rejects(buildTurn(profile,{shortSpans:true,...opts}),RangeError)
  for(const half of [false,true]){
    const ref=half?trial:base
    assert((await buildTurn('r2',{half,shortSpans:false})).bytes.equals(ref.bytes))
    const {bytes}=await buildTurn('r2',{half,shortSpans:true})
    if(!half)assert(bytes.equals(readFileSync(new URL('../examples/characters/misa-eye-v3/r2-turn.wasm',import.meta.url))))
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

test('turn quality ignores short bursts, recovers in motion and resists oscillation',()=>{
  // Start every 40 ms or when the preceding paint finishes. Record the decision at paint end,
  // effective on the next frame. The adjacent test checks actual pixels.
  function replay(cost,frames=180,threshold=26){
    const host=new Clock(),ctx={clearRect(){}},changes=[]
    const actor=new HalfTurnMisa(open(trial),threshold,()=>host.now())
    let ms
    actor.paint=()=>{host.nowMs+=ms;return true}
    for(let i=1;i<=frames;i++){
      host.nowMs=Math.max(host.nowMs,(i-1)*40)
      const half=actor.half
      ms=cost(i,half)
      actor.paintTurn(ctx,6,0,0,.95,true)
      if(actor.half!==half)changes.push([i,host.now(),actor.half])
    }
    return changes
  }
  const enter=[16,634,true]
  assert.deepEqual(replay(()=>19),[])
  for(const burst of [[30,36,41,34,32],Array(10).fill(34)])
    assert.deepEqual(replay(i=>burst[i-41]??19),[])
  assert.deepEqual(replay(()=>34),[enter])
  for(const slow of [18,20]){
    assert.deepEqual(replay((i,half)=>half?slow:34,3000),[enter])
    assert.deepEqual(replay((i,half)=>i<=60?(half?slow:34):(half?12:19)),[enter,[88,3492,false]])
  }
  assert.deepEqual(replay(i=>i%2?25:27),[])
  assert.deepEqual(replay((i,half)=>half?(i%2?21:23):34),[enter])
  assert.deepEqual(replay((i,half)=>half?33:34),[enter])
  // Even an immediate improvement must last through the minimum stay.
  // A failed return needs fresh evidence or a much later retry.
  const relapse=[enter,[54,2134,false],[70,2794,true]]
  assert.deepEqual(replay((i,half)=>half?14:34,822),[...relapse,[821,32814,false]])
  assert.deepEqual(replay((i,half)=>i>120?(half?12:19):(half?14:34)),[...relapse,[148,5892,false]])
  // At T=28 the recovery cutoff is 16.8 ms, above the default 15.6 ms.
  assert.deepEqual(replay((i,half)=>half?16:34),[enter])
  assert.deepEqual(replay((i,half)=>i<=60?(half?17:34):(half?16:23),120,28),[enter,[88,3496,false]])
})

test('half rows never enter the cache and fixed views restore full detail',()=>{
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
    for(let i=0;i<16;i++){draw(34);assert.equal(actor.half,i===15)}
    for(let i=0;i<10;i++){draw(4,true,i%2);assert(actor.half)}
    for(let i=0;i<7;i++)draw(1,false)
    assert(!actor.half&&actor.recalled&&actor.used>0)
  }
  actor.invalidate()
  assert.throws(()=>new HalfTurnMisa(w,0),RangeError)
  const custom=new HalfTurnMisa(w,36,()=>host.now())
  cost=34
  for(let i=0;i<24;i++)custom.paintTurn(ctx,0,0,0,.95,true)
  assert(!custom.half)
  delete ctx.clearRect
  for(let i=0;i<24;i++)draw(40)
  assert(!actor.half)
})
