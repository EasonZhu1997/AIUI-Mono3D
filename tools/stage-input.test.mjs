import test from 'node:test'
import assert from 'node:assert/strict'
import {createStage,defineStage,stageKeyUp,createStageInput} from '../lib/stage.js'
import {SceneCamera} from '../lib/camera.js'
import {createDynamicPlayer} from '../lib/dynamic.js'
import {SequencePlayer,bakeSequence} from '../lib/sequence.js'
import {createGym} from '../examples/characters/misa-gym/gym.js'
import {trainingMenu} from '../examples/stage-lab/menu.js'
import {Clock,plane} from './playback-fixtures.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {cameraMatrix} from '../lib/orientation.js'

const {meta,files}=gymAssets(),layers=[{id:'a',asset:'original',clip:'jog'},{id:'b',asset:'boxing',clip:'boxing'}]
const target={layer:'a',clip:'rope'},key={key:'Enter',...target}
const hotspots=[{id:0,x:220,y:150,width:40,height:50,dwellMs:100},{id:1,x:115,y:150,width:40,height:50}]
const camera={mode:'simulate',yaw:45}
function fixture(data,options={}){
  const host=new Clock(),ctx=plane(),events=[],frames=[]
  const stage=createStage(ctx,{host,scene:{camera,layers,...data},meta,read:id=>files[id],
    plugins:[{onEvent:e=>events.push(e),onFrame:f=>frames.push(f)}],...options})
  return {host,ctx,stage,frames,events,cuts:()=>events.filter(e=>e.type==='select')}
}
function quaternion(axis,degrees){
  const angle=degrees*Math.PI/360,q=[0,0,0,Math.cos(angle)]
  q[['pitch','yaw','roll'].indexOf(axis)]=Math.sin(angle)
  return q
}
test('trigger targets must resolve, unsupported, duplicate or ambiguous combinations fail closed',()=>{
  for(const invalid of [{...key,key:'Backspace'},{...key,key:'GlobalHook'},{...key,layer:'x'},
    {...key,axis:'yaw',degrees:1},{...target,hotspot:2},{...target,axis:'x',degrees:4},
    {...target,axis:'pitch',degrees:0},{...target,axis:'roll',degrees:91},{...key,dwellMs:1}]){
    assert.throws(()=>defineStage({layers,hotspots,triggers:[invalid]}),RangeError)
  }
  assert.throws(()=>defineStage({layers,triggers:[key,key]}),/Duplicate/)
  assert.throws(()=>fixture({triggers:[{...key,clip:'unknown'}]}),/catalog/)
})

test('signed yaw, pitch and roll use the submitted pure rotation and fire once until an actual exit',async()=>{
  for(const axis of ['yaw','pitch','roll'])for(const sign of [1,-1]){
    const {stage,host,cuts,frames}=fixture({triggers:[{...target,axis,degrees:8*sign,dwellMs:100}]})
    await stage.show()
    const turn=(ms,degrees=8)=>{
      host.nowMs=ms
      const q=quaternion(axis,sign*degrees)
      assert(stage.simulate(q))
      const n=Math.hypot(...q)
      assert.deepEqual(frames.at(-1).camera.matrix,cameraMatrix([0,0,0,1],q.map(v=>v/n)))
    }
    turn(100,-8)
    turn(200,-8)
    turn(240,7.99)
    turn(250)
    turn(349)
    assert.equal(cuts().length,0)
    turn(350)
    assert.deepEqual(cuts().map(e=>e.source),[axis])
    assert.deepEqual(stage.stats().layers.map(l=>[l.clip,l.row]),[['rope',0],['boxing',16]])
    turn(400,7.9)
    turn(500)
    turn(620)
    assert.equal(cuts().length,1)
    turn(700,6.9)
    turn(760)
    turn(1011) // a gap over 250 ms breaks unfinished dwell
    turn(1100)
    assert.equal(cuts().length,1)
    turn(1111)
    assert.equal(cuts().length,2)
    stage.recenter()
    turn(1200)
    stage.hide()
    host.advance(4000)
    await stage.show()
    turn(4100)
    assert.equal(cuts().length,2)
    turn(4200)
    assert.equal(cuts().length,3)
    await stage.dispose()
  }
})

