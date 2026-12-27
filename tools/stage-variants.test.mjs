import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createVariantStage} from '../lib/stage-variants.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {Clock,plane} from './playback-fixtures.mjs'
import {depth,view} from './raster-transfer-fixtures.mjs'

const read=path=>readFileSync(new URL('../examples/characters/'+path,import.meta.url))
const r2={character:'eye-v3',kernel:'r2',id:6,row:35,zoom:1.025,yaw:Math.PI/2}
const b={...r2,kernel:'b'}
const stock={...r2,kernel:'stock'},original={...stock,character:'360'}
function fixture(t,opts={}){
  const host=new Clock(),ctx=plane(),events=[],errors=[]
  const stage=createVariantStage(ctx,{read,now:()=>0,playback:{host,hz:40},
    onSubmit:sample=>events.push(sample),onError:(e,d)=>errors.push([e.message,d.phase,d.fatal]),...opts})
  t.after(()=>stage.dispose())
  return {stage,host,ctx,events,errors}
}
function truth(character){
  const file=character==='360'?'misa-360/misa360.wasm':'misa-eye-v3/misa-eye-v3.wasm'
  return new Misa360(new WebAssembly.Instance(new WebAssembly.Module(read(file))).exports)
}
function compare(stage,ctx,source,spec,row){
  const pixels=source.frame(spec.id,row/60,spec.yaw,spec.pitch??0,spec.zoom)
  assert(view(ctx.bytes).equals(view(pixels)),'color at '+row)
  const sample=new Uint32Array(480*352)
  assert(stage.copyDepth(sample))
  assert(Buffer.from(sample.buffer).equals(depth(source.wasm)),'depth at '+row)
}

for(const spec of [stock,original,r2,b]){
  test(spec.character+' '+spec.kernel+' reuses initialized code, row views and its own tables',t=>{
    let reads=0
    const {stage,ctx,host,events,errors}=fixture(t,{read(path){reads++;return read(path)}})
    const source=truth(spec.character)
    assert.equal(stage.prepare([spec,{...spec,row:36}]),2)
    assert.equal(stage.copyDepth(new Uint32Array(480*352)),false)
    assert.equal(ctx.flushes,0)
    assert(!host.raf&&!host.timer)
    assert(stage.play(spec))
    const v=stage.stats().variants
    assert.equal(v.instances,1)
    assert.equal(v.prepared,2)
    assert.equal(v.rowHits,1)
    assert.equal(v.warmHits,1)
    assert.equal(v.playHitRate,1)
    assert.equal(v.keyBytes,1296)
    assert.equal(v.resident[0].rows,2)
    assert.equal(v.resident[0].tableBytes,spec.kernel==='b'?171272:spec.kernel==='r2'?139264:0)
    compare(stage,ctx,source,spec,35)
    host.wake(25)
    compare(stage,ctx,source,spec,36)
    // Cross both a quarter boundary and the turn-mask range. Pitch and
    // unsupported zoom must use the kernel's original unmasked path.
    for(const [id,row,yaw,pitch,zoom] of [[6,38,1.52,0,1.025],[6,139,2.47,0,.95],
        [0,121,0,0,1.025],[7,299,Math.PI,.11,.86],[0,0,0,.2,1.025]]){
      const next={...spec,id,row,yaw,pitch,zoom}
      assert(stage.play(next))
      assert.equal(events.at(-1).row,row)
      compare(stage,ctx,source,next,row)
    }
    assert.deepEqual(errors,[])
    assert.equal(reads,1)
    assert.equal(stage.stats().variants.hits,7)
    assert.equal(stage.stats().variants.rowHits,2)
    assert.equal(ctx.flushes,7)
    stage.dispose()
    assert.equal(stage.stats().variants.retainedBytes,0)
    assert(!host.timer&&!host.raf)
  })
}

test('same pose under different kernels is isolated, bounded and evicted on capacity or pressure',t=>{
  const {stage,ctx,host}=fixture(t,{capacity:2,maxRows:1,maxBytes:87*65536})
  assert.equal(stage.prepare([r2,b]),2)
  for(const spec of [b,r2,b])assert(stage.play(spec))
  let v=stage.stats().variants
  assert.equal(v.hits,3)
  assert.equal(v.misses,2)
  assert.equal(v.warmHits,2)
  assert.equal(v.retainedBytes,87*65536)
  assert.equal(v.peakBytes,v.maxBytes)
  assert(stage.play(original))
  v=stage.stats().variants
  assert.equal(v.evictions,1)
  assert.deepEqual(v.resident.map(e=>e.key),['eye-v3:b','360:stock'])
  assert(v.resident.every(e=>e.rows<=1))
  const before=ctx.flushes
  stage.pressure()
  v=stage.stats().variants
  assert(v.blocked)
  assert.equal(v.uncachedBytes,39*65536)
  assert.equal(v.retainedBytes+v.imageBytes+v.modules.entries,0)
  assert.equal(v.resident[0].rows,0)
  host.wake(25)
  assert.equal(ctx.flushes,before+1)
  stage.hide()
  assert(!host.timer&&!host.raf)
  assert(!stage.play(b))
  stage.show()
  assert(stage.resume())
  assert(stage.play(b))
  assert.equal(stage.stats().variants.retainedBytes,44*65536)
  stage.dispose()
  stage.dispose()
  assert(!stage.play(stock))
  assert.deepEqual(stage.stats().variants.resident,[])
})

