import test from 'node:test'
import assert from 'node:assert/strict'
import {defineScene,createMono3DPlayer,SceneCamera,GazeController,semanticInput} from 'aiui-mono3d'
import {createStage,defineStage} from 'aiui-mono3d/stage'
import {createGym} from '../examples/characters/misa-gym/gym.js'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {Clock,plane} from './playback-fixtures.mjs'

const camera={mode:'simulate',yaw:180},layers=[{asset:'original',clip:'jog'}]
const hotspots=[{id:0,x:0,y:0,width:480,height:352,dwellMs:100}]
const turn=degrees=>[0,Math.sin(degrees*Math.PI/360),0,Math.cos(degrees*Math.PI/360)]
const markers=[{clip:'jog',id:'start',row:0},{clip:'jog',id:'step',row:3},
  {clip:'jog',id:'cue',row:3},{clip:'boxing',id:'start',row:0}]
const automatic={marker:'step',from:'jog',clip:'boxing'}
const copy=data=>JSON.parse(JSON.stringify(data))

test('legacy shape is unchanged, action JSON is detached, immutable and checked before use',()=>{
  assert.deepEqual(defineScene({layers}),{camera:{mode:'fixed',yaw:0},layers,hotspots:[]})
  const original=copy({camera,layers,hotspots,markers,triggers:[automatic]})
  const data=defineScene(original)
  original.markers[0].id='corrupted'
  original.triggers.length=0
  assert.equal(data.markers[0].id,'start')
  assert.equal(data.triggers[0].layer,'0')
  assert.throws(()=>{data.triggers[0].clip='rope'},TypeError)
  assert.deepEqual(defineScene(copy(data)),data)
  assert.deepEqual(defineStage(copy(data)).triggers,data.triggers)
  for(const patch of [
    {markers:[]},{markers:[...markers,markers[0]]},{markers:[...markers,{...markers[1],row:0}]},
    {triggers:[automatic,automatic]},{triggers:[{...automatic,hotspot:0}]},
    {triggers:[{...automatic,layer:'other'}]},{triggers:[{...automatic,marker:'start'}]},
    {triggers:[{...automatic,script:'run()'}]},{triggers:[{axis:'yaw',degrees:0,clip:'rope'}]},
    {triggers:[{key:'GlobalHook',clip:'jog'}]},{triggers:[{key:'Backspace',clip:'jog'}]},
    {hotspots:[{...hotspots[0],onEnter:'script'}]},{camera:{position:[1,2,3]}}
  ])assert.throws(()=>defineScene({...data,...patch}),RangeError)
  assert.equal(semanticInput('gesture','unknown'),null)
  assert.deepEqual(semanticInput('gesture','nod'),{type:'confirm'})
})

test('turn edges, hysteresis, invalid bases and stale sessions cannot promote orbit into a turn',()=>{
  const c=new SceneCamera({simulation:true})
  c.setMode('simulate')
  c.rotate(89)
  c.show()
  const turns=c.createTurnTriggers([{axis:'yaw',degrees:3,dwellMs:250}])
  const point=(ms,d)=>{c.simulate(turn(d));return turns.update(ms,c.view())}
  assert.equal(turns.update(10,c.view()),-1)
  assert.equal(point(20,3),-1)
  assert.equal(point(269.99,3),-1)
  assert.equal(point(270,3),0)
  for(const d of [2.99,3,3.01,4])assert.equal(point(600,d),-1)
  point(700,2.2)
  point(800,3)
  assert.equal(point(1051,3),-1)
  const stale=c.view()
  c.recenter()
  assert.equal(turns.update(1301,stale),-1)
  for(const [i,v] of [[0,-1],[0,2],[4,.1],[6,NaN],[11,5]]){
    point(0,3)
    const view=c.view()
    view.matrix=[...view.matrix];view.matrix[i]=v
    assert.equal(turns.update(100,view),-1)
    assert.equal(point(250,3),-1)
    turns.reset()
  }
  assert.equal(point(500,3),-1)
  assert.equal(point(750,3),0)
  c.dispose()
  assert.equal(turns.update(1000,stale),-1)
})

