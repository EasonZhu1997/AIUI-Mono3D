import assert from 'node:assert/strict'
import test from 'node:test'
import {createQualityStage} from '../lib/quality.js'
import {createStage} from '../lib/stage.js'
import {Clock,plane} from './playback-fixtures.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {markClip,eventsBetween} from './authoring/markers.js'

const {files,meta}=gymAssets()
const layers=[{asset:'original',clip:'jog'},{asset:'original',clip:'boxing'}]
const tracks=Object.fromEntries(meta.tracks.slice(1).map(({id,frames,fps})=>
  [id,markClip({count:frames,fps},[{id:'start',row:0}])]))
function run(t,options={},build=createStage){
  const host=new Clock(),ctx=plane(),events=[],errors=[]
  const p=build(ctx,{meta,read:id=>files[id],host,scene:{layers},markers:{tracks,eventsBetween},
    plugins:[{onEvent:e=>events.push(e)}],onError:e=>errors.push(e),...options})
  t.after(async()=>{await p.dispose();assert(!host.timer&&!host.raf)})
  return {p,host,ctx,events,errors}
}
for(const op of ['select','seek']){
  test('a new layer selection from the '+op+' clock owns its markers and start',async t=>{
    const {p,host,events}=run(t)
    assert(await p.show())
    host.advance(100)
    events.length=0
    host.now=function(){
      delete host.now
      assert(p.select('0','jog'))
      host.advance(150)
      return 100
    }
    const accepted=op==='select'?p.select('0','boxing'):p.seek('0',33)
    host.advance(175)
    assert.deepEqual(events.map(e=>[e.type,e.clip]),[['select','jog'],['marker','jog']])
    assert.deepEqual(p.stats().layers.map(l=>l.row),[4,8])
    assert.equal(accepted,false)
  })
}
const profile={character:'gym',warm:true}
for(const op of ['hide','pressure','dispose']){
  for(const phase of ['prepare','show']){
    test(op+' from the '+phase+' clock cannot publish a stale Stage',async t=>{
      let first=true
      const {p,ctx,host,errors}=run(t,{profile,now(){
        if(first){first=false;p[op]()}
        return 0
      }},createQualityStage)
      const result=await p[phase]()
      assert.equal(result,false)
      assert.equal(p.stats().actors,0)
      assert.equal(p.stats().quality.memory.reservedActorBytes,0)
      assert.equal(p.stats().quality.prepared,0)
      assert.equal(ctx.flushes+errors.length,0)
      assert(!host.timer&&!host.raf)
      if(op!=='dispose')assert(await p.show())
    })
  }
}
test('release after priming, before publishing readiness',async t=>{
  let calls=0
  const {p}=run(t,{profile,now(){if(++calls===4)p.hide();return 0}},createQualityStage)
  assert(!await p.prepare())
  assert.equal(p.stats().quality.prepared,0)
  assert(!p.stats().quality.ready)
  assert(await p.show())
})

test('a clock cut during first-frame accounting notifies only the newer frame',async t=>{
  let calls=0
  const frames=[]
  const {p}=run(t,{profile,now(){
    if(++calls===2){p.select('0','boxing');return 80}
    return calls
  },plugins:[{onFrame:f=>frames.push(f.layers[0].clip)}]},createQualityStage)
  assert(await p.show())
  assert.deepEqual(frames,['boxing'])
  assert.equal(p.stats().quality.firstMs,2)
  assert.equal(p.stats().quality.budgetMisses,0)
})

test('a replacement show inside the setup clock owns both surface and timeline',async t=>{
  let next
  const {p,ctx,host}=run(t,{profile,now(){
    if(!next){next=true;next=p.show()}
    return 0
  }},createQualityStage)
  assert(!await p.show())
  assert(await next)
  assert.equal(ctx.flushes,1)
  host.advance(100)
  assert.deepEqual(p.stats().layers.map(l=>l.row),[5,4])
})

test('hiding during surface allocation keeps the original source cursors available for retry',async t=>{
  const {p,host,ctx,events,errors}=run(t,{profile},createQualityStage)
  assert(await p.show())
  host.advance(100)
  assert(p.select('0','boxing'))
  host.advance(150)
  await p.hide()
  const make=ctx.createImageData
  ctx.createImageData=(...args)=>{
    ctx.createImageData=make
    p.hide()
    return make(...args)
  }
  const submissions=ctx.flushes
  assert(!await p.show())
  assert.equal(ctx.flushes,submissions)
  assert.equal(p.stats().actors,0)
  assert(!host.timer&&!host.raf)
  assert(await p.show())
  assert.deepEqual(p.stats().layers.map(l=>[l.clip,l.row]),[['boxing',2],['boxing',7]])
  assert.equal(events.filter(e=>e.type==='marker').length,3)
  assert.deepEqual(errors,[])
})

test('a new show from timer cancellation owns the restored stage',async t=>{
  const {p,host,ctx,errors}=run(t,{profile},createQualityStage)
  assert(await p.show())
  host.advance(100)
  const submissions=ctx.flushes
  let next
  host.clearTimeout=function(id){
    delete host.clearTimeout
    this.clearTimeout(id)
    next=p.show()
  }
  await p.hide()
  assert(await next)
  host.advance(150)
  assert.equal(p.stats().actors,1)
  assert(host.timer&&host.raf)
  assert(ctx.flushes>=submissions+2)
  assert.deepEqual(errors,[])
})
