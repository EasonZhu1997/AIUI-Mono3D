import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {inkBlocked} from '../lib/ink-gate.js'
import {stagePage} from './quality-input.mjs'

// Real template handlers with instrumented player methods. The generated
// projects also run the existing Gym and Dynamic integration tests.
function page(kind){
  const gym=kind==='gym',dir=gym?'characters/misa-gym':'dynamic'
  const text=readFileSync(new URL('../examples/'+dir+'/index.ink.in',import.meta.url),'utf8')
  assert.equal(stagePage(text,kind,false),text)
  const page=stagePage(text,kind,true)
  assert.throws(()=>stagePage(page,kind,true),/Unexpected/)
  const body=page.split('<script setup>')[1].split('</script>')[0]
  const app=Function('inkBlocked','ui','scene','text',body.slice(body.indexOf('// ENGINE')+9)
    .replace(/^const (ui|assets|catalog|text)=.*$/gm,'').replace('export default {','return {'))(inkBlocked,{},{},{})
  const calls=[],events=[],dispatch=app.dispatch.bind(app)
  app.dispatch=(type,value)=>{events.push([type,value]);return dispatch(type,value)}
  app.visible=true
  app.focus=0
  app.hud=()=>calls.push(app.focus)
  app.gym={status:()=>({target:{model:0,sport:1},yaw:0}),rotate:a=>calls.push(a),pause:()=>calls.push('pause'),
    select:(...args)=>calls.push(args),recenter:()=>calls.push('center')}
  app.player={move:d=>calls.push(d),toggle:()=>calls.push('toggle')}
  let prevented=0
  const key=(code,repeat=false)=>app.onKeyUp({code,repeat,preventDefault(){prevented++}})
  key('Enter',true)
  assert.equal(events.length,0)
  assert(!key('Backspace')&&!key('Unknown'))
  assert(!app.dispatch('back')&&!app.dispatch('swipe',0))
  assert.equal(prevented,0)
  return {key,app,calls,events,prevented:()=>prevented}
}

test('Gym Ink dispatch preserves focus, boot, camera shortcuts and default Backspace',()=>{
  const {key,app,calls,events,prevented}=page('gym')
  assert(key('ArrowDown'))
  assert.deepEqual(events.at(-1),['key','ArrowDown'])
  app.dispatch('confirm')
  app.dispatch('swipe',-1)
  key('Enter')
  key('ArrowLeft')
  key('KeyR')
  key('KeyP')
  app.gym=null
  app.boot=()=>calls.push('boot')
  assert(!key('Space'))
  key('Enter')
  app.visible=false
  assert(!key('Enter'))
  assert.deepEqual(calls,[1,[1,1],0,[2],-45,0,'center','pause','boot'])
  assert.equal(prevented(),6)
})

test('Dynamic Ink dispatch accepts aliases and resolved gestures without changing native cancellation',()=>{
  const {key,app,calls,prevented}=page('dynamic')
  for(const code of ['Space','NumpadEnter','ArrowLeft','ArrowDown'])assert(key(code))
  assert(app.dispatch('gesture','nod'))
  assert(app.dispatch('swipe',-1))
  app.hidden=true
  assert(!app.dispatch('confirm'))
  assert.deepEqual(calls,['toggle','toggle',-1,1,'toggle',-1])
  assert.equal(prevented(),0)
})