test('720 ms between reads invalidates stale confirmation even before a display tick',()=>{
  for(const lateRead of [false,true]){
    let now=0
    const handlers=new Map(),sensor={start(){},stop(){},addEventListener(k,f){handlers.set(k,f)},
      removeEventListener(k){handlers.delete(k)}}
    const c=new SceneCamera({sensor:()=>sensor,clock:()=>now})
    c.setMode('head')
    c.show()
    const read=handlers.get('reading')
    const gaze=new GazeController({camera:c,hotspots,onConfirm:()=>assert.fail('stale confirmation')})
    for(now=0;now<=256;now+=64)read({timestamp:now,quaternion:turn(0)})
    now=256
    gaze.update(now)
    assert.equal(gaze.focus,0)
    now+=720
    if(lateRead)read({timestamp:now,quaternion:turn(0)})
    assert.equal(gaze.dispatch('confirm'),false)
    assert.equal(c.state,'unavailable')
    assert.equal(handlers.size,0)
    c.recenter()
    read({timestamp:now+1,quaternion:turn(5)})
    assert.equal(c.head.seq,0)
    c.dispose()
  }
})

// Instrument only the mount boundary. Other suites exercise the same
// descriptors with the real Gym, Stage and Dynamic/Sequence players.
function mountFixture(data,{onConfirm,onEvent,onBack}={}){
  const host=new Clock(),log=[],events=[]
  let sample
  const player=createMono3DPlayer(null,{host,scene:copy({camera,layers,...data}),onConfirm,onBack,
    onEvent(e){events.push(e);onEvent?.(e)},mount(ctx,{camera:c,onView}){
      sample=(ms,d=0,source)=>{
        host.nowMs=ms
        c.simulate(turn(d))
        onView?.(c.view(),{elapsedMs:ms},source)
      }
      return {show:()=>c.show(),hide:()=>c.hide(),pause:v=>c.pause(v),recenter:()=>c.recenter(),
        tracks:[{id:'jog',fps:60,count:150},{id:'boxing',fps:48,count:72}],
        selectClip:(id,source)=>log.push([id,source]),dispose:()=>c.dispose()}
    }})
  player.show()
  return {player,sample,log,events}
}

test('a shared dwell boundary selects once, manual focus survives samples and Back stays with its owner',()=>{
  const {player:p,sample,log}=mountFixture({hotspots,triggers:[
    {hotspot:0,clip:'boxing'},{axis:'yaw',degrees:3,dwellMs:100,clip:'jog'},
    {axis:'yaw',degrees:2,dwellMs:200,clip:'jog'}]})
  sample(0,3);sample(99,3);sample(100,3);sample(220,3)
  assert.deepEqual(log,[['boxing','dwell']])
  assert(p.dispatch('swipe',1))
  sample(500);sample(610)
  assert.equal(p.focus,0)
  assert(p.dispatch('gesture','nod'))
  assert(p.dispatch('voice',0))
  assert(!p.dispatch('voice','0'))
  assert(p.dispatch('tap',{x:0,y:0}))
  assert(!p.dispatch('tap',{x:480,y:0}))
  assert(!p.onKeyUp({code:'Backspace',preventDefault(){assert.fail()}}))
  assert.deepEqual(log.map(x=>x[1]),['dwell','confirm','voice','tap'])
  p.dispose()
})

test('confirmation callbacks may replace visibility, calibration, pointing or lifetime without a late cut',()=>{
  for(const change of [p=>{p.hide();p.show()},p=>p.recenter(),p=>p.setPointing(false),p=>p.dispose()]){
    let calls=0
    const {player:p,sample,log}=mountFixture({hotspots,triggers:[{hotspot:0,clip:'boxing'}]},{
      onConfirm(){calls++;assert(!p.dispatch('confirm'));change(p)}
    })
    sample(0);sample(100)
    assert.deepEqual(log,[])
    assert.equal(calls,1)
    p.dispose()
  }
})

test('skipped rows, tied marks and reentrant pause use one unwrapped cursor per visit',()=>{
  let interrupted=false
  const {player:p,sample,log,events}=mountFixture({markers,triggers:[automatic]},{
    onEvent(e){
      if(e.type==='marker'&&e.id==='step'&&!interrupted){
        interrupted=true
        p.setPaused(true)
      }
    }
  })
  sample(0);sample(100)
  assert.deepEqual(log,[])
  p.setPaused(false)
  sample(100);sample(100)
  assert.deepEqual(events.map(e=>e.id),['start','step','cue'])
  sample(2550)
  assert.deepEqual(log,[['boxing','marker']])
  sample(0,0,{clip:'boxing',visit:1})
  assert.equal(events.at(-1).id,'start')
  const count=events.length
  sample(0,0,{clip:'jog',visit:2,seek:true,offsetMs:2000})
  assert.equal(events.length,count)
  p.dispose()
  assert.throws(()=>mountFixture({markers:[{clip:'jog',id:'bad',row:150}]}),RangeError)
})

