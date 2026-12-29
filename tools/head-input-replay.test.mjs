// Synthetic rotations only. The host clock, sensor stamp and display callbacks
// are independent. No timer, real sensor, device trace or wall-clock origin.
import test from 'node:test'
import assert from 'node:assert/strict'
import {GazeController,SceneCamera,rotationView} from 'aiui-mono3d'
import {Headset} from 'aiui-mono3d/orientation'
import {createStageInput} from 'aiui-mono3d/stage'

const axes=['pitch','yaw','roll']
function rotation(axis,degrees,sign=1){
  const a=degrees*Math.PI/360,q=[0,0,0,sign*Math.cos(a)]
  q[axes.indexOf(axis)]=sign*Math.sin(a)
  return q
}
const center=rotation('yaw',0)
const hotspots=[{id:0,x:200,y:136,width:80,height:80,dwellMs:100},
  {id:1,x:100,y:136,width:60,height:80,dwellMs:100}]
function rig(t){
  let now=0
  const sessions=[]
  const camera=new SceneCamera({clock:()=>now,sensor(){
    const handlers=new Map()
    const sensor={handlers,starts:0,stops:0,
      addEventListener(k,f){handlers.set(k,f)},
      removeEventListener(k,f){if(handlers.get(k)===f)handlers.delete(k)},
      start(){this.starts++},stop(){this.stops++}}
    sessions.push(sensor)
    return sensor
  }})
  const handler=key=>sessions.at(-1).handlers.get(key)
  function read(at,q=center,stamp=at){
    now=at
    handler('reading')({quaternion:q,timestamp:stamp})
    return camera.view()
  }
  function anchor(at=0,degrees=0){
    for(let i=0;i<=4;i++)read(at+64*i,rotation('yaw',degrees,i%2?-1:1))
    assert.equal(camera.state,'tracking')
  }
  camera.setMode('head')
  camera.show()
  t.after(()=>{
    camera.dispose()
    for(const s of sessions)assert.deepEqual([s.starts,s.stops,s.handlers.size],[1,1,0])
  })
  return {camera,read,anchor,handler,sessions,set(at){now=at}}
}

test('only accepted sensor samples contribute to the stable calibration window',()=>{
  const h=new Headset({responsive:true})
  for(const ms of [0,32,64,96])h.read(center,ms,ms)
  assert.equal(h.lock(256),false,'a 160 ms wait cannot complete a 96 ms sample window')
  h.read(center,256,256)
  assert(h.lock(256))
  h.read(rotation('yaw',12),300,300)
  const pose=h.view(300)
  assert(h.lock(300))
  assert.deepEqual(h.view(300),pose,'polling lock must not snap a moving head back to zero')
})

test('a slow settling drift cannot drag the calibration origin along with it',()=>{
  const h=new Headset({responsive:true})
  for(let i=0;i<=16;i++)h.read(rotation('yaw',i*.03),i,i*16)
  assert(!h.lock(256))
  for(let i=17;i<=34;i++)h.read(rotation('yaw',.48),i,i*16)
  assert(h.lock(544))
})

test('missing, reversed or repeated sensor stamps never erase the high-water mark',()=>{
  const h=new Headset()
  h.read(center,10,50)
  for(const [stamp,now] of [[11,49],[10,60],[undefined,70],[null,80],[NaN,90],[9,100],[8,1000]])
    h.read(rotation('pitch',12),stamp,now)
  assert.deepEqual([h.seq,h.stamp,h.last],[1,10,50])
  h.read([...center,5,3,1],11,1010)
  assert.equal(h.seq,1)
  h.stop()
  // A new legacy session with no timestamps still works with host time.
  for(const at of [0,64,128,192,256])h.read(center,undefined,at)
  assert(h.lock(256))
})

test('a late calibration, stale callbacks and stale Enter cannot revive an expired session',t=>{
  const {camera,anchor,handler,read,set}=rig(t)
  const g=new GazeController({camera,hotspots})
  const stale=handler('reading')
  for(const ms of [2900,3000,3100,3200]){
    set(ms)
    stale({quaternion:center,timestamp:ms})
  }
  set(3201)
  assert.equal(camera.view().state,'unavailable')
  camera.recenter()
  stale({quaternion:center,timestamp:9000})
  anchor(3210)
  g.update(3500,read(3500))
  set(3751)
  assert(!g.dispatch('confirm'))
  assert.equal(camera.state,'tracking')
  const old=handler('reading')
  set(4220)
  old({quaternion:center,timestamp:4220})
  assert.equal(camera.state,'unavailable')
  assert.equal(g.focus,null)
  camera.recenter()
  set(7421)
  assert(g.dispatch('focus',1))
  assert.equal(camera.state,'unavailable')
  assert(g.dispatch('confirm'))
  g.dispose()
})

