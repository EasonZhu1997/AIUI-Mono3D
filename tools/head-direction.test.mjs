import test from 'node:test'
import {readFileSync} from 'node:fs'
import {stagePage} from './quality-input.mjs'
import {bundleModules} from './bundle.mjs'
import {replayHead} from './rg-trace/head-replay.mjs'
import assert from 'node:assert/strict'
import {SceneCamera,rotationView} from '../lib/camera.js'
import {Headset} from '../lib/orientation.js'
import {GazeController} from '../lib/input.js'
import {bindHostEvents} from '../lib/host-capabilities.js'

const identity=[0,0,0,1]
const hotspots=[{id:'center',x:200,y:140,width:80,height:72,dwellMs:200}]
function rig(){
  let time=0
  const sessions=[],events=[]
  const camera=new SceneCamera({clock:()=>time,sensor(){
    const s={listeners:{},stops:0,start(){},stop(){this.stops++},
      addEventListener(name,f){this.listeners[name]=f},
      removeEventListener(name){delete this.listeners[name]}}
    sessions.push(s)
    return s
  }})
  camera.setMode('head')
  camera.show()
  const gaze=new GazeController({camera,hotspots,onConfirm:(id,via)=>events.push([time,id,via])})
  function read(at,q=identity){
    time=at
    sessions.at(-1).listeners.reading({quaternion:q,timestamp:time})
    return camera.view()
  }
  function calibrate(at){
    for(let i=0;i<=4;i++)read(at+64*i)
    assert.equal(camera.state,'tracking')
  }
  return {camera,gaze,events,sessions,read,calibrate,set(v){time=v}}
}

test('the same stale submitted direction cannot acquire a target from newer sensor readings',()=>{
  const {camera,gaze:g,events,read,calibrate}=rig()
  calibrate(0)
  const stale=read(270)
  g.update(270,stale)
  g.update(390,read(390))
  read(535,[0,.25,0,.96])
  assert.equal(g.update(535,stale),null)
  assert.equal(g.focus,null)
  assert.deepEqual(events,[])
  camera.dispose()
})

test('a short invalid sample after confirmation cannot rearm the same target before a real exit',()=>{
  const {camera,gaze:g,read,calibrate,events}=rig()
  calibrate(0)
  g.update(270,read(270))
  g.update(470,read(470))
  const view=read(480)
  view.matrix=[...view.matrix]
  view.matrix[3]=100
  assert(!rotationView(camera,view))
  g.update(480,view)
  assert.equal(g.focus,null)
  for(const time of [500,700,900])g.update(time,read(time))
  assert.deepEqual(events,[[470,'center','dwell']])
  g.update(950,read(950,[0,.2,0,.98]))
  g.update(1000,read(1000))
  g.update(1200,read(1200))
  assert.deepEqual(events,[[470,'center','dwell'],[1200,'center','dwell']])
  camera.dispose()
})

test('blur releases the sensor and blocks implicit and explicit input until a fresh calibration',()=>{
  const {camera,gaze:g,events,sessions,read,calibrate}=rig()
  const listener={},target={addEventListener(k,f){listener[k]=f},removeEventListener(k){delete listener[k]}}
  const release=bindHostEvents({document:{defaultView:target}},{onFocusChange:value=>camera.setFocused(value)})
  calibrate(0)
  const stale=sessions[0].listeners.reading
  g.update(270,read(270))
  listener.blur();listener.blur()
  assert(!g.dispatch('voice','center'))
  assert(!g.dispatch('confirm'))
  assert.equal(sessions[0].stops,1)
  assert.deepEqual(sessions[0].listeners,{})
  listener.focus();listener.focus()
  stale({quaternion:identity,timestamp:345})
  assert.equal(camera.head.seq,0)
  assert(!g.dispatch('confirm'))
  calibrate(500)
  g.update(770,read(770))
  assert.deepEqual(events,[])
  assert.equal(g.update(970,read(970)),'center')
  camera.pause()
  listener.blur();listener.focus()
  assert.equal(sessions.length,2)
  camera.hide()
  camera.pause(false)
  assert.equal(sessions.length,2)
  camera.show()
  const late=listener.focus
  release();release();camera.dispose();late()
  assert.deepEqual(listener,{})
  assert.equal(sessions.length,3)
  assert(sessions.every(s=>s.stops===1&&!Object.keys(s.listeners).length))
})

