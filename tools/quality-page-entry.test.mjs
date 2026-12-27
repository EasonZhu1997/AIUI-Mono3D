// Compare the generated pages at their public key boundary. The fallback
// has the original Ink handler, the default must pass through dispatch.
import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setImmediate as nextTurn} from 'node:timers/promises'
import {plane} from './playback-fixtures.mjs'
import {browserKey} from '../lib/stage-keys.js'

async function runPage(t,kind,legacy,gestures=false){
  const root=mkdtempSync(join(tmpdir(),'mono3d-keys-')),dir=join(root,'app')
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const env={...process.env}
  delete env.MONO3D_LOCAL_GYM
  delete env.MONO3D_STAGE_INPUT
  if(legacy)env.MONO3D_STAGE_INPUT='0'
  if(gestures)env.MONO3D_STAGE_INPUT='1'
  execFileSync(process.execPath,['tools/'+kind+'.mjs',dir,'zh'],{env})
  const read=file=>readFileSync(join(dir,file))
  const page=String(read('pages/index/index.ink')),assets={}
  assert.deepEqual(JSON.parse(read('app.json')).pages,['pages/index/index'])
  JSON.parse(page.match(/<script def>(.*?)<\/script>/s)[1])
  const js=page.match(/<script setup>(.*?)<\/script>/s)[1]
    .replace(/^import (\w+) from '\.\.\/\.\.\/(assets\/.+\.wasm)'$/gm,(_,name,path)=>{
      assets[name]={arrayBuffer:async()=>Uint8Array.from(read(path)).buffer}
      return ''
    }).replace(/^import wx .*$/gm,'').replace('export default {','return {')
  const log=[],frames=[],pending=new Map(),events=[],ctx=plane()
  let now=0,ticket=0
  const schedule=(fn,ms=1000/60)=>{
    pending.set(ticket,{fn,at:now+ms})
    return ticket++
  }
  function advance(ms){
    const end=now+ms
    for(let i=0;pending.size;i++){
      assert(i<500)
      const [id,next]=[...pending].sort((a,b)=>a[1].at-b[1].at)[0]
      if(next.at>end)break
      pending.delete(id)
      now=next.at
      next.fn()
    }
    now=end
  }
  ctx.flush=()=>frames.push([now,createHash('sha256').update(ctx.bytes).digest('hex')])
  const scope={...assets,wx:{createCanvasContext:()=>ctx},performance:{now:()=>now},
    setTimeout:schedule,clearTimeout:id=>pending.delete(id),requestAnimationFrame:schedule,
    cancelAnimationFrame:id=>pending.delete(id)}
  const app=Function(...Object.keys(scope),js)(...Object.values(scope))
  app.setData=v=>Object.assign(app.data,v)
  assert.equal(typeof app.dispatch,legacy?'undefined':'function')
  assert.equal(typeof app.onHeadGesture,gestures?'function':'undefined')
  if(!legacy){
    const dispatch=app.dispatch.bind(app)
    app.dispatch=(type,value)=>{events.push([type,value]);return dispatch(type,value)}
  }
  app.onLoad?.()
  app.onShow()
  await app.onReady()
  const gym=kind==='gym'
  async function waitForSelection(){
    // Wait for actual asynchronous Wasm compilation, not a timer guess.
    const deadline=Date.now()+10000
    while(gym&&app.gym?.status().loading){
      assert(Date.now()<deadline,'Gym selection did not settle')
      await nextTurn()
    }
    if(gym)assert.equal(app.gym.status().error,false)
  }
  await waitForSelection()
  const press=async(code,repeat=false)=>{
    let prevented=0
    app.onKeyUp({code,repeat,preventDefault(){prevented++}})
    await waitForSelection()
    advance(62)
    const state=gym?app.gym.status():app.player.stats()
    log.push({code,repeat,prevented,focus:app.focus,labels:{...app.data},sport:state.sport,
      model:state.model,yaw:state.yaw,clip:state.current,paused:state.paused,frames:frames.length,
      deadlines:[...pending.values()].map(job=>job.at)})
  }
  await press('Enter',true)
  for(const key of ['Backspace','GlobalHook','Enter','ArrowDown','Enter','ArrowLeft','ArrowRight',
    'ArrowDown','Enter','Enter','ArrowDown','Enter','KeyR','ArrowDown','Enter','Space','KeyP',
    'ArrowUp','NumpadEnter','Space'])await press(key)
  app.onHide()
  assert.equal(pending.size,0)
  await press('Enter')
  app.onShow()
  await waitForSelection()
  await press('ArrowUp')
  assert(frames.length>3)
  assert(!log[0].prevented&&!log[1].prevented&&!log[2].prevented)
  const reference={log,frames:frames.slice()}
  if(!legacy){
    assert(events.some(([type,v])=>type==='key'&&v==='ArrowUp'))
    assert(!app.dispatch('tap',{x:480,y:0}))
    assert(!app.dispatch('voice','unresolved'))
    if(gestures)assert(!app.onHeadGesture({gesture:'unknown'}))
    assert(app.dispatch('focus',gym?'pause':'Jog'))
    assert(gestures?app.onHeadGesture({gesture:'nod'}):app.dispatch('gesture','nod'))
    assert(app.dispatch('voice',gym?'pause':'Easy'))
    assert(app.dispatch('tap',{x:239,y:176}))
    assert(app.dispatch('voice',{type:'swipe',value:1}))
    assert(!app.dispatch('back'))
    let returns=0
    app.onBack=()=>{returns++;return true}
    assert(app.onKeyUp({code:'Backspace'}))
    assert.equal(returns,1)
    if(!gym)assert.equal(app.player.stats().current,0)
  }
  app.onUnload()
  if(!legacy)assert(!app.dispatch('confirm'))
  assert.equal(pending.size,0)
  return reference
}

for(const kind of ['gym','dynamic'])test(kind+' default and legacy Ink have identical actions, deadlines and RGBA',async t=>{
  const a=await runPage(t,kind,true),b=await runPage(t,kind,false)
  assert.deepEqual(b,a)
  assert.deepEqual(await runPage(t,kind,false,true),a)
  t.diagnostic(kind+' '+a.log.length+' operations, '+a.frames.length+' submitted canvases')
})

test('desktop shortcuts respect text entry, host defaults, repeat and action ownership',()=>{
  for(const profile of ['gym','dynamic']){
    const log=[]
    let count=0
    const press=(code,props={})=>browserKey({code,preventDefault(){count++},...props},profile,
      (type,value)=>log.push([type,value]))
    for(const code of ['Enter','Backspace','KeyR','GlobalHook'])assert(!press(code))
    for(const prop of ['repeat','isComposing','altKey','metaKey','ctrlKey'])assert(!press('Space',{[prop]:true}))
    assert(press('ArrowLeft'))
    assert(press('Space'))
    assert.equal(press('ArrowDown'),profile==='gym')
    assert.equal(count,log.length)
    assert.deepEqual(log,profile==='gym'?
      [['shortcut','ArrowLeft'],['shortcut','Space'],['swipe',1]]:[['swipe',-1],['confirm',undefined]])
  }
})