test('screen dwell, voice, tap, resolved nod, keyboard focus and unhandled Backspace remain distinct',async()=>{
  const {stage,host,cuts,events}=fixture({hotspots,triggers:[{...target,hotspot:0},{...target,hotspot:1,clip:'jog'}]})
  let prevent=0
  const press=(code,repeat=false)=>stage.onKeyUp({code,repeat,preventDefault(){prevent++}})
  assert(!press('Enter'))
  await stage.show()
  host.advance(70)
  assert(stage.dwellProgress>0&&stage.dwellProgress<1)
  stage.setPaused(true)
  host.advance(900)
  assert.equal(cuts().length,0)
  stage.setPaused(false)
  host.advance(1200)
  assert.equal(cuts().length,1)
  assert(press('ArrowDown'))
  host.advance(1500)
  assert.equal(stage.focus,1)
  assert(press('Enter'))
  assert(!press('Enter',true))
  assert(!press('Backspace'))
  assert(!press('GlobalHook'))
  assert.equal(prevent,2)
  assert(stage.dispatch('voice',0))
  assert(stage.dispatch('tap',{x:125,y:158}))
  assert(stage.dispatch('focus',0))
  assert(stage.dispatch('gesture','nod'))
  assert(!stage.dispatch('voice','unresolved'))
  assert(!stage.dispatch('gesture','other'))
  assert.deepEqual(events.filter(e=>e.type==='confirm').map(e=>e.source),['dwell','confirm','voice','tap','confirm'])
  assert.deepEqual(cuts().map(e=>e.clip),['rope','jog','rope','jog','rope'])
  stage.setPointing(true)
  stage.simulate(quaternion('yaw',5.4))
  assert.equal(stage.focus,1)
  stage.hide()
  assert(!press('ArrowDown'))
  await stage.dispose()
  assert(!stage.dispatch('voice',1))
  assert(!stageKeyUp(()=>assert.fail('repeat'),{code:'Enter',repeat:true}))
})

test('simulated sensor denial or 720 ms timeout never switches by orbit alone and discrete controls still work',async()=>{
  for(const denied of [true,false]){
    let stops=0,prevent=0
    const handlers=new Map()
    const sensor=()=>{if(denied)throw Error('denied')
      return {addEventListener:(k,f)=>handlers.set(k,f),removeEventListener:k=>handlers.delete(k),
        start(){},stop(){stops++}}
    }
    const {stage,host,cuts}=fixture({camera:{mode:'head',yaw:70},
      triggers:[key,{...target,axis:'yaw',degrees:5,dwellMs:400}]},{sensor,onBack:()=>true})
    await stage.show()
    if(!denied){
      for(let at=32;at<=384;at+=32){
        host.nowMs=at
        handlers.get('reading')({quaternion:quaternion('yaw',0),timestamp:at})
        host.wake(at)
      }
      assert.equal(stage.stats().view,'tracking')
      host.wake(1104)
      assert.equal(stops,1)
      assert.equal(handlers.size,0)
    }
    assert.equal(stage.stats().view,'unavailable')
    assert.equal(cuts().length,0)
    for(const code of ['Enter','Backspace'])assert(stage.onKeyUp({code,preventDefault(){prevent++}}))
    assert.equal(prevent,2)
    assert.deepEqual(cuts().map(e=>e.source),['Enter'])
    await stage.dispose()
  }
})

test('disposal inside the gaze confirmation cancels its declared action and any stale timer',async()=>{
  const {stage,host,ctx,cuts}=fixture({hotspots,triggers:[{...target,hotspot:0}]},{onConfirm(){stage.dispose()}})
  await stage.show()
  const stale=host.timer.fn
  host.advance(200)
  const n=ctx.flushes
  stale()
  assert.equal(ctx.flushes,n)
  assert(!host.timer&&!host.raf)
  assert.equal(cuts().length,0)
  assert.equal(stage.stats().state,'disposed')
})

test('one menu drives the existing Gym and a Dynamic player of its real sequence thumbnails',async()=>{
  const host=new Clock(),display=new Clock(),ctx=plane(),camera=new SceneCamera({simulation:true})
  camera.setMode('simulate')
  const gym=createGym(ctx,{meta,read:id=>files[id],host,camera,scene:null,blendMs:0,layer:trainingMenu.layers[0]})
  await gym.show()
  const clips=[]
  for(const sport of [2,1]){
    await gym.select(sport,0)
    const seq=new SequencePlayer(bakeSequence({count:1,draw:()=>ctx.bytes}))
    clips.push({count:1,maxBytes:ctx.bytes.length,seq})
  }
  let pixels,job
  const player=createDynamicPlayer({clips,clock:()=>display.now(),
    request:fn=>display.requestAnimationFrame(fn),cancel:id=>display.cancelAnimationFrame(id),
    open:({seq})=>({render:i=>seq.seek(i),present:bytes=>{pixels=Buffer.from(bytes)},compose(){}})})
  player.show()
  const menu=createStageInput(trainingMenu,camera,{select(_,clip){
    const index=clip==='jog'?0:1
    player.select(index)
    job=gym.select(index?1:2,0)
  }})
  assert(menu.onKeyUp({code:'ArrowDown'}))
  await job
  assert.equal(player.stats().current,1)
  assert(pixels.equals(Buffer.from(ctx.bytes)))
  assert(menu.dispatch('voice','run'))
  await job
  assert.equal(player.stats().current,0)
  assert(pixels.equals(Buffer.from(ctx.bytes)))
  const previous=job
  const view=camera.view()
  view.matrix=[...cameraMatrix([0,0,0,1],quaternion('yaw',10))]
  view.matrix[3]=1
  for(let ms=0;ms<=500;ms+=100)menu.update(ms,view)
  assert.equal(job,previous)
  const at=player.stats().draws
  gym.hide()
  assert(!menu.onKeyUp({code:'ArrowDown'}))
  assert.equal(player.stats().draws,at)
  menu.dispose()
  player.dispose()
  await gym.dispose()
  assert(!display.raf&&!host.timer&&!host.raf)
})