test('serialized Stage markers switch real clips even without observer plugins',async t=>{
  const host=new Clock(),{meta,files}=gymAssets()
  const data=defineScene({layers,markers,triggers:[automatic]})
  const stage=createStage(plane(),{scene:copy(data),host,meta,playback:{hz:40},read:id=>files[id]})
  t.after(()=>stage.dispose())
  assert(await stage.show())
  host.wake(25)
  assert.equal(stage.stats().layers[0].clip,'jog')
  host.wake(50)
  assert.equal(stage.stats().layers[0].clip,'boxing')
  assert.equal(stage.stats().layers[0].row,0)
  assert.equal(stage.stats().errors,0)
})

test('an early explicit choice suppresses the first automatic confirmation until exit',()=>{
  const c=new SceneCamera({simulation:true}),log=[]
  c.setMode('simulate')
  c.show()
  const g=new GazeController({camera:c,hotspots:[{...hotspots[0],x:200,width:80}],
    onConfirm:(id,source)=>log.push(source)})
  assert(g.dispatch('voice',0))
  g.update(0);g.update(100)
  assert.deepEqual(log,['voice'])
  c.simulate(turn(5));g.update(150)
  c.simulate(turn(0));g.update(200);g.update(300)
  assert.deepEqual(log,['voice','dwell'])
  c.dispose()
})

test('a frozen sensor cannot accrue 650 ms of dwell through display callbacks',()=>{
  let now=0,read
  const c=new SceneCamera({clock:()=>now,sensor:()=>({
    start(){},stop(){},addEventListener(k,f){if(k==='reading')read=f},removeEventListener(){}
  })})
  c.setMode('head');c.show()
  const gaze=new GazeController({camera:c,hotspots:[{...hotspots[0],dwellMs:650}],
    onConfirm:()=>assert.fail('stale sensor')})
  for(now=0;now<=256;now+=64)read({quaternion:turn(0),timestamp:now})
  for(now=256;now<=956;now+=50)gaze.update(now,c.view())
  assert.equal(gaze.focus,null)
  assert.equal(c.state,'tracking')
  now=976
  assert.equal(c.view().state,'unavailable')
  c.dispose()
})

test('a Gym marker cut preserves the actor, original blend, deadlines, pixels and silent seeks',async t=>{
  const {meta,files}=gymAssets(),read=id=>files[id],host=new Clock(),direct=new Clock()
  const screen=plane(),reference=plane(),events=[],weights=[],expected=[]
  let gym,change
  const scene=copy(defineScene({layers,markers,triggers:[automatic,{key:'Enter',clip:'jog'}]}))
  const p=createMono3DPlayer(screen,{scene,host,onEvent:e=>events.push(e),mount:(ctx,options)=>{
    gym=createGym(ctx,{...options,meta,read,hz:40,onSubmit:f=>weights.push([f.row,f.weight])})
    return {...gym,selectClip:id=>change=gym.selectClip(id)}
  }})
  const original=createGym(reference,{meta,read,hz:40,layer:layers[0],host:direct,
    onSubmit:f=>expected.push([f.row,f.weight])})
  t.after(async()=>{await p.dispose();await original.dispose()})
  const compare=()=>{
    assert.equal(gym.status().model,0)
    assert.equal(gym.status().sport,original.status().sport)
    assert.equal(host.timer.at,direct.timer.at)
    assert.equal(screen.flushes,reference.flushes)
    assert(Buffer.from(screen.bytes.buffer).equals(Buffer.from(reference.bytes.buffer)))
    assert.deepEqual(weights,expected)
  }
  await Promise.all([original.show(),p.show()])
  compare()
  host.wake(25);direct.wake(25);compare()
  host.wake(50);direct.wake(50)
  assert(change)
  assert.deepEqual(await Promise.all([change,original.select(1,0)]),[true,true])
  compare()
  for(let i=0;i<20;i++){
    host.wake();direct.wake();compare()
  }
  assert(weights.some(([,weight])=>weight>0&&weight<1))
  assert.deepEqual(events.filter(e=>e.type==='select').map(e=>e.source),['marker'])
  assert(p.dispatch('key','Enter'))
  await Promise.all([change,original.select(2,0)])
  compare()
  const before=events.length
  gym.seek(.6);original.seek(.6)
  compare()
  assert.equal(events.length,before)
  assert.equal(p.stats().errors,0)
  t.diagnostic('compared '+screen.flushes+' actual Gym canvas submissions with direct select()')
})
