import test from 'node:test'
import assert from 'node:assert/strict'
import {createStage} from '../lib/stage.js'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {Clock,plane} from './playback-fixtures.mjs'

const {meta,files}=gymAssets(),scene={layers:[{id:'coach',asset:'original',clip:'jog'},
  {id:'peer',asset:'original',clip:'boxing'}]}
function fixture(plugins,markers){
  const ctx=plane(),host=new Clock(),errors=[]
  const stage=createStage(ctx,{scene,host,meta,read:id=>files[id],plugins,markers,
    onError(e,s){errors.push([e.message,s.phase]);throw Error('observer error')}})
  return {stage,ctx,host,errors}
}

test('plugins only see detached, immutable frames, public counters and events after submission',async()=>{
  let api,disposed=0
  const frames=[],events=[]
  const plugin={install:a=>{api=a},onFrame:f=>frames.push(f),onEvent:e=>events.push(e),dispose(){disposed++}}
  const {stage,ctx,host,errors}=fixture([plugin,plugin])
  assert.deepEqual(Object.keys(api).sort(),['metrics','scene','stats'])
  assert(await stage.show())
  const first=frames[0]
  assert.deepEqual(first.layers.map(l=>l.row),[0,0])
  for(const change of [()=>{first.layers[0].row=123},()=>{first.camera.matrix[0]=0},
    ()=>{api.scene.layers.length=0},()=>{events[0].type='other'},
    ()=>{api.stats().layers.pop()},()=>{api.metrics().submit.count=-1}])assert.throws(change,TypeError)
  host.advance(220)
  assert.equal(frames.length,ctx.flushes)
  assert.equal(api.metrics().submit.count,ctx.flushes)
  assert.equal(api.metrics().pose.count,frames.length-1)
  assert.deepEqual(first.layers.map(l=>l.row),[0,0])
  assert(!('poseKey' in first)&&!('actor' in first.layers[0]))
  stage.hide()
  assert.deepEqual(events.map(e=>e.type),['show','hide'])
  await stage.dispose()
  await stage.dispose()
  assert.equal(api.metrics(),null)
  assert.equal(disposed,1)
  assert.deepEqual(errors,[])
})

test('throwing install, frame, event, cleanup, reporting and rejected hooks cannot poison other plugins',async()=>{
  const released=[],frames=[]
  function fail(method){
    return {dispose(){released.push(method)},[method](){throw Error(method)}}
  }
  const {stage,host,errors}=fixture([fail('install'),fail('onFrame'),fail('onEvent'),fail('dispose'),
    {onFrame(){return Promise.reject(Error('async'))}},{onFrame:f=>frames.push(f)}])
  assert(await stage.show())
  host.advance(100)
  await stage.dispose()
  assert.deepEqual(released,['install','onEvent','onFrame'])
  assert.deepEqual(errors.map(x=>x[1]),['plugin.install','plugin.onEvent','plugin.onFrame','plugin.onFrame','plugin.dispose'])
  assert.equal(stage.stats().errors,0)
  assert.equal(frames.length,stage.stats().submissions)
  assert(frames.length>3)
  assert(!host.raf&&!host.timer)
})

test('reentrant hide, disposal and clip replacement fence remaining frame and event observers',async()=>{
  for(const action of ['hide','dispose','select']){
    let count=0,disposed=0
    const {stage,host,ctx,errors}=fixture([
      {onFrame(){action==='select'?stage.select('coach','boxing'):stage[action]()}},
      {onFrame(){count++},dispose(){disposed++}}
    ])
    await stage.show()
    assert.equal(count,0)
    if(action==='select'){
      assert.equal(ctx.flushes,2)
      assert.equal(stage.stats().layers[0].clip,'boxing')
    }else assert(!host.raf&&!host.timer)
    await stage.dispose()
    assert.equal(disposed,1)
    assert.deepEqual(errors,[])
  }
  let later=0
  const {stage,ctx}=fixture([{onEvent(){stage.dispose()}},{onEvent(){later++}}])
  assert(!await stage.show())
  assert.equal(ctx.flushes+later,0)
})

test('optional authoring sidecar uses source time including zero, jumps and cut resets, never hidden time',async()=>{
  const seen=[],intervals=[]
  const track={count:150,fps:60,events:[{id:'start',row:0,timeMs:0},{id:'step',row:3,timeMs:50}]}
  const markers={tracks:{jog:track},*eventsBetween(t,a,b){
    intervals.push([a,b])
    for(const event of t.events)if((a===null||event.timeMs>a)&&event.timeMs<=b)
      yield {...event,cycle:0,atMs:event.timeMs}
  }}
  const {stage,host,errors}=fixture([{onEvent:e=>{if(e.type==='marker')seen.push(e)}}],markers)
  assert(await stage.show())
  host.wake(110)
  stage.hide()
  host.advance(3010)
  await stage.show()
  stage.select('coach','boxing')
  stage.select('coach','jog')
  assert.deepEqual(seen.map(e=>[e.layer,e.row,e.atMs]),[['coach',0,0],['coach',3,50],['coach',0,0]])
  assert.deepEqual(intervals,[[null,0],[0,110],[110,110],[null,0]])
  assert.deepEqual(errors,[])
  await stage.dispose()
  assert.throws(()=>fixture([],{...markers,tracks:{jog:{count:1,fps:30}}}),/marker track/)
})
