import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import * as host from '../lib/host-capabilities.js'
import {createShowcase} from '../lib/showcase.js'
import {createSpatialLayer} from '../lib/spatial.js'
import {createDynamicPlayer} from '../lib/dynamic.js'
import {transform} from '../lib/matrix.js'
import {Clock} from './playback-fixtures.mjs'

const wide={x:140,y:35,width:200,height:256}
const view=()=>transform(0,0,0,0,.12)
function plane(){
  return {
    uploads:0,submits:0,copies:0,save(){},restore(){},clearRect(){},beginPath(){},
    createPattern(){return {}},transform(){},setTransform(){},fillRect(){},
    drawImage(){this.copies++},putImageData(){this.uploads++},flush(){this.submits++}
  }
}

test('live submit reads once, preserves the receiver and propagates a failed replacement',()=>{
  let reads=0
  const ctx={get flush(){reads++;return function(){assert.equal(this,ctx)}}}
  host.submitContext(ctx)
  assert.equal(reads,1)
  Object.defineProperty(ctx,'flush',{value(){throw Error('lost')}})
  assert.throws(()=>host.submitContext(ctx),/lost/)
  for(const screen of [{},{flush:true},{get flush(){throw Error('denied')}}])
    host.submitContext(screen)
})

test('the pinned renderer sees real sources, receiver identity and a single fallback per tile',()=>{
  const clock=new Clock(),screen=plane(),sources=[],calls=[]
  clock.createCanvas=()=>{
    const off=plane()
    const tile={getContext(...args){
      calls.push(args.length)
      if(args.length>1)throw Error('one argument')
      return off
    }}
    sources.push(tile)
    return tile
  }
  let pattern,blit
  screen.createPattern=source=>{pattern=source;return null}
  screen.drawImage=function(source){assert.equal(this,screen);blit=source}
  const player=createShowcase(Object.seal(screen),()=>{},{host:clock})
  player.show()
  assert.equal(player.stats().lastError,'desynchronized-unavailable')
  for(const at of [0,17]){clock.pulse(at);clock.wake()}
  assert.deepEqual(calls,[2,1,2,1])
  assert.equal(pattern,sources[0])
  assert.equal(blit,sources[0])
  assert.equal(screen.submits,1)
  assert.equal(player.stats().lastError,'pattern-unavailable')
  assert.equal(player.stats().mode,'buffered')
  player.dispose()
  assert.equal(clock.raf,null)
  assert.equal(clock.timer,null)
})

test('a page returned as its own spare keeps the shared-context guard',()=>{
  const clock=new Clock(),screen=plane()
  clock.createCanvas=()=>({getContext:()=>screen})
  const player=createShowcase(screen,ctx=>assert.equal(ctx,screen),{host:clock})
  player.show()
  assert.equal(player.stats().detail.fallback,'shared-context')
  assert.equal(player.stats().bytes,0)
  clock.pulse(0)
  assert.equal(screen.submits,1)
  player.dispose()
})

test('spatial capabilities record missing pattern, rejected options and soft snapshot failures',()=>{
  for(const denied of [true,false]){
    const ctx=plane(),modes=[],calls=[]
    if(denied)Object.defineProperty(ctx,'createPattern',{get(){throw Error('denied')}})
    else ctx.createPattern=()=>null
    const layer=createSpatialLayer(ctx,wide,{view,onMode:(_,why)=>modes.push(why),
      surface:()=>({getContext(...args){calls.push(args.length);return args.length===1?plane():null}})})
    layer.upload({});layer.compose();layer.compose()
    assert.deepEqual(calls,denied?[1]:[2,1])
    assert.deepEqual(modes,denied?['pattern-unavailable']:['desynchronized-unavailable','pattern-unavailable'])
    assert.equal(layer.stats().fallback,'pattern-unavailable')
    assert.equal(ctx.submits,1)
    assert(ctx.copies>0)
    assert.equal(layer.stats().bytes,0)
    layer.dispose()
  }
})

for(const stage of ['allocation','snapshot'])test('a stale '+stage+' cannot repopulate a released spatial layer',()=>{
  for(const action of ['pressure','dispose']){
    const ctx=plane()
    let opened=0
    ctx.createPattern=()=>{if(stage==='snapshot')layer[action]();return {}}
    const layer=createSpatialLayer(ctx,wide,{view,surface(){
      if(++opened===2&&stage==='allocation')layer[action]()
      return {getContext:()=>plane()}
    }})
    layer.upload({})
    if(stage==='allocation')layer.prepare({},1)
    else layer.compose()
    assert.equal(layer.stats().bytes,0)
    assert.equal(layer.use(1),false)
    assert.equal(layer.canPrepare,false)
    assert.equal(layer.resume(),action==='pressure')
    if(action==='pressure'){
      layer.prepare({},2)
      assert(layer.use(2))
    }
    layer.dispose()
    assert.equal(layer.stats().bytes,0)
  }
})