test('calibration across the absolute yaw seam, static noise and fast three-axis turns retain one eye',t=>{
  const {camera,read,anchor}=rig(t)
  anchor(0,179)
  const base=camera.head.origin.slice()
  const v=read(272,rotation('yaw',-179,-1))
  assert(Math.abs(v.matrix[8]-Math.sin(2*Math.PI/180))<1e-10)
  let at=272
  for(let i=0;i<600;i++){
    const d=179+(i%2?.01:-.01)
    const view=read(at+=16,rotation('yaw',d,i%3?1:-1))
    assert(rotationView(camera,view))
    assert(Math.abs(view.matrix[8])<.0002)
  }
  assert.deepEqual(camera.head.origin,base)
  camera.recenter()
  anchor(at+1)
  at+=257
  for(const [i,axis] of axes.entries())for(const d of [20,-26,0]){
    const {matrix:m}=read(at+=16,rotation(axis,d,-1))
    assert(Math.abs([-m[9],m[8],m[1]][i]-Math.sin(d*Math.PI/180))<1e-10)
    assert.deepEqual([m[3],m[7],m[11]],[0,0,0])
  }
})

test('the yaw and roll seam cannot produce alternating opposite confirmations',t=>{
  const {camera,anchor,read}=rig(t)
  anchor()
  let ms=256
  for(const axis of ['yaw','roll'])for(const sign of [1,-1]){
    const turns=camera.createTurnTriggers([10,-10].map(degrees=>({axis,degrees:sign*degrees,dwellMs:0})))
    const cuts=[120,179,-179,179,-179,0,-30].map(d=>
      turns.update(ms+=24,read(ms,rotation(axis,sign*d))))
    assert.deepEqual(cuts,[0,-1,-1,-1,-1,-1,1])
  }
})

test('short dwell requires fresh readings for gaze and each signed turn',t=>{
  const {camera,anchor,read,set}=rig(t)
  anchor()
  let at=256
  for(const axis of axes)for(const sign of [1,-1]){
    const g=new GazeController({camera,hotspots,focal:200})
    const turns=camera.createTurnTriggers([{axis,degrees:3*sign,dwellMs:100}])
    const start=at+=100,q=rotation(axis,5*sign)
    const v=read(at,q)
    for(const dt of [0,50,100,200]){
      set(start+dt)
      assert.equal(g.update(start+dt,v),null)
      assert.equal(g.dwellProgress,0)
      assert.equal(turns.update(start+dt,v),-1)
    }
    const next=read(at+=210,q)
    assert.equal(g.update(at,next),0)
    assert.equal(turns.update(at,next),0)
    g.dispose()
  }
})

test('zero delay still needs a second reading in head mode, while simulate stays immediate',t=>{
  const {camera,read,anchor,set}=rig(t)
  const targets=[{...hotspots[0],dwellMs:0}]
  const g=new GazeController({camera,hotspots:targets})
  anchor()
  const view=read(300)
  assert.equal(g.update(300,view),null)
  assert.equal(g.focus,0)
  assert.equal(g.dwellProgress,0)
  set(400)
  assert.equal(g.update(400,view),null)
  assert.equal(g.update(410,read(410,center,300)),null)
  assert.equal(g.update(420,read(420)),0)
  assert.equal(g.dwellProgress,1)
  assert.equal(g.update(430,read(430)),null)
  g.dispose()
  const sim=new SceneCamera({simulation:true})
  sim.setMode('simulate')
  sim.show()
  const preview=new GazeController({camera:sim,hotspots:targets})
  assert.equal(preview.update(0),0)
  preview.dispose()
  sim.dispose()
})

test('a stale pose, missing read time or concealed reading gap breaks unfinished dwell',t=>{
  const {camera,anchor,read,set}=rig(t)
  anchor()
  const g=new GazeController({camera,hotspots,focal:200})
  const turns=camera.createTurnTriggers([{axis:'yaw',degrees:2,dwellMs:100}])
  const q=rotation('yaw',3),v=read(300,q)
  const sample=(ms,view)=>[g.update(ms,view),turns.update(ms,view)]
  assert.deepEqual(sample(300,v),[null,-1])
  set(450)
  assert.deepEqual(sample(450,v),[null,-1])
  // Consecutive display frames are close together, consecutive reads are not.
  const fresh=read(560,q)
  assert.deepEqual(sample(560,fresh),[null,-1])
  assert(!rotationView(camera,{...fresh,readAt:undefined}))
  assert(!rotationView(camera,v))
  assert.deepEqual(sample(660,read(660,q)),[0,0])
  assert.deepEqual(sample(940,read(940,q)),[null,-1])
  assert.deepEqual(sample(1040,read(1040,q)),[null,-1],'a gap is not evidence of exit')
  g.dispose()
})

