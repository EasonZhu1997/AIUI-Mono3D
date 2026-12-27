import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {setImmediate as drain} from 'node:timers/promises'
import {Clock} from './playback-fixtures.mjs'
import {readGymPage} from './gym-entry.mjs'
import {createGym} from '../examples/characters/misa-gym/gym.js'
import {SceneCamera} from '../lib/camera.js'

// Use the shipped data, live viewer handlers and real Gym/Playback. Only the
// DOM and host clock are stand-ins. No page build, network or wall-time gates.
function viewer(){
  const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')
  const page=readGymPage(),template=read('examples/characters/misa-gym/viewer.html.in')
  const start=page.lastIndexOf('\nconst catalog='),end=page.indexOf(',legacy=',start)
  const controls=template.indexOf('const $=id=>')
  assert(start>0&&end>start&&controls>0)
  return page.slice(start,end)+'\n'+template.slice(controls,template.indexOf('</script>',controls))
}

const digest=data=>createHash('sha256').update(data).digest('hex')
async function exercise(source,hash){
  const host=new Clock(),nodes=new Map(),observations=[],frames=[],window={}
  let failUpload=false
  const ctx={
    createImageData(w,h){
      assert.deepEqual([w,h],[960,704])
      return {data:new Uint8ClampedArray(w*h*4)}
    },
    putImageData({data}){
      if(failUpload){failUpload=false;throw Error('one failed upload')}
      frames.push(digest(data))
    }
  }
  const button=()=>({lastElementChild:{},setAttribute(k,v){this[k]=v},getAttribute(k){return this[k]}})
  function el(id){
    if(!nodes.has(id))nodes.set(id,{...button(),hidden:id==='stats',value:'',textContent:'',
      children:Array.from({length:id==='sports'?4:id==='models'?3:0},button),
      options:Array.from({length:6},button),getContext:()=>ctx,clientWidth:480,clientHeight:352,
      setPointerCapture(){}})
    return nodes.get(id)
  }
  const document={documentElement:{},getElementById:el,querySelector:el,hidden:false}
  const gate=Promise.withResolvers()
  let gym,choice,motion=0
  const mount=(surface,options)=>{
    gym=createGym(surface,{...options,host,read(id){
      if(id==='motion'){
        if(++motion===1)return gate.promise
        if(motion===2)throw Error('missing motion')
      }
      return options.read(id)
    },onSubmit(frame,info){
      options.onSubmit(frame,info)
      // Observe immediately, before a subsequent onChange could repair a stale UI.
      const s=gym.status()
      observations.push({sport:s.sport,row:s.frame,time:s.time,clip:frame.clip,frame:frame.row,
        slider:el('timeline').value,label:el('time').textContent})
    }})
    return {...gym,select(...args){return choice=gym.select(...args)}}
  }
  const key=(code,tagName='BODY')=>document.onkeydown({code,target:{tagName},preventDefault(){}})
  const idle=()=>assert(!host.timer&&!host.raf)
  const stats=()=>el('stats').textContent
  const play=()=>el('play').onclick()
  try{
    assert(await runInNewContext(source,{document,window,location:{hash},navigator:{language:'en'},
      atob,SceneCamera,createGym:mount}))
    host.wake(501)
    if(hash)assert.match(stats(),/2 submits/)
    const canvas=el('stage')
    key('Space','INPUT');key('ArrowDown','SELECT')
    assert(!gym.status().paused&&!choice)
    key('Space')
    idle()
    assert(gym.status().paused)
    if(hash)assert.match(stats(),/^paused /)
    el('timeline').value='500'
    el('timeline').oninput()
    assert.equal(gym.status().time,157.5)
    canvas.onpointerdown({pointerId:1,clientX:0,clientY:0})
    canvas.onpointermove({clientX:120,clientY:0})
    canvas.onlostpointercapture()
    const count=frames.length
    canvas.onpointermove({clientX:240,clientY:0})
    assert.equal(frames.length,count)
    assert.equal(el('badge').textContent,'90°')
    idle()

    const stale=el('sports').children[1].onclick()
    await drain() // let the asynchronous whole-file read start
    assert(gym.status().loading)
    assert.equal(motion,1)
    await gym.pressure()
    assert.equal(await stale,false)
    assert.equal(gym.status().sport,0)
    key('ArrowDown')
    assert.equal(await choice,false)
    assert(gym.status().error&&!el('retry').hidden)
    el('retry').onclick()
    assert(await choice)
    gate.reject(Error('late cancellation'))
    await drain()
    assert.equal(gym.status().sport,1)
    assert(!gym.status().error&&el('retry').hidden)
    assert.equal(el('sports').children[1]['aria-pressed'],'true')
    idle()

    el('timeline').value='1000'
    el('timeline').oninput()
    assert.equal(gym.status().frame,71)
    play()
    host.wake(host.nowMs+70)
    assert(gym.status().frame<4,'loop should return to the first rows')
    gym.setLowPower(true)
    host.wake(host.nowMs+501)
    assert.equal(gym.stats().hz,15)
    assert(gym.stats().lowPower)
    if(hash)assert.match(stats(),/low power/)
    const progress=()=>[el('time').textContent,el('timeline').value]
    const previous=progress(),committed=frames.length
    assert(await gym.select(3))
    assert.equal(frames.length,committed,'the cut must wait for its power slot')
    assert.equal(gym.status().frame,undefined)
    const beforeSlot=progress()
    failUpload=true
    host.wake()
    assert.equal(gym.stats().errors,1)
    assert.equal(gym.stats().lastErrorPhase,'draw')
    assert.equal(frames.length,committed)
    const afterFailure=progress()
    host.wake()
    assert.equal(frames.length,committed+1)
    assert.equal(observations.at(-1).sport,3)
    assert.notDeepEqual(progress(),previous)
    // Multiple wardrobe changes before one power slot keep the clip time.
    const hold=progress(),time=gym.status().time
    for(const model of [1,0,1]){
      assert(await el('models').children[model].onclick())
      assert.equal(gym.status().time,time)
      assert.equal(frames.length,committed+1)
      assert.deepEqual(progress(),hold)
    }
    host.wake()
    assert.equal(gym.status().model,1)
    assert(gym.status().time>time)
    assert.equal(frames.length,committed+2)
    host.nowMs-=50
    gym.rotate(135)
    host.wake(host.nowMs+110)
    assert.equal(el('badge').textContent,'135°')
    assert.equal(frames.length,committed+3)
    gym.setLowPower(false)
    play()
    idle()
    const paused=progress(),frozen=gym.status().frame
    for(const model of [0,1]){
      assert(await el('models').children[model].onclick())
      assert.deepEqual(progress(),paused)
      assert.equal(gym.status().frame,frozen)
      idle()
    }
    play()
    const changing=gym.select(2)
    assert(gym.status().loading)
    document.hidden=true
    document.onvisibilitychange()
    assert.equal(await changing,false)
    idle()
    document.hidden=false
    assert(await document.onvisibilitychange())
    assert.equal(observations.at(-1).sport,2)
    assert.equal(el('sports').children[2]['aria-pressed'],'true')
    for(let i=0;i<3;i++){
      const staleTimer=host.timer.fn
      document.hidden=true
      document.onvisibilitychange()
      if(hash)assert.match(stats(),/^hidden /)
      idle()
      const n=frames.length
      staleTimer()
      host.advance(host.nowMs+900)
      assert.equal(frames.length,n)
      document.hidden=false
      await document.onvisibilitychange()
      assert.equal(frames.length,n+1)
      assert(host.timer&&host.raf)
    }
    window.onpagehide({persisted:true})
    idle()
    window.onpageshow()
    assert(host.timer&&host.raf)
    assert(await gym.select(0))
    host.wake(host.nowMs+50)
    assert.equal(observations.at(-1).sport,0)
    assert.equal(gym.stats().errors,1)
    assert.equal(gym.stats().consecutiveFailures,0)
    assert.equal(observations.length,frames.length)
    assert.equal(gym.stats().submissions,frames.length)
    const stamp=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
    for(const {sport,row,time,clip,frame,slider,label} of observations){
      const duration=clip.count/clip.fps
      assert.deepEqual([sport,row],[clip.sport,frame])
      assert.equal(slider,String(Math.round(1000*time/duration)))
      assert.equal(label,duration>=10?stamp(time)+' / '+stamp(duration):
        time.toFixed(2)+' / '+duration.toFixed(2)+' s')
    }
    if(!hash)assert.equal(stats(),'')
    const late=host.timer.fn,n=frames.length
    window.onpagehide({persisted:false})
    late();window.onpageshow()
    assert.equal(gym.stats().state,'disposed')
    assert.equal(frames.length,n)
    idle()
    return {frames,previous,beforeSlot,afterFailure,controls:observations.map(s=>[s.sport,s.row,s.slider,s.label])}
  }finally{await gym?.dispose()}
}

test('Gym controls show the committed frame on every submit with stats off or on',async t=>{
  const source=viewer(),stock=await exercise(source,'')
  assert.deepEqual(await exercise(source,'#mono3d-stats'),stock)
  const {previous,beforeSlot,afterFailure}=stock
  t.diagnostic(JSON.stringify({submits:stock.frames.length,rgba:digest(stock.frames.join('')),
    controls:digest(JSON.stringify(stock.controls)),previous,beforeSlot,afterFailure}))
  assert.deepEqual(beforeSlot,previous,'do not pair the last time with the new duration')
  assert.deepEqual(afterFailure,previous,'a failed upload cannot advance the display')
})