test('dynamic hide and dispose clear both pose and spatial caches across repeated restoration',()=>{
  const clock=new Clock(),screen=plane(),layers=[]
  const player=createDynamicPlayer({clips:[{count:4,maxBytes:8}],clock:()=>clock.now(),
    request:f=>clock.requestAnimationFrame(f),cancel:id=>clock.cancelAnimationFrame(id),
    open(){
      const layer=createSpatialLayer(screen,wide,{view,surface:()=>({getContext:()=>plane()})})
      layers.push(layer)
      return {render:i=>new Uint8Array(8).fill(i),present:layer.upload,prepare:layer.prepare,
        compose:layer.compose,close:layer.dispose,pressure:layer.pressure}
    }})
  for(let round=0;round<8;round++){
    player.show()
    for(let i=0;i<120;i++)clock.pulse(clock.now()+1000/60)
    const layer=layers.at(-1),late=clock.raf
    assert.equal(player.stats().bytes,32)
    assert.equal(layer.stats().bytes,2*wide.width*wide.height*4)
    if(round%2){
      player.pressure()
      assert.equal(player.stats().bytes,0)
      assert.equal(layer.stats().bytes,0)
      assert(player.resumeCache())
    }
    if(round===7)player.dispose()
    else player.hide()
    const prior=screen.submits
    late()
    assert.equal(screen.submits,prior)
    assert.equal(clock.raf,null)
    assert.equal(clock.timer,null)
    assert.equal(player.stats().bytes,0)
    assert(layers.every(layer=>layer.stats().disposed&&layer.stats().bytes===0))
  }
})