test('camera releases a sensor returned by a factory that synchronously hid the page',()=>{
  let stopped=0
  const camera=new SceneCamera({sensor(){camera.hide();return {stop(){stopped++}}}})
  camera.setMode('head')
  camera.show()
  assert.equal(stopped,1)
  assert.equal(camera.visible,false)
  assert.equal(camera.session,null)
})

test('legacy orientation listeners cannot start a detached session or seed the replacement',t=>{
  const head=new Headset(),sensors=[]
  class Sensor {
    constructor(){this.started=0;this.stopped=0;this.listeners={};sensors.push(this)}
    addEventListener(k,fn){
      this.listeners[k]=fn
      if(sensors.length===1&&k==='reading')head.stop()
    }
    removeEventListener(k){delete this.listeners[k]}
    start(){this.started++}
    stop(){this.stopped++}
  }
  const old=globalThis.AbsoluteOrientationSensor
  t.after(()=>{if(old)globalThis.AbsoluteOrientationSensor=old;else delete globalThis.AbsoluteOrientationSensor})
  globalThis.AbsoluteOrientationSensor=Sensor
  head.start()
  assert.equal(sensors[0].started,0)
  assert.deepEqual(sensors[0].listeners,{})
  head.start()
  const stale=sensors[1].listeners.reading
  head.start()
  stale({quaternion:identity,timestamp:5})
  assert.equal(head.seq,0)
  head.stop()
  assert(sensors.every(s=>s.stopped===1&&!Object.keys(s.listeners).length))
})

test('direction replay rejects translations, drops late samples and records synthetic confirmations only',()=>{
  const stable=t=>Array.from({length:16},(_,i)=>[t+i*64,...identity])
  const rows=[[0,'show'],...stable(0),[980,'blur'],[990,...identity],[1010,'focus'],
    [1020,'deny'],[1030,'center'],...stable(1040),[2010,'pause'],[2050,'hide']]
  const report=replayHead(rows)
  assert.deepEqual(report,{synthetic:true,wearTested:false,starts:3,stops:3,
    readings:32,denials:1,confirmedAtMs:[960,2000]})
  assert.throws(()=>replayHead([[0,'show'],[1,...identity,1,0,0]]),RangeError)
  assert.throws(()=>replayHead([[5,'hide'],[1,'show']]),RangeError)
})

test('Ink releases on sensor label failure or synchronous blur before first show',async()=>{
  const src=readFileSync(new URL('../examples/dynamic/index.ink.in',import.meta.url),'utf8')
  const body=stagePage(src,'dynamic',true).split('<script setup>')[1].split('</script>')[0]
    .replace('// ENGINE',()=>bundleModules(['lib/ink-gate.js']))
    .replace(/^import .*$/gm,'').replace('export default {','return {')
    .replace('/* TRACKING */null','tracker').replaceAll("'LANGUAGE'","'en'")
  const create=Function('wx','tracker','livePlayer','kernel','model','labels','scene','bindHostEvents','console',body)
  for(const fails of [true,false]){
    let app,focus,starts=0,stops=0,shows=0,disposed=0,active=false
    const sensor={start(){
      active=true;starts++
      if(fails)throw Error('tracking label')
      if(starts===1)focus(false)
    },stop(){if(active)stops++;active=false}}
    const wx={createCanvasContext(){},onFocusChange(fn){focus=fn;return ()=>{focus=null}}}
    const player={show(){shows++},hide(){},dispose(){disposed++}}
    const bytes={arrayBuffer(){}}
    app=create(wx,sensor,async()=>player,bytes,bytes,{en:{}},{name:'live',clips:[]},bindHostEvents,{error(){}})
    app.setData=()=>{}
    app.onShow()
    await app.onReady()
    assert.equal(starts,1)
    assert.equal(stops,1)
    assert.equal(shows,0)
    if(!fails){
      assert(!app.dispatch('confirm'))
      assert(!app.dispatch('gesture','nod'))
      focus(true);focus(true)
      assert.deepEqual([starts,shows],[2,1])
      focus(false);app.onHide()
      focus(true)
      assert.deepEqual([starts,stops,shows],[2,2,1])
    }
    app.onUnload()
    assert(!active&&focus===null)
    assert.equal(disposed,1)
  }
})