test('zero retained budget skips speculative loading but plays the exact cold source',t=>{
  const {stage,ctx}=fixture(t,{maxBytes:0})
  assert.equal(stage.prepare([r2,b]),0)
  assert.equal(stage.stats().variants.modules.misses,0)
  assert(stage.play(b))
  compare(stage,ctx,truth('eye-v3'),b,35)
  const v=stage.stats().variants
  assert.equal(v.retainedBytes+v.peakBytes+v.modules.entries,0)
  assert.equal(v.bypasses,3)
  assert.equal(v.playHitRate,0)
  assert.equal(v.uncachedBytes,44*65536)
  assert.equal(v.resident[0].rows,0)
})

test('warm timer, first-frame timer, low power and host failures have distinct counters',t=>{
  let clock=0
  const {stage,ctx,errors,host}=fixture(t,{now:()=>clock,read(path){clock+=10;return read(path)},
    warmMs:5,firstFrameMs:8})
  assert.equal(stage.prepare([r2,b]),0)
  assert.equal(stage.stats().variants.prepareMs,10)
  assert.equal(stage.stats().variants.warmStops,1)
  assert.equal(stage.stats().variants.modules.misses,1)
  assert.equal(ctx.flushes,0)
  stage.setLowPower(true)
  assert.equal(stage.prepare([b]),0)
  assert.equal(stage.stats().variants.rateDowns,1)
  stage.setLowPower(false)
  const send=ctx.flush.bind(ctx)
  ctx.flush=()=>{ctx.flush=send;throw Error('upload')}
  assert(stage.play(b))
  assert.equal(stage.stats().variants.firstMs,null)
  assert(!stage.copyDepth(new Uint32Array(480*352)))
  assert.deepEqual(errors,[['upload','draw',false]])
  host.wake()
  assert.equal(stage.stats().variants.firstMs,10)
  assert.equal(stage.stats().variants.firstMisses,1)
  assert.equal(stage.stats().submissions,1)
})

test('wrong kernel bytes and malformed jobs never publish; optional warm failure is recoverable',t=>{
  let bad=true
  const {stage,ctx,errors}=fixture(t,{read:path=>bad?read('misa-eye-v3/b.wasm'):read(path)})
  assert.equal(stage.prepare([r2]),0)
  assert.deepEqual(errors,[['Quality kernel mismatch','prepare',false]])
  assert.throws(()=>stage.play(r2),/mismatch/)
  assert.equal(stage.stats().variants.retainedBytes,0)
  assert.equal(ctx.flushes,0)
  bad=false
  for(const invalid of [{...r2,row:150},{...r2,scale:2},{...r2,kernel:'unknown'},
      {...r2,id:8},{...r2,pitch:NaN},{...original,kernel:'b'}])assert.throws(()=>stage.play(invalid))
  assert(stage.play(r2))
  assert.equal(ctx.flushes,1)
})

test('reader reentry cannot publish a stale warm job or steal a newer controller',t=>{
  let stage,inside=false
  const p=fixture(t,{read(path){
    if(!inside){inside=true;stage.play(b)}
    return read(path)
  }})
  stage=p.stage
  assert.equal(stage.prepare([r2]),0)
  assert.equal(stage.stats().variants.key,'eye-v3:b')
  assert.deepEqual(stage.stats().variants.resident.map(v=>v.key),['eye-v3:b'])
  assert.equal(p.ctx.flushes,1)
  assert.deepEqual(p.errors,[])
})

test('pressure during the first upload cancels its publication and retries on the same clock',t=>{
  const {stage,ctx,errors,host}=fixture(t)
  const put=ctx.putImageData.bind(ctx)
  ctx.putImageData=(...args)=>{put(...args);ctx.putImageData=put;stage.pressure()}
  assert(!stage.play(b))
  assert.equal(stage.stats().submissions,0)
  assert.equal(ctx.flushes,0)
  assert.equal(stage.stats().variants.retainedBytes,0)
  assert(!stage.copyDepth(new Uint32Array(480*352)))
  host.wake(25)
  assert.equal(ctx.flushes,1)
  assert.equal(stage.stats().submissions,1)
  assert.deepEqual(errors,[])
})

test('reselection inside the clock and a late timer cannot switch back to an old instance',t=>{
  let stage,replace=false
  const p=fixture(t,{now(){if(replace){replace=false;stage.play(b)}return 5}})
  stage=p.stage
  assert(stage.play(stock))
  const late=p.host.timer.fn
  replace=true
  assert(!stage.play(r2))
  late()
  assert.deepEqual(p.events.map(f=>f.key),['eye-v3:stock','eye-v3:b'])
  assert.equal(stage.stats().variants.key,'eye-v3:b')
  assert.deepEqual(p.errors,[])
  compare(stage,p.ctx,truth('eye-v3'),b,35)
})

for(const hook of ['createImageData','putImageData','flush']){
  test('dispose from '+hook+' retires outstanding callbacks and rows',t=>{
    const {stage,host,ctx,errors}=fixture(t)
    const native=ctx[hook].bind(ctx)
    ctx[hook]=(...args)=>{stage.dispose();return native(...args)}
    assert(!stage.play(r2))
    assert(!host.timer&&!host.raf)
    assert.equal(stage.stats().submissions,0)
    assert.equal(stage.stats().variants.imageBytes,0)
    assert.equal(stage.stats().variants.modules.entries,0)
    assert.deepEqual(stage.stats().variants.resident,[])
    assert.deepEqual(errors,[])
  })
}