test('a 300 ms gap in the display cannot rearm a held target or complete a pending dwell',t=>{
  const {camera,anchor,read}=rig(t)
  const hits=[[],[],[]]
  let ms
  const controls=hits.map(log=>new GazeController({camera,
    hotspots:[{...hotspots[0],dwellMs:650}],onConfirm:id=>log.push([id,ms])}))
  anchor()
  for(ms=300;ms<=2200;ms+=50){
    const view=read(ms)
    if(ms<1050||ms>=1300)controls[0].update(ms,view)
    if(ms<600||ms>=850)controls[1].update(ms,view)
    controls[2].update(ms,view)
  }
  assert.deepEqual(hits,[[[0,950]],[[0,1500]],[[0,950]]])
  controls[0].update(2250,read(2250,rotation('yaw',15)))
  for(ms=2300;ms<=2950;ms+=50)controls[0].update(ms,read(ms))
  assert.deepEqual(hits[0],[[0,950],[0,2950]])
  for(const g of controls)g.dispose()
})

for(const refocus of ['ordinary','reading','error'])test('singleton sensor refocus during '+refocus+' teardown',()=>{
  const live={reading:new Set(),error:new Set()}
  let now=0,active=false,starts=0,stops=0,reentered=false
  const sensor={
    start(){starts++;active=true},
    stop(){stops++;active=false},
    addEventListener(k,f){live[k].add(f)},
    removeEventListener(k,f){
      live[k].delete(f)
      if(!reentered&&refocus===k){reentered=true;camera.setFocused(true)}
    }
  }
  const camera=new SceneCamera({sensor:()=>sensor,clock:()=>now})
  function calibrate(){
    for(let i=0;i<=4;i++){
      now+=64
      if(active)for(const f of live.reading)f({quaternion:center,timestamp:now})
    }
    assert.equal(camera.view().state,'tracking')
  }
  camera.setMode('head')
  camera.show()
  try{
    calibrate()
    const [late]=live.reading,[fail]=live.error
    camera.setFocused(false)
    if(refocus==='ordinary'){
      assert.deepEqual([active,live.reading.size,live.error.size],[false,0,0])
      camera.setFocused(true)
    }
    assert.deepEqual([active,starts,stops,live.reading.size,live.error.size],
      [true,2,refocus==='ordinary'?1:0,1,1])
    late({quaternion:center,timestamp:9000})
    fail()
    assert.equal(camera.head.seq,0)
    calibrate()
  }finally{camera.dispose();camera.dispose()}
  assert.deepEqual([active,stops,live.reading.size,live.error.size],[false,refocus==='ordinary'?2:1,0,0])
})

const layer={id:'menu',asset:'local',clip:'first'}
const scene={layers:[layer],hotspots,triggers:hotspots.map(({id})=>({
  layer:layer.id,hotspot:id,clip:id?'second':'first'}))}
for(const loss of ['error','timeout'])test('only explicit focus survives '+loss+' before Enter',t=>{
  const {camera,anchor,read,set,handler}=rig(t)
  const log=[],input=createStageInput(scene,camera,{select:(_,id,via)=>log.push([id,via])})
  const fail=at=>{if(loss==='error')handler('error')();else set(at+720)}
  anchor()
  input.update(280,read(280))
  assert.equal(input.focus,0)
  fail(280)
  assert(!input.onKeyUp({code:'Enter'}))
  assert.equal(input.focus,null)
  camera.recenter()
  anchor(1050)
  input.update(1340,read(1340))
  assert(input.dispatch('swipe',1))
  assert.equal(input.focus,1)
  fail(1340)
  assert(input.onKeyUp({code:'Enter'}))
  assert(!input.onKeyUp({code:'Enter',repeat:true}))
  assert.equal(input.focus,1)
  assert.equal(camera.state,'unavailable')
  assert(input.dispatch('voice',0))
  assert(input.dispatch('tap',{x:120,y:140}))
  assert.deepEqual(log,[['second','confirm'],['first','voice'],['second','tap']])
  camera.hide();camera.show()
  assert(!input.dispatch('confirm'))
  input.dispose()
})

test('optional explicit confirmation lets the wearer aim without automatic selection',t=>{
  const {camera,anchor,read,handler,sessions}=rig(t)
  const cuts=[],input=createStageInput(scene,camera,{dwellConfirm:false,
    select:(_,clip,source)=>cuts.push([clip,source])})
  anchor()
  for(const ms of [300,400,550,700])input.update(ms,read(ms))
  assert.equal(input.focus,0)
  assert.equal(input.dwellProgress,0)
  assert.deepEqual(cuts,[])
  assert(input.dispatch('gesture','nod'))
  const stale=handler('reading')
  camera.setFocused(false)
  assert(!input.dispatch('voice',0))
  camera.hide();camera.setFocused(true)
  assert.equal(sessions.length,1)
  camera.show()
  stale({timestamp:810,quaternion:center})
  assert.equal(camera.head.seq,0)
  assert(!input.dispatch('confirm'))
  anchor(900)
  input.update(1200,read(1200))
  assert(input.dispatch('voice',{type:'confirm'}))
  assert.deepEqual(cuts,[['first','confirm'],['first','confirm']])
  input.dispose()
})