test('a generated dynamic page detaches returned subscriptions and ignores late warnings',async t=>{
  const root=mkdtempSync(join(tmpdir(),'mono-dynamic-host-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const app=join(root,'app')
  execFileSync(process.execPath,['tools/dynamic.mjs',app,'zh'])
  const read=name=>readFileSync(join(app,name))
  const asset=name=>({arrayBuffer:()=>Uint8Array.from(read('assets/'+name+'.wasm')).buffer})
  const js=read('pages/index/index.ink').toString().match(/<script setup>(.*?)<\/script>/s)[1]
    .replace(/^import .*$/gm,'').replace('export default {','return {')
  const screen=plane(),clock=new Clock()
  screen.createImageData=(w,h)=>({data:new Uint8ClampedArray(w*h*4)})
  let late,removed=0
  const wx={createCanvasContext:()=>screen,onMemoryWarning(f){late=f;return ()=>removed++}}
  const make=Function('wx','kernel','model','performance','setTimeout','clearTimeout',js)
  const page=make(wx,asset('live'),asset('model'),clock,clock.setTimeout.bind(clock),clock.clearTimeout.bind(clock))
  page.setData=()=>{}
  page.onShow()
  await page.onReady()
  const player=page.player
  for(let round=0;round<3;round++){
    for(let i=0;i<175;i++)clock.wake()
    assert.equal(player.stats().bytes,2965296)
    page.onHide()
    assert.equal(clock.timer,null)
    assert.equal(player.stats().bytes,0)
    page.onShow()
  }
  late()
  assert.equal(player.stats().bytes,0)
  assert(player.resumeCache())
  assert(player.stats().bytes>0)
  page.onUnload();page.onUnload()
  assert.equal(removed,1)
  assert.equal(clock.timer,null)
  assert.equal(player.stats().bytes,0)
  assert.equal(page.player,null)
  player.pressure=assert.fail
  late()
})

test('a masked screen flush is never invoked while running, paused or invalidated',t=>{
  const clock=new Clock(),screen=plane(),denied=[],reasons=[]
  const fail=key=>()=>{denied.push(key);throw Error('forbidden '+key)}
  clock.probeContext=()=>({flush:false,createPattern:false,desynchronized:false})
  screen.flush=fail('flush')
  screen.createPattern=fail('pattern')
  clock.createCanvas=fail('spare')
  let frames=0
  const player=createShowcase(Object.seal(screen),ctx=>{
    assert.equal(ctx,screen)
    frames++
  },{host:clock,onMode:(_,why)=>reasons.push(why)})
  t.after(()=>player.dispose())
  player.show()
  clock.pulse(0)
  player.setPaused(true)
  player.invalidate()
  assert.deepEqual(reasons,['no-flush'])
  assert.equal(frames,3)
  assert.deepEqual(denied,[])
  assert(!clock.raf&&!clock.timer)
})

test('a masked pattern and context options use one argument and a real blit',t=>{
  const clock=new Clock(),screen=plane(),denied=[],calls=[]
  clock.probeContext=()=>({flush:true,createPattern:false,desynchronized:false})
  screen.createPattern=()=>{denied.push('pattern');throw Error('forbidden pattern')}
  clock.createCanvas=()=>{
    const off=plane()
    return {getContext(...args){
      calls.push(args.length)
      if(args.length!==1){denied.push('options');throw Error('forbidden options')}
      return off
    }}
  }
  const player=createShowcase(Object.seal(screen),()=>{},{host:clock})
  t.after(()=>player.dispose())
  player.show()
  for(const at of [0,17]){clock.pulse(at);clock.wake()}
  assert.equal(player.stats().mode,'buffered')
  assert.equal(screen.copies,1)
  assert.equal(screen.submits,1)
  assert.deepEqual(denied,[])
  assert.deepEqual(calls,[1,1])
})

test('a spare with a masked flush cannot reach the queued native flush',t=>{
  const clock=new Clock(),screen=plane()
  let denied=0
  clock.probeContext=ctx=>({flush:ctx===screen})
  clock.createCanvas=()=>{
    const off=plane()
    off.flush=()=>{denied++;throw Error('forbidden spare flush')}
    return {getContext:()=>off}
  }
  const player=createShowcase(screen,()=>{},{host:clock})
  t.after(()=>player.dispose())
  player.show()
  for(const at of [0,17]){clock.pulse(at);if(clock.timer)clock.wake()}
  assert.equal(denied,0)
  assert.equal(player.stats().detail.fallback,'no-offscreen')
  assert.equal(player.stats().bytes,0)
  assert.equal(screen.submits,2)
})

test('a bound spare flush owns the queued submission without replacing the native draw target',t=>{
  const clock=new Clock(),screen=plane(),off=[],drawn=[]
  let raw=0,bound=0
  clock.bindContext=ctx=>ctx===screen?host.bindContext(ctx):{
    ...host.bindContext(ctx),submit(){bound++;return 17}
  }
  clock.createCanvas=()=>{
    const ctx=Object.seal({...plane(),globalAlpha:1,globalCompositeOperation:'source-over',flush(){raw++}})
    off.push(ctx)
    return {getContext:()=>ctx}
  }
  const player=createShowcase(screen,ctx=>drawn.push(ctx),{host:clock})
  t.after(()=>player.dispose())
  player.show()
  for(const at of [0,17]){clock.pulse(at);clock.wake()}
  assert.equal(player.stats().mode,'buffered')
  assert.equal(drawn.length,2)
  for(const [i,ctx] of drawn.entries())assert.equal(ctx,off[i])
  assert.deepEqual([bound,raw,screen.submits],[1,0,1])
})

test('a disabled or throwing bound spare fails over once and a new mount can recover',t=>{
  for(const failure of ['disabled','throws','bind']){
    const clock=new Clock(),screen=plane()
    let raw=0,attempts=0,broken=true
    clock.createCanvas=()=>{
      const ctx=Object.seal({...plane(),globalAlpha:1,globalCompositeOperation:'source-over',flush(){raw++}})
      return {getContext:()=>ctx}
    }
    clock.bindContext=ctx=>{
      const methods=host.bindContext(ctx)
      if(ctx===screen)return methods
      if(broken&&failure==='bind')throw Error('binding lost')
      methods.submit=broken&&failure==='disabled'?null:()=>{
        attempts++
        if(broken)throw Error('lost spare')
      }
      return methods
    }
    const player=createShowcase(screen,()=>{},{host:clock})
    t.after(()=>player.dispose())
    player.show()
    for(const at of [0,17]){clock.pulse(at);if(clock.timer)clock.wake()}
    assert.equal(player.stats().mode,'direct')
    assert.equal(player.stats().detail.fallback,failure==='throws'?'flush-failed':'no-offscreen')
    assert.deepEqual([raw,attempts,screen.submits],failure==='throws'?[0,1,1]:[0,0,2])
    player.hide()
    assert(!clock.raf&&!clock.timer)
    broken=false
    player.show()
    for(const at of [34,51]){clock.pulse(at);clock.wake()}
    assert.equal(player.stats().mode,'buffered')
    assert.deepEqual([raw,attempts,screen.submits],failure==='throws'?[0,2,2]:[0,1,3])
  }
})

test('bound slots sharing one sealed spare still have identical context identity',t=>{
  const clock=new Clock(),screen=plane(),off=Object.seal(plane())
  clock.createCanvas=()=>({getContext:()=>off})
  clock.bindContext=ctx=>({...host.bindContext(ctx),submit:ctx===screen?screen.flush.bind(screen):assert.fail})
  const player=createShowcase(screen,ctx=>assert.equal(ctx,screen),{host:clock})
  t.after(()=>player.dispose())
  player.show()
  clock.pulse(0)
  assert.equal(player.stats().detail.fallback,'shared-context')
  assert.deepEqual([off.submits,screen.submits],[0,1])
})

for(const raw of ['getter','method'])test('a lazy spare binder replaces the native flush '+raw,t=>{
  const clock=new Clock(),screen=plane(),slots=[],drawn=[]
  let denied=0,submits=0,lookups=0
  clock.createCanvas=()=>{
    const ctx={...plane(),globalAlpha:1,globalCompositeOperation:'source-over'}
    if(raw==='getter')Object.defineProperty(ctx,'flush',{get(){denied++;throw Error('blocked')}})
    else ctx.flush=()=>{denied++}
    if(!slots.length)Object.defineProperty(clock,'bindContext',{get(){
      lookups++
      return function(target){
        assert.equal(this,clock)
        return {setTransform:target.setTransform.bind(target),beginPath:target.beginPath.bind(target),
          submit(){submits++}}
      }
    }})
    slots.push(Object.seal(ctx))
    return {getContext:()=>ctx}
  }
  const player=createShowcase(screen,ctx=>drawn.push(ctx),{host:clock})
  t.after(()=>player.dispose())
  player.show()
  for(const at of [0,17]){clock.pulse(at);if(clock.timer)clock.wake()}
  assert.deepEqual([denied,lookups,submits,screen.submits],[0,2,1,1])
  assert.equal(player.stats().mode,'buffered')
  assert.equal(drawn.length,2)
  for(const [i,ctx] of drawn.entries())assert.equal(ctx,slots[i])
})

test('a mixed binding cannot alias slots or mask a page error on fallback',t=>{
  const clock=new Clock(),screen=plane(),shared=plane(),failure=Error('lost page')
  let opened=0
  screen.flush=()=>{throw failure}
  clock.createCanvas=()=>{
    if(++opened===2)clock.bindContext=ctx=>({...host.bindContext(ctx),submit:assert.fail})
    return {getContext:()=>shared}
  }
  const player=createShowcase(screen,ctx=>assert.equal(ctx,screen),{host:clock})
  t.after(()=>player.dispose())
  player.show()
  assert.equal(player.stats().detail.fallback,'no-offscreen')
  assert.throws(()=>clock.pulse(0),error=>error===failure)
  assert.equal(shared.submits,0)
  assert(!clock.raf&&!clock.timer)
})

for(const target of ['page','spare'])test('a legacy veto shields native getters on the '+target,t=>{
  const clock=new Clock(),screen=plane(),reads=[],calls=[]
  const deny=(ctx,key)=>Object.defineProperty(ctx,key,{get(){reads.push(key);throw Error('disabled')}})
  deny(screen,'createPattern')
  if(target==='page')deny(screen,'flush')
  clock.probeContext=ctx=>({flush:ctx===screen&&target!=='page',createPattern:false,desynchronized:false})
  clock.createCanvas=()=>{
    const off=plane()
    deny(off,'flush')
    deny(off,'createPattern')
    return {getContext(...args){calls.push(args);return off}}
  }
  const player=createShowcase(Object.seal(screen),ctx=>assert.equal(ctx,screen),{host:clock})
  t.after(()=>player.dispose())
  player.show()
  clock.pulse(0)
  assert.deepEqual(reads,[])
  assert.deepEqual(calls,target==='page'?[]:[['2d']])
  assert.equal(screen.submits,target==='page'?0:1)
  assert.equal(player.stats().detail.fallback,target==='page'?null:'no-offscreen')
})

test('display binding reads a custom binder once and gives it precedence over the legacy mask',()=>{
  const screen=plane(),methods={submit:null}
  let reads=0
  const owner={
    get bindContext(){
      reads++
      return function(ctx){assert.equal(this,owner);assert.equal(ctx,screen);return methods}
    },
    probeContext:assert.fail
  }
  assert.equal(host.bindDisplay(screen,owner),methods)
  assert.equal(reads,1)
})
