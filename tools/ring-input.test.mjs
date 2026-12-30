import test from 'node:test'
import assert from 'node:assert/strict'
import {SceneCamera} from '../lib/camera.js'
import {GazeController} from '../lib/input.js'
import {ringAction,createRingInput,ringSelectInput,defaultRingMap,checkRingMap,RING_GESTURES} from '../lib/ring-input.js'

const ev=(type,code,parameters,calls)=>({type,code,parameters,preventDefault(){calls?.push('prevent')}})
function fixture(){
  const camera=new SceneCamera()
  camera.show()
  const log=[]
  const gaze=new GazeController({camera,hotspots:[{id:'a',x:0,y:0,width:100,height:100},{id:'b',x:100,y:0,width:100,height:100}],
    onConfirm:(id,src)=>log.push(['confirm',id,src]),onBack:()=>{log.push('back')}})
  return {camera,gaze,log}
}

test('only keyup of a mapped code maps to an action',()=>{
  assert.equal(ringAction(ev('keydown','Tap')),null)
  assert.deepEqual(ringAction(ev('keyup','Tap')),{type:'confirm'})
  assert.deepEqual(ringAction(ev('keyup','Fist')),{type:'back'})
  assert.deepEqual(ringAction(ev('keyup','Swipe',{direction:'left'})),{type:'swipe',value:-1})
  assert.deepEqual(ringAction(ev('keyup','Swipe',{direction:'right'})),{type:'swipe',value:1})
  for(const code of ['DoubleTap','Snap','Pinch','DrawCircle','Nope'])assert.equal(ringAction(ev('keyup',code)),null)
  assert.equal(ringAction(ev('keyup','Swipe',{direction:'up'})),null)
  assert.equal(ringAction(ev('keyup','Swipe')),null)
  assert.equal(ringAction(null),null)
  assert.equal(ringAction({type:'keyup',code:5}),null)
  assert.equal(ringAction(ev('keyup','toString')),null)
  assert.equal(ringAction(ev('keyup','__proto__')),null)
})

test('default map is frozen and covers exactly Swipe, Tap and Fist',()=>{
  assert(Object.isFrozen(defaultRingMap))
  assert.deepEqual(Object.keys(defaultRingMap).sort(),['Fist','Swipe','Tap'])
  assert.equal(RING_GESTURES.length,7)
})

test('custom maps are validated and DrawCircle can be a swipe',()=>{
  assert.throws(()=>checkRingMap({Bogus:'back'}),RangeError)
  assert.throws(()=>checkRingMap({Tap:'swipe'}),RangeError)
  assert.throws(()=>checkRingMap({Tap:'launch'}),RangeError)
  assert.throws(()=>checkRingMap(null),RangeError)
  const map={DrawCircle:'swipe',DoubleTap:'back',Pinch:e=>e.parameters.finger==='index'?{type:'confirm'}:null}
  assert.deepEqual(ringAction(ev('keyup','DrawCircle',{direction:'clockwise'}),map),{type:'swipe',value:1})
  assert.deepEqual(ringAction(ev('keyup','DrawCircle',{direction:'counterclockwise'}),map),{type:'swipe',value:-1})
  assert.deepEqual(ringAction(ev('keyup','DoubleTap'),map),{type:'back'})
  assert.deepEqual(ringAction(ev('keyup','Pinch',{finger:'index'}),map),{type:'confirm'})
  assert.equal(ringAction(ev('keyup','Pinch',{finger:'little'}),map),null)
  // A function rule cannot invent an action outside the shared vocabulary.
  assert.equal(ringAction(ev('keyup','Pinch'),{Pinch:()=>({type:'format-disk'})}),null)
})

test('handler consumes mapped gestures synchronously and only at keyup',()=>{
  const {gaze,log}=fixture()
  const ring=createRingInput(gaze)
  const calls=[]
  assert.equal(ring.handle(ev('keydown','Tap',undefined,calls)),false)
  assert.deepEqual(calls,[])
  // Swipe first sets focus, then Tap confirms it.
  assert.equal(ring.handle(ev('keyup','Swipe',{direction:'right'},calls)),true)
  assert.equal(gaze.index,0)
  assert.equal(ring.handle(ev('keyup','Swipe',{direction:'right'},calls)),true)
  assert.equal(gaze.index,1)
  assert.equal(ring.handle(ev('keyup','Swipe',{direction:'left'},calls)),true)
  assert.equal(gaze.index,0)
  assert.equal(ring.handle(ev('keyup','Tap',undefined,calls)),true)
  assert.deepEqual(log,[['confirm','a','confirm']])
  assert.equal(ring.handle(ev('keyup','Fist',undefined,calls)),true)
  assert.deepEqual(log.at(-1),'back')
  assert.equal(calls.length,5)
})

