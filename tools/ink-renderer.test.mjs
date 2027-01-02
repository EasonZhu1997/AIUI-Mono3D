import test from 'node:test'
import assert from 'node:assert/strict'
import {selectInkRenderer,openInkPlayback,createInkPlayback,inkHost,inkModelMinimum} from 'aiui-mono3d/ink'
import {selectInkRenderer as rootSelector} from 'aiui-mono3d'
const nav={versions:{ink:'0.22.1'}}
const items=[{src:'/a.glb',clip:'Jog'},{src:'/a.glb',clip:'Turn'},{src:'/b.glb',clip:'Rope'}]

test('Ink routing uses the component contract, explicit requirements and real vetoes',()=>{
  assert.equal(rootSelector,selectInkRenderer)
  for(const ink of [inkModelMinimum,'0.22.0','0.22.1','0.23.0']){
    const host={versions:{ink},get gpu(){assert.fail()},get userAgent(){assert.fail()}}
    assert.equal(inkHost({},host).renderer,'native')
    assert.equal(inkHost({scene:'geometry'},host).component,'geometry')
  }
  for(const ink of [null,'0.21.1','0.22.0-rc.20261226144219','0.22beta','bogus'])
    assert.equal(inkHost({},{versions:{ink},gpu:{},userAgent:'Ink 0.22'}).renderer,'wasm')
  assert.equal(inkHost({},new Proxy({},{get(){throw RangeError('disabled')}})).reason,'unverified-host')
  assert.equal(inkHost({available:false},nav).reason,'component-unavailable')
  assert.equal(inkHost({renderer:'wasm'},nav).reason,'forced-wasm')
  assert.equal(inkHost({renderer:'native',assetReady:false},nav).renderer,'unavailable')
  assert.equal(inkHost({},{...nav,renderingEnabled:false}).renderer,'unavailable')
  for(const key of ['seek','startMs','courseClock','exactYaw','headTracking','picking','exactLighting','crossFade']){
    const requirements={[key]:true}
    assert.equal(inkHost({requirements},nav).renderer,'wasm')
    assert.equal(inkHost({requirements},nav).reason,key)
  }
  assert.equal(inkHost({requirements:{orbit:true}},nav).renderer,'native')
  assert.throws(()=>inkHost({renderer:'unknown'},nav))
})

test('only one player owns the surface and no frame or restart is inferred from a binding',()=>{
  const writes=[],events=[]
  const {player,decision}=openInkPlayback({items,write:p=>writes.push(p),wasm:assert.fail,
    onEvent:(s,reason)=>events.push(reason)},nav)
  assert.equal(decision.renderer,'native')
  assert.equal(writes.length,0)
  player.show();player.show()
  assert.equal(writes.length,1)
  assert.equal(writes[0].clip,'Jog')
  player.pause();player.pause()
  player.hide();player.show()
  assert.equal(player.status().playing,false)
  player.pause(false);player.hide();player.show()
  assert.equal(player.status().playing,true)
  for(const p of writes.slice(1))assert.deepEqual(Object.keys(p),['playing'])
  const first=player.status().generation
  player.step();player.step();player.step(-1)
  assert.equal(writes.at(-1).clip,'Turn')
  assert.equal(player.reject(first),false)
  assert.throws(()=>player.select(3),RangeError)
  assert.equal(player.status().clip,'Turn')
  player.hide()
  const before=writes.length
  player.select(2)
  assert.equal(writes.length,before)
  player.show()
  assert.equal(writes.at(-1).src,'/b.glb')
  assert.equal(player.reject(player.status().generation),true)
  assert.equal(writes.at(-1).playing,false)
  assert.equal(writes.at(-1).failed,true)
  player.step()
  assert.equal(writes.at(-1).failed,false)
  player.dispose();player.dispose()
  assert.equal(writes.at(-1).mounted,false)
  const end=writes.length
  player.show();player.select(0);player.pause();player.hide()
  assert.equal(writes.length,end)
  assert.deepEqual(events.slice(0,7),['mount','pause','hide','show','resume','hide','show'])
})

test('compatibility adapter is lazy and cannot run alongside the model',()=>{
  let called=0
  const wasm=decision=>{called++;return {engine:decision.renderer}}
  const session=openInkPlayback({wasm,requirements:{seek:true},write:assert.fail},nav)
  assert.equal(session.player.engine,'wasm')
  assert.equal(called,1)
  assert.equal(openInkPlayback({items,write:assert.fail,available:false},nav).player,null)
  assert.equal(openInkPlayback({items,write:assert.fail,wasm},{...nav,renderingEnabled:false}).player,null)
  assert.equal(called,1)
})

test('reentrant input cancels stale notifications, and binding failures stay failures',()=>{
  const events=[]
  const player=createInkPlayback({items,onEvent:(s,r)=>events.push([s.index,r]),write:p=>{
    if(p.index===0)player.step()
    if(p.index===2)throw Error('binding')
  }})
  player.show()
  assert.deepEqual(events,[[1,'select']])
  assert.throws(()=>player.select(2),/binding/)
  assert.deepEqual(events.at(-1),[2,'write-failed'])
  assert.equal(player.status().playing,false)
  player.dispose()
})
