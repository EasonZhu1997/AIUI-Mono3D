import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {locales,projectFiles,spacePage} from '../examples/spatial-mode/build.mjs'

test('spatial example builds offline for every locale within the Ink page limit',()=>{
  for(const lang of Object.keys(locales)){
    const files=projectFiles(lang,'develop.rokid.agent.test')
    assert.deepEqual(Object.keys(files).sort(),['LICENSE','agent.json','app.json','assets/mono3d.wasm','pages/index/index.ink'])
    assert(Buffer.byteLength(files['pages/index/index.ink'])<128*1024)
    assert(Buffer.from(files['assets/mono3d.wasm']).equals(readFileSync(new URL('../assets/mono3d.wasm',import.meta.url))))
    // Reproducible apart from the generated agent id.
    assert.equal(spacePage(lang),spacePage(lang))
  }
})

test('the page keeps the 0.20 floor and only touches 0.22 APIs behind probes',()=>{
  const files=projectFiles('en','develop.rokid.agent.test')
  assert.equal(JSON.parse(files['app.json']).engine,'>=0.20.0')
  const page=files['pages/index/index.ink']
  assert.match(page,/onRingEvent\(event\)/)
  // navigator.xr is read only inside guard() in spaceSupport and createSpaceSession.
  assert.match(page,/await spaceSupport\(\)/)
  assert(!/requestSession\('/.test(page.replace(/\/\/.*$/gm,'')),'literal session requests are expected inside xr-space only')
  assert(!/import\(/.test(page))
  assert.deepEqual([...page.matchAll(/^import .* from '([^']+)'/gm)].map(m=>m[1]).sort(),['../../assets/mono3d.wasm','wx'])
})

test('nothing starts a spatial session by itself',()=>{
  const page=projectFiles('zh','x')['pages/index/index.ink']
  // The only caller of enter() is the enterSpace handler.
  assert.equal([...page.matchAll(/\.enter\(\)/g)].length,2) // space.enter + holdCamera.enter
  assert.match(page,/async enterSpace\(\)\{[\s\S]*?await this\.space\.enter\(\)/)
})

test('query options are read in the Page hook onLoad, not the Widget hook onCreate',()=>{
  const page=projectFiles('zh','x')['pages/index/index.ink']
  assert.match(page,/onLoad\(options\)\{/)
  assert(!/\bonCreate\(/.test(page.replace(/\/\/.*$/gm,'')))
})

test('build-time defaults for device tests are validated and empty by default',()=>{
  assert.match(spacePage('zh'),/const defaults=\{\}/)
  const page=spacePage('zh',{probe:1,view:'head',anim:0,hold:0,fps:15})
  assert.match(page,/const defaults=\{"probe":"1","view":"head","anim":"0","hold":"0","fps":"15"\}/)
  for(const bad of [{fps:'abc'},{fps:'150'},{view:'space'},{unknown:1},{hold:2}])
    assert.throws(()=>spacePage('zh',bad),RangeError,JSON.stringify(bad))
  assert.equal(projectFiles('en','x',{probe:1},'H1')['agent.json'].includes('Mono3D Space EN H1'),true)
})

// ---- The generated Page script with injected host objects ----
// Runs the real zh page (engine bundle, Wasm cube) under a virtual clock,
// a scripted orientation sensor and a fake XR host. The page is the same
// text that build.mjs ships; only the two module imports are replaced.
import {plane} from './playback-fixtures.mjs'
const script=spacePage('zh').match(/<script setup>([\s\S]*?)<\/script>/)[1]
  .replace(/^import .*$/gm,'').replace('export default {','return {')
const wasm=new Blob([readFileSync(new URL('../assets/mono3d.wasm',import.meta.url))])
class XRHost extends EventTarget{
  constructor(){super();this.ends=0;this.renders=0;this.live=0}
  addEventListener(t,f){if(t==='end')this.live++;super.addEventListener(t,f)}
  removeEventListener(t,f){if(t==='end')this.live--;super.removeEventListener(t,f)}
  async requestPageLayer(){return this.layer?this.layer.promise:{}}
  updateRenderState(){this.renders++}
  async end(){this.ends++;if(this.endFails?.())throw Error('host end failed');this.dispatchEvent(new Event('end'))}
}
async function boot({xr,sensor=true,query={fps:'40'},kernel=wasm,deferReady=false}={}){
  let now=0,seq=0
  const frames=new Map(),timers=new Map(),ctx=plane(),logs=[],sensors=[]
  class Sensor{
    constructor(){this.on=new Map();this.running=false;sensors.push(this)}
    addEventListener(t,f){this.on.set(t,f)}
    removeEventListener(t,f){if(this.on.get(t)===f)this.on.delete(t)}
    start(){this.running=true}
    stop(){this.running=false}
  }
  class VirtualDate extends Date{static now(){return 1800000000000+now}}
  const names=['wx','kernel','globalThis','performance','Date','requestAnimationFrame','cancelAnimationFrame',
    'setTimeout','clearTimeout','AbsoluteOrientationSensor','console']
  const page=new Function(...names,script)(
    {createCanvasContext:()=>ctx},kernel,{navigator:xr===undefined?{}:{xr}},{now:()=>now},VirtualDate,
    f=>{frames.set(++seq,f);return seq},k=>frames.delete(k),
    (f,ms)=>{const id=timers.size?++seq:0;timers.set(id,{f,at:now+ms});return id},k=>timers.delete(k),
    sensor?Sensor:undefined,{log:l=>logs.push(l),error:l=>logs.push('error '+l)})
  page.setData=d=>Object.assign(page.data,d)
  page.onLoad(query);page.onShow()
  const ready=page.onReady()
  if(!deferReady)await ready
  const live=()=>sensors.find(s=>s.running)
  // One display frame every 25 ms. A running sensor reports the head pose.
  const step=(n=1,yaw=()=>0)=>{
    for(let i=0;i<n;i++){
      now+=25
      const s=live(),a=yaw(now)
      s?.on.get('reading')?.({timestamp:now,quaternion:[0,Math.sin(a/2),0,Math.cos(a/2)]})
      for(const [k,t] of [...timers])if(t.at<=now){timers.delete(k);t.f()}
      const queue=[...frames];frames.clear()
      for(const [,f] of queue)f(now)
    }
  }
  const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve()}
  return {page,ctx,logs,step,settle,sensors,live,frames,timers,ready,stats:()=>page.loop.stats(),flushes:()=>ctx.flushes,now:()=>now}
}
const xrHost=session=>({isSessionSupported:async m=>m==='immersive-ar',requestSession:async()=>session})

test('space from the head view with the spin off draws once on entry and then sleeps',async()=>{
  const s=new XRHost(),t=await boot({xr:xrHost(s)})
  t.page.toggleAnim();t.page.toggleHead()
  t.step(20)
  assert.equal(t.page.camera.state,'tracking')
  await t.page.enterSpace()
  assert.equal(t.page.data.inSpace,true)
  assert.equal(t.page.camera.mode,'fixed')
  assert.equal(t.live(),undefined,'the page stops reading the sensor in space')
  t.step(2)
  const flushes=t.flushes(),before=t.stats()
  t.step(40)
  assert.equal(t.flushes(),flushes)
  assert.equal(t.stats().ticks,before.ticks,'no frame callback while held in space')
  assert.equal(t.page.loop.sleeping,true)
  // Exit restores the head view, draws once and polls the sensor again.
  await t.page.exitSpace()
  assert.deepEqual([t.page.data.inSpace,t.page.camera.mode,t.page.view],[false,'head','head'])
  t.step(1)
  assert.equal(t.flushes(),flushes+1)
  assert(t.live(),'the sensor restarts after exit')
  t.step(20)
  const held=t.flushes(),ticks=t.stats().ticks
  t.step(10)
  assert.deepEqual([t.flushes()-held,t.stats().ticks-ticks],[0,10])
  t.step(10,ms=>ms*0.0002)
  assert(t.flushes()>held,'a changed pose redraws after exit')
  await t.page.onUnload()
  assert.equal(s.live,0)
})

test('the fixed view sleeps in space, resumes spin there and sleeps again on stop and exit',async()=>{
  const s=new XRHost(),t=await boot({xr:xrHost(s)})
  t.page.toggleAnim();t.step(2)
  const initial=t.flushes()
  await t.page.enterSpace()
  t.step(41)
  assert.deepEqual([t.flushes()-initial,t.frames.size,t.page.loop.sleeping],[1,0,true])
  t.page.toggleAnim();t.step(20)
  assert.equal(t.flushes()-initial,21)
  t.page.toggleAnim();t.step(21)
  assert.deepEqual([t.flushes()-initial,t.frames.size,t.page.loop.sleeping],[22,0,true])
  await t.page.exitSpace();t.step(10)
  assert.deepEqual([t.flushes()-initial,t.frames.size,t.page.camera.mode],[23,0,'fixed'])
  await t.page.onUnload()
})

test('hide followed by unload during end releases listeners, camera, timers and canvas once',async()=>{
  const s=new XRHost(),gate=Promise.withResolvers()
  s.end=()=>{s.ends++;return gate.promise}
  const t=await boot({xr:xrHost(s),query:{probe:'1',fps:'40'}})
  t.page.toggleHead();t.step(20)
  await t.page.enterSpace()
  t.page.onHide()
  const unload=t.page.onUnload()
  assert.deepEqual([s.ends,s.live,t.frames.size,t.timers.size,t.live()],[1,0,0,0,undefined])
  gate.resolve()
  await unload
  t.step(100)
  assert.deepEqual([s.ends,t.page.camera,t.page.holdCamera,t.page.ctx,t.page.paint],[1,null,null,null,null])
})

test('unload during kernel startup cannot recreate page resources',async()=>{
  const gate=Promise.withResolvers()
  const t=await boot({deferReady:true,kernel:{arrayBuffer:()=>gate.promise}})
  await t.page.onUnload()
  gate.resolve(await wasm.arrayBuffer())
  await t.ready
  assert.deepEqual([t.page.loop,t.page.camera,t.page.ring,t.page.paint,t.frames.size],[null,null,null,null,0])
})

test('the ordinary page can draw before a slow XR probe and stays stopped when hidden',async()=>{
  const gate=Promise.withResolvers(),asked=Promise.withResolvers()
  const xr={requestSession(){},isSessionSupported(){asked.resolve();return gate.promise}}
  const t=await boot({xr,deferReady:true})
  await asked.promise
  t.step(2)
  assert(t.flushes()>0)
  t.page.onHide()
  gate.resolve(true)
  await t.ready
  assert.deepEqual([t.frames.size,t.page.loop.running],[0,false])
  await t.page.onUnload()
})

test('head view polls the sensor but rasterizes only when the view changes',async()=>{
  const t=await boot()
  t.page.toggleAnim();t.page.toggleHead()
  t.step(20)
  assert.equal(t.page.camera.state,'tracking')
  const still=t.flushes(),ticks=t.stats().ticks
  t.step(40)
  assert.equal(t.flushes(),still,'a still head holds the frame')
  assert(t.stats().ticks>=ticks+39,'the sensor is still polled every frame')
  const t0=t.now()
  t.step(40,ms=>(ms-t0)*0.0004)
  const turning=t.flushes()-still
  assert(turning>=38,'every changed view is drawn: '+turning)
  await t.page.onUnload()
})

test('a host without a sensor shows the straight head view and sleeps like the fixed view',async()=>{
  const t=await boot({sensor:false})
  t.page.toggleAnim();t.page.toggleHead()
  t.step(3)
  assert.equal(t.page.camera.state,'unavailable')
  const flushes=t.flushes()
  t.step(40)
  assert.equal(t.flushes(),flushes)
  assert.equal(t.page.loop.sleeping,true)
  await t.page.onUnload()
})

test('hiding during a pending entry cancels it; the late session never gets a layer',async()=>{
  const s=new XRHost(),ask=Promise.withResolvers()
  const t=await boot({xr:{isSessionSupported:async()=>true,requestSession:()=>ask.promise}})
  t.page.toggleHead();t.step(20)
  const entry=t.page.enterSpace()
  t.page.onHide()
  ask.resolve(s)
  await entry;await t.settle()
  assert.deepEqual([t.page.data.inSpace,s.renders,s.ends,s.live],[false,0,1,0])
  t.page.onShow()
  t.step(20)
  assert.equal(t.page.camera.state,'tracking','the head view resumes on show')
  await t.page.onUnload()
})

test('hiding an active session ends it; show returns to the ordinary page',async()=>{
  const s=new XRHost(),t=await boot({xr:xrHost(s)})
  t.page.toggleHead();t.step(20)
  await t.page.enterSpace()
  assert.equal(t.page.data.inSpace,true)
  t.page.onHide();await t.settle()
  assert.deepEqual([t.page.data.inSpace,s.ends,s.live,t.page.camera.mode],[false,1,0,'head'])
  assert.equal(t.live(),undefined,'no sensor while hidden')
  t.page.onShow();t.step(20)
  assert.equal(t.page.camera.state,'tracking')
  // Entering needs a new user action; it works again after the hide.
  await t.page.enterSpace()
  assert.deepEqual([t.page.data.inSpace,t.page.camera.mode],[true,'fixed'])
  await t.page.onUnload()
  assert.deepEqual([s.ends,s.live],[2,0])
})

test('a rejected end keeps space and the held camera, shows the error, and retry works',async()=>{
  const s=new XRHost(),t=await boot({xr:xrHost(s)})
  let fails=1
  s.endFails=()=>fails-->0
  t.page.toggleHead();t.step(20)
  await t.page.enterSpace()
  assert.equal(await t.page.exitSpace(),false)
  assert.deepEqual([t.page.data.inSpace,t.page.camera.mode,t.page.data.xrError],[true,'fixed','退出空间失败：Error'])
  assert.equal(t.live(),undefined)
  assert.equal(await t.page.exitSpace(),true)
  assert.deepEqual([t.page.data.inSpace,t.page.camera.mode,s.ends,s.live],[false,'head',2,0])
  await t.page.onUnload()
})

test('a denied or failed entry keeps the ordinary page and its head view',async()=>{
  for(const failure of ['request','layer']){
    const s=new XRHost()
    if(failure==='layer')s.requestPageLayer=async()=>{throw Object.assign(Error('no layer'),{name:'NotSupportedError'})}
    const t=await boot({xr:{isSessionSupported:async()=>true,requestSession:async()=>{
      if(failure==='request')throw Object.assign(Error('denied'),{name:'NotAllowedError'})
      return s}}})
    t.page.toggleHead();t.step(20)
    await t.page.enterSpace()
    assert.deepEqual([t.page.data.inSpace,t.page.camera.mode,t.page.camera.state],[false,'head','tracking'])
    assert.match(t.page.data.xrError,failure==='request'?/NotAllowedError/:/NotSupportedError/)
    assert.equal(s.live,0)
    await t.page.onUnload()
  }
})

test('Ring: Fist leaves space once; a session that owns the Ring silences onRingEvent',async()=>{
  const s=new XRHost(),t=await boot({xr:xrHost(s)})
  const gesture=(code,params)=>{
    const out={prevented:0}
    for(const type of ['keydown','keyup'])t.page.onRingEvent({type,code,parameters:params,preventDefault(){out.prevented++}})
    return out
  }
  await t.page.enterSpace()
  assert.deepEqual(gesture('Swipe',{direction:'right'}),{prevented:0},'no view switch in space')
  assert.deepEqual(gesture('Fist'),{prevented:1})
  await t.settle()
  assert.deepEqual([t.page.data.inSpace,s.ends],[false,1])
  assert.deepEqual(gesture('Swipe',{direction:'right'}),{prevented:1})
  assert.equal(t.page.view,'head')
  // Simulate a controller-owning session: the page must not act on the duplicate route.
  await t.page.enterSpace()
  Object.defineProperty(t.page.space,'ownsInput',{get:()=>true})
  assert.deepEqual(gesture('Fist'),{prevented:0})
  assert.equal(t.page.data.inSpace,true)
  await t.page.onUnload()
  assert.equal(s.live,0)
})

test('older hosts: no XR, no Ring hook calls, the fixed view draws once and sleeps',async()=>{
  const t=await boot({xr:undefined,sensor:false})
  await t.settle()
  assert.equal(t.page.data.spaceOk,false)
  t.page.toggleAnim()
  t.step(5)
  const flushes=t.flushes()
  t.step(40)
  assert.deepEqual([t.flushes(),t.page.loop.sleeping],[flushes,true])
  // The entry button is hidden; a direct call reports and keeps the page.
  await t.page.enterSpace()
  assert.deepEqual([t.page.data.inSpace,t.page.data.xrError],[false,'空间模式不可用：Error'])
  assert(!t.logs.some(l=>l.startsWith('error')))
  await t.page.onUnload()
})

test('a probe handle of zero is cancelled and a stale callback cannot take over on show',async()=>{
  const t=await boot({query:{probe:'1'}})
  const stale=t.timers.get(0).f
  t.page.onHide()
  assert.equal(t.timers.size,0)
  t.page.onShow()
  const current=t.timers.get(0).f
  const before=t.logs.length
  stale()
  assert.equal(t.timers.get(0).f,current)
  assert.deepEqual([t.page.timerWakes,t.logs.length,t.timers.size],[0,before,1])
  t.step(80)
  assert.deepEqual([t.page.timerWakes,t.logs.length,t.timers.size],[1,before+1,1])
  const late=t.timers.get(0).f
  await t.page.onUnload()
  late()
  assert.deepEqual([t.page.timerWakes,t.timers.size,t.frames.size],[1,0,0])
})

test('without the probe the page never schedules the reporting timer',async()=>{
  const t=await boot()
  t.step(81)
  assert.equal(t.timers.size,0)
  t.page.onHide();t.page.onShow()
  t.step(81)
  assert.deepEqual([t.timers.size,t.page.timerWakes,t.logs.length],[0,0,0])
  await t.page.onUnload()
  assert.equal(t.timers.size,0)
})

test('probe=1 reports drawing wakes and its own timer wakes separately',async()=>{
  const t=await boot({query:{fps:'40',probe:'1'}})
  t.page.toggleAnim()
  t.step(200)
  const lines=t.logs.filter(l=>l.startsWith('M3SPACE ')).map(l=>JSON.parse(l.slice(8)))
  assert(lines.length>=2)
  const last=lines.at(-1)
  assert.deepEqual([last.draws,last.wakes,last.ticks,last.timerWakes,last.sleeping],[0,0,0,1,true])
  assert.equal(last.session,'idle')
  await t.page.onUnload()
})

test('an end event after a rejected end() still leaves space and clears the exit error',async()=>{
  const s=new XRHost(),t=await boot({xr:xrHost(s)})
  s.endFails=()=>true
  t.page.toggleHead();t.step(20)
  await t.page.enterSpace()
  assert.equal(await t.page.exitSpace(),false)
  assert.equal(t.page.data.xrError,'退出空间失败：Error')
  // The host ends the session late, on its own.
  s.dispatchEvent(new Event('end'))
  assert.deepEqual([t.page.data.inSpace,t.page.camera.mode,t.page.data.xrError,s.live],[false,'head','',0])
  await t.page.onUnload()
})

test('hold=0 repaints a still head only outside space and preserves the raster counter',async()=>{
  const s=new XRHost(),t=await boot({xr:xrHost(s),query:{fps:'40',probe:'1',hold:'0',anim:'0'}})
  t.page.toggleHead()
  t.step(20)
  const before=t.flushes()
  t.step(80)
  assert.equal(t.flushes()-before,80)
  const last=JSON.parse(t.logs.filter(l=>l.startsWith('M3SPACE ')).at(-1).slice(8))
  assert.equal(last.rasters,last.draws)
  assert(last.rasters>0)
  assert.equal(last.held,0)
  await t.page.enterSpace()
  t.step()
  const entered=t.flushes()
  t.step(40)
  assert.equal(t.flushes(),entered)
  assert(t.page.loop.sleeping)
  await t.page.onUnload()
})
