import test from 'node:test'
import assert from 'node:assert/strict'
import {SceneCamera} from '../lib/camera.js'
import {GazeController} from '../lib/input.js'
import {createDynamicPlayer} from '../lib/dynamic.js'
import {Clock} from './playback-fixtures.mjs'

const hotspots=[
  {id:0,x:220,y:156,width:40,height:40},
  {id:1,x:135,y:150,width:50,height:52,dwellMs:150},
  {id:2,x:210,y:70,width:60,height:50}
]
const yaw=a=>[0,Math.sin(a/2),0,Math.cos(a/2)]
function fixture(){
  const camera=new SceneCamera({simulation:true}),events=[]
  camera.show()
  camera.setMode('simulate')
  const controls=new GazeController({camera,hotspots,focal:400,dwellMs:300,
    onConfirm:(id,src)=>events.push([id,src]),onBack:()=>events.push('back')})
  return {camera,controls,events}
}

test('inverse head ray hits reference pixels after yaw and pitch, once per dwell',()=>{
  const {camera,controls:g,events}=fixture()
  assert.equal(g.update(0),null)
  assert.equal(g.focus,0)
  g.update(200)
  assert.equal(g.update(300),0)
  assert.equal(g.update(470),null)
  camera.simulate(yaw(Math.atan(.2)))
  const view=camera.view()
  g.update(500,view)
  assert(Math.abs(g.x-160)<1e-9&&Math.abs(g.y-176)<1e-9)
  assert(Math.abs(Math.hypot(...g.ray)-1)<1e-9&&g.ray[0]<0)
  assert.equal(g.update(649),null)
  assert.equal(g.update(650),1)
  const a=Math.atan(.2)/2
  camera.simulate([Math.sin(a),0,0,Math.cos(a)])
  g.update(700)
  assert(Math.abs(g.y-96)<1e-9)
  g.update(900)
  assert.equal(g.update(1000),2)
  assert.deepEqual(events,[[0,'dwell'],[1,'dwell'],[2,'dwell']])
  camera.simulate(yaw(Math.PI))
  assert.equal(g.update(1050),null)
  assert.equal(g.focus,null)
  camera.dispose()
  g.dispose()
})

test('calibration, suspension, rollback, invalid or translated views and hidden intervals break dwell',()=>{
  const {camera,controls:g,events}=fixture()
  for(const reset of [()=>camera.recenter(),()=>{camera.hide();camera.show()},
    ()=>{camera.pause();camera.pause(false)}]){
    const stale=camera.view()
    g.update(100)
    g.update(300)
    reset()
    assert.equal(g.update(400,stale),null)
    assert.equal(g.update(420),null)
    g.reset()
  }
  for(const times of [[50,100,400],[100,325,200,400]]){g.reset();for(const t of times)g.update(t)}
  for(const [i,x] of [[8,NaN],[3,1],[7,-.2],[11,2]]){
    g.reset()
    g.update(0);g.update(200)
    const view=camera.view()
    view.matrix=[...view.matrix]
    view.matrix[i]=x
    g.update(250,view)
    assert.equal(g.update(350),null)
  }
  assert.deepEqual(events,[])
  camera.hide()
  assert(!g.dispatch('voice',1))
  camera.show()
  assert(!g.dispatch('confirm'))
  g.dispose()
  assert(!g.dispatch('back'))
  assert.equal(g.update(800),null)
})

test('an unavailable sensor has no implicit focus, while discrete controls remain usable',()=>{
  const {camera,controls:g,events}=fixture()
  camera.make=()=>null
  camera.setMode('head')
  assert.equal(camera.state,'unavailable')
  for(let i=0;i<100;i++)g.update(100*i)
  assert.equal(g.focus,null)
  assert(!g.dispatch('voice','unknown'))
  assert(g.dispatch('swipe',1))
  assert(g.dispatch('confirm'))
  assert(g.dispatch('focus',1))
  assert(g.dispatch('confirm'))
  assert(g.dispatch('tap',{x:240,y:90}))
  assert(!g.dispatch('tap',{x:260,y:190}))
  assert(g.dispatch('voice',0))
  assert(g.dispatch('back'))
  assert.deepEqual(events,[[0,'confirm'],[1,'confirm'],[2,'tap'],[0,'voice'],'back'])
  assert.equal(g.focus,null)
})

test('the 720ms sensor timeout invalidates a previously acquired target',()=>{
  const listeners=new Map()
  let now=0
  const sensor={addEventListener:(k,f)=>listeners.set(k,f),removeEventListener:k=>listeners.delete(k),start(){},stop(){}}
  const camera=new SceneCamera({sensor:()=>sensor,clock:()=>now})
  camera.show();camera.setMode('head')
  const g=new GazeController({camera,hotspots})
  for(let i=0;i<12;i++){
    now+=32
    listeners.get('reading')({quaternion:yaw(0),timestamp:now})
    g.update(now)
  }
  assert.equal(camera.state,'tracking')
  assert.equal(g.focus,0)
  now+=720
  assert.equal(g.update(now),null)
  assert.equal(g.focus,null)
  assert.equal(camera.state,'unavailable')
  assert.equal(listeners.size,0)
})

test('data-only hotspots switch an existing dynamic scene with one display callback',()=>{
  const {camera}=fixture(),host=new Clock(),seen=[]
  const player=createDynamicPlayer({clips:hotspots.map(()=>({count:4,maxBytes:1})),
    request:f=>host.requestAnimationFrame(f),cancel:id=>host.cancelAnimationFrame(id),
    clock:()=>host.now(),open:(_,id)=>({render:i=>Uint8Array.of(i),present(){seen.push(id)},compose(){}})})
  player.show()
  const g=new GazeController({camera,hotspots:JSON.parse(JSON.stringify(hotspots)),focal:400,
    onConfirm:id=>player.select(id)})
  camera.simulate(yaw(Math.atan(.2)))
  const late=host.raf
  g.update(0);g.update(150);late()
  assert.deepEqual(seen,[0,1])
  assert.equal(player.stats().current,1)
  host.pulse(175)
  assert.equal(seen.at(-1),1)
  assert(g.dispatch('voice',2))
  assert.equal(player.stats().current,2)
  g.dispose();player.dispose();camera.dispose()
  assert(!host.timer&&!host.raf)
})

test('invalid dwell and ambiguous identifiers fail before starting a scene',()=>{
  const {camera}=fixture()
  for(const options of [{dwellMs:-1},{maxGapMs:800},{focal:0},
    {hotspots:[hotspots[0],hotspots[0]]},{hotspots:[{...hotspots[0],width:999}]}])
    assert.throws(()=>new GazeController({camera,hotspots,...options}),RangeError)
})