test('an unavailable or declining target leaves the platform default alone',()=>{
  const {camera,gaze}=fixture()
  const ring=createRingInput(gaze)
  const calls=[]
  camera.hide()
  assert.equal(ring.handle(ev('keyup','Tap',undefined,calls)),false)
  assert.equal(ring.handle(ev('keyup','Swipe',{direction:'left'},calls)),false)
  camera.show()
  const decline=createRingInput({dispatch:()=>false})
  assert.equal(decline.handle(ev('keyup','Fist',undefined,calls)),false)
  const backless=new GazeController({camera,hotspots:[{id:1,x:0,y:0,width:9,height:9}],onBack:()=>false})
  assert.equal(createRingInput(backless).handle(ev('keyup','Fist',undefined,calls)),false)
  assert.deepEqual(calls,[])
})

test('events without preventDefault are tolerated; errors do not call it',()=>{
  const ring=createRingInput({dispatch:()=>true})
  assert.equal(ring.handle({type:'keyup',code:'Tap'}),true)
  const calls=[]
  const bad=createRingInput({dispatch(){throw Error('boom')}})
  assert.throws(()=>bad.handle(ev('keyup','Tap',undefined,calls)),/boom/)
  assert.deepEqual(calls,[])
  // The guard resets after a throw.
  assert.throws(()=>bad.handle(ev('keyup','Tap',undefined,calls)),/boom/)
})

test('re-entrant gestures and disposed handlers are ignored',()=>{
  let ring,inner
  const target={dispatch(){inner=ring.handle(ev('keyup','Tap'));return true}}
  ring=createRingInput(target)
  assert.equal(ring.handle(ev('keyup','Tap')),true)
  assert.equal(inner,false)
  ring.dispose()
  assert.equal(ring.handle(ev('keyup','Tap')),false)
  assert.throws(()=>createRingInput({}),TypeError)
  assert.throws(()=>createRingInput({dispatch(){}},{map:{Tap:'x'}}),RangeError)
})

function session(){
  const listeners=new Map(),s={
    inputSources:[],
    addEventListener(t,f){listeners.set(t,f)},
    removeEventListener(t,f){if(listeners.get(t)===f)listeners.delete(t)},
    fire(t,e){listeners.get(t)?.(e)},listeners
  }
  return s
}

test('XR select confirms for a current input source only, once per select',()=>{
  const s=session(),a={handedness:'right'},b={handedness:'left'},seen=[]
  const target={dispatch:(t,v)=>{seen.push([t,v]);return true}}
  const input=ringSelectInput(s,target,{onSource:x=>seen.push(x)})
  s.inputSources=[a]
  s.fire('select',{inputSource:a})
  s.fire('select',{inputSource:b})
  s.fire('select',{})
  s.fire('select',null)
  assert.deepEqual(seen,[['confirm',undefined],a])
  assert.deepEqual(input.sources,[a])
  s.inputSources=[]
  s.fire('select',{inputSource:a})
  assert.equal(seen.length,2)
  input.dispose()
  input.dispose()
  assert(!s.listeners.has('select'))
})

test('XR select without an event interface, and with a throwing inputSources',()=>{
  assert.equal(ringSelectInput({},{dispatch(){}}),null)
  assert.equal(ringSelectInput(null,{dispatch(){}}),null)
  assert.equal(ringSelectInput(session(),{}),null)
  const s=session()
  Object.defineProperty(s,'inputSources',{get(){throw Error('gone')}})
  const input=ringSelectInput(s,{dispatch:()=>true})
  assert.doesNotThrow(()=>s.fire('select',{inputSource:{}}))
  assert.deepEqual(input.sources,[])
})

test('a host that never sends ring events leaves the controller unchanged',()=>{
  const {gaze,log}=fixture()
  createRingInput(gaze)
  assert.equal(gaze.dispatch('swipe',1),true)
  assert.equal(gaze.index,0)
  assert.deepEqual(log,[])
})
