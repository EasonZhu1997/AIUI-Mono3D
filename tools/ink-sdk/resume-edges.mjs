// Extra lifecycle observations on copies of the navigation projects. Delay the
// first real asset read until the blank page hides its caller. The ordinary
// pixel pass never installs these wrappers.
import assert from 'node:assert/strict'
import {cpSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {pageLines} from './cdp.mjs'

export function moving(rows){
  assert(rows.every(r=>r.lit>0),'expected a visible subject')
  assert(new Set(rows.map(r=>r.hash)).size>=3,'expected continuing motion')
}

export function verifyNavigation(r){
  assert.equal(r.cycles.length,2)
  moving(r.before)
  const events=r.logs.map(x=>x.text.match(/RESUME (\S+) (ready|hide|probe)/)).filter(Boolean)
  assert.deepEqual(events.map(e=>e[2]),['ready','hide','probe','hide','probe'])
  assert.equal(new Set(events.map(e=>e[1])).size,1)
  for(const cycle of r.cycles){
    assert.equal(cycle.hidden.length,2)
    assert(cycle.hidden.every(f=>!f.lit),'blank page not reached')
    moving(cycle.after.slice(-3))
    const first=cycle.after.find(x=>x.lit)
    assert(first&&Number.isFinite(cycle.changedMs))
    assert.equal(cycle.changedMs,cycle.after.find(x=>x.lit&&x.hash!==first.hash)?.ms)
  }
}

const instrumentation=`
const frames=new Set(),timers=new Set(),jobs=new Set()
let reads=0,callbacks=0,writes=0,release,pose,peakFrames=0,peakTimers=0,peakJobs=0
async function readAsset(asset){
  const buffer=await asset.arrayBuffer()
  if(++reads===1)await new Promise(resolve=>{release=resolve;console.log('GATED')})
  return buffer
}
function trackFrame(fn){
  const id=requestAnimationFrame(t=>{frames.delete(id);callbacks++;fn(t)})
  frames.add(id)
  peakFrames=Math.max(peakFrames,frames.size)
  return id
}
function trackTimer(fn,ms){
  // Canvas Boost posts a single zero-delay draw behind a buffered pulse.
  const queue=ms===0?jobs:timers
  const id=setTimeout(()=>{queue.delete(id);callbacks++;fn()},ms)
  queue.add(id)
  peakJobs=Math.max(peakJobs,jobs.size)
  peakTimers=Math.max(peakTimers,timers.size)
  return id
}
function dropFrame(id){frames.delete(id);cancelAnimationFrame(id)}
function dropTimer(id){jobs.delete(id);timers.delete(id);clearTimeout(id)}
function mark(page,event){
  console.log('EDGE '+JSON.stringify({event,id:page.instance,reads,callbacks,writes,pose,
    frames:frames.size,timers:timers.size,jobs:jobs.size,peakJobs,peakFrames,peakTimers,at:performance.now()}))
}
`
export function edges(item){
  const dir=item.variant+'-edges'
  cpSync(item.variant,dir,{recursive:true})
  const file=join(dir,'pages/index/index.ink')
  const source=readFileSync(file,'utf8')
    .replace(/await (scene|kernel|model|clip)\.arrayBuffer\(\)/g,'await readAsset($1)')
    .replace(/(?<![.\w])requestAnimationFrame\(/g,'trackFrame(')
    .replace(/(?<![.\w])cancelAnimationFrame\(/g,'dropFrame(')
    .replace(/(?<![.\w])setTimeout\(/g,'trackTimer(')
    .replace(/(?<![.\w])clearTimeout\(/g,'dropTimer(')
    .replace('schedule=requestAnimationFrame,drop=cancelAnimationFrame','schedule=trackFrame,drop=dropFrame')
    .replace('schedule=setTimeout,drop=clearTimeout','schedule=trackTimer,drop=dropTimer')
    .replace('render(performance.now()-zero)','pose=performance.now()-zero;render(pose)')
    .replace('put.call(target,frame,x,y)','put.call(target,frame,x,y);writes++')
    .replace('ctx.putImageData(image,0,0);','ctx.putImageData(image,0,0);pose=stage*1000+i;writes++;')
    .replace('onShow(){','showOnce(){').replace('onHide(){','hideOnce(){').replace('onUnload(){','releasePage(){')
    .replace('export default {',instrumentation+`
export default {
  onHide(){
    this.hideOnce()
    this.hideOnce()
    mark(this,'hidden')
    if(release){release();release=null}
  },
  onShow(){
    mark(this,'enter')
    this.showOnce()
    this.showOnce()
    mark(this,'shown')
  },
  onUnload(){this.releasePage();mark(this,'unloaded')},`)
    .replace('onMessage(e){',"onMessage(e){mark(this,e.data.m3d);")
  writeFileSync(file,source)
  return dir
}

export async function exercise(p,r,samples){
  for(let i=0;!pageLines(p.console).some(l=>l.text.includes('GATED'));i++){
    if(i===100)throw Error('no gated asset')
    await wait(80)
  }
  await p.ev('__clock.thaw()')
  const send=msg=>p.ev("view.dispatchMessageEvent({m3d:'"+msg+"'});0")
  r.intervals=[]
  for(let i=0;i<3;i++){
    await send('hide')
    const hidden=await samples(p,[200,600])
    const interval={hidden}
    r.intervals.push(interval)
    if(i===2)break // destroy with the blank page on top
    await send('show')
    interval.after=await samples(p,[200,350,500,700])
    await send('probe')
    await wait(100)
  }
  for(const interval of r.intervals){
    assert(interval.hidden.every(x=>!x.lit))
    if(interval.after)moving(interval.after)
  }
}

export function verifyEdges(r){
  const marks=r.marks=r.logs.map(l=>l.text.match(/EDGE (\{.*\})/)).filter(Boolean).map(m=>JSON.parse(m[1]))
  const rows=name=>marks.filter(m=>m.event===name)
  const hidden=rows('hidden'),entered=rows('enter').filter(m=>m.id!=null),active=rows('probe')
  const ids=new Set(marks.map(m=>m.id).filter(id=>id!=null))
  assert.equal(ids.size,1)
  assert.equal(rows('enter').length,3)
  assert.equal(rows('shown').length,3)
  assert.equal(rows('unloaded').length,1)
  assert(hidden.length>=3)
  assert.equal(entered.length,2)
  assert.equal(active.length,2)
  assert.equal(hidden[0].reads,1)
  assert.equal(hidden[0].writes,0)
  for(const m of [...hidden,...entered,...rows('unloaded')])assert.deepEqual([m.frames,m.timers,m.jobs],[0,0,0])
  for(const m of marks){
    assert(m.peakFrames<=1&&m.peakTimers<=1&&m.peakJobs<=1)
    assert(m.reads<=(r.id==='sequence/app'?3:2))
  }
  for(const [i,after] of [...entered,...rows('unloaded')].entries()){
    const before=hidden[i]
    assert.deepEqual([after.writes,after.callbacks],[before.writes,before.callbacks])
    if(i===2)break
    const current=active[i]
    assert.equal(current.reads,r.id==='sequence/app'?3:2)
    assert(current.writes>after.writes+2&&current.callbacks>after.callbacks+2)
    assert.equal(current.frames,1)
    assert.equal(current.timers,Number(r.id.endsWith('-cycle')))
    assert.equal(current.peakJobs,Number(r.id.endsWith('-buffered')))
    if(i===1&&r.id.startsWith('rg/')){
      const delta=current.pose-before.pose
      assert(delta>0&&Math.abs(delta-(current.at-after.at))<300,'hidden time counted or motion reset')
    }
  }
}

// The thirteen benchmark pages do not implement user pause. Exercise an
// actual pausable sibling as a control, with a selected yaw and motion.
export async function paused(p,r,samples){
  for(let i=0;!pageLines(p.console).some(l=>l.text.includes('RESUME '));i++){
    assert(i<100,'no pausable page')
    await wait(80)
  }
  await p.ev('__clock.thaw()')
  const key=code=>p.ev(`view.dispatchInput('keydown','${code}');view.dispatchInput('keyup','${code}');0`)
  const send=msg=>p.ev("view.dispatchMessageEvent({m3d:'"+msg+"'});0")
  moving(r.before=await samples(p,[350,600,850,1100]))
  await key('ArrowRight')
  await wait(180)
  await key('KeyP')
  r.still=await samples(p,[200,500])
  await send('probe')
  await send('hide')
  r.hidden=await samples(p,[300,600])
  await send('show')
  r.after=await samples(p,[250,550,800])
  await send('probe')
  await key('KeyP')
  moving(r.play=await samples(p,[200,450,700,950]))
  assert(r.hidden.every(f=>!f.lit))
  assert(r.still[0].lit>0)
  assert.equal(new Set([...r.still,...r.after].map(f=>f.hash)).size,1)
  const state=pageLines(p.console).map(l=>l.text.match(/PAUSE (\[.*\])/)).filter(Boolean).map(m=>JSON.parse(m[1]))
  assert.equal(state.length,2)
  assert.equal(state[0][1],true)
  assert.deepEqual(state[0],state[1])
}
