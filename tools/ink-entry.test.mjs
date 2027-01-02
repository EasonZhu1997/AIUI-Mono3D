import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {compileFunction} from 'node:vm'
import {openInkScene,openInkStage,openInkPlayback,selectInkRenderer} from 'aiui-mono3d'
import {openInkScene as sceneAPI} from 'aiui-mono3d/scene'
import {openInkStage as stageAPI} from 'aiui-mono3d/stage'
import {buildInkProject,inkModel} from 'aiui-mono3d/ink/build'
import {buildNativeMisaGlb} from 'aiui-mono3d/ink/misa'
import {parseGlb} from './glb-audit.mjs'
import {packInkProject} from './ink-pack.mjs'
import {hurdle} from '../examples/stage-lab/hurdle.js'
import {nativeLighting} from '../lib/native-light.js'
import {Clock} from './playback-fixtures.mjs'
import {transferStage} from './raster-transfer-fixtures.mjs'

function workspace(t){
  const dir=mkdtempSync(join(tmpdir(),'mono3d-entries-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return file=>join(dir,file)
}
const read=(root,file)=>readFileSync(join(root,file))
const page=root=>read(root,'pages/index/index.ink').toString()
const cli=(tool,...args)=>execFileSync(process.execPath,['tools/'+tool+'.mjs',...args],{
  encoding:'utf8',stdio:'pipe',env:{...process.env,MONO3D_LOCAL_GYM:''}})
const nav={versions:{ink:'0.22.1'}}
const descriptor={layers:[{id:'runner',asset:'original',clip:'jog'}],
  triggers:[{key:'ArrowDown',layer:'runner',clip:'jogTurn'}]}

function mount(root,host=nav,setup){
  const clock=new Clock(),ctx=transferStage()
  const scope={navigator:host,performance:clock,console:{log(){},error(){}},wx:{createCanvasContext:()=>{ctx.opens++;return ctx}}}
  scope.WebAssembly={__proto__:WebAssembly,instantiate(...args){ctx.instances++;return WebAssembly.instantiate(...args)}}
  Object.assign(ctx,{instances:0,opens:0,save(){},restore(){},beginPath(){},setTransform(){}})
  for(const key of ['setTimeout','clearTimeout','requestAnimationFrame','cancelAnimationFrame'])
    scope[key]=clock[key].bind(clock)
  setup?.(scope,ctx)
  const script=page(root).match(/<script setup>([\s\S]*?)<\/script>/)[1]
    .replace(/^import (\w+) from '([^']+)'/gm,(_,name,file)=>{
      if(file!=='wx')scope[name]=new Blob([read(root,file.replace('../../',''))])
      return ''
    }).replace('export default {','return {')
  const p=compileFunction(script,Object.keys(scope))(...Object.values(scope))
  p.setData=patch=>Object.assign(p.data,patch)
  p.onLoad?.()
  p.onShow()
  return {p,ctx,key:code=>p.onKeyUp({code,preventDefault(){}}),clock}
}

test('public Scene and Stage dispatch one owner and keep mandatory adapter contracts',()=>{
  assert.equal(sceneAPI,openInkScene)
  assert.equal(stageAPI,openInkStage)
  for(const open of [openInkScene,openInkStage]){
    const events=[],writes=[],options={assets:{original:{src:'/actor.glb',clips:['jog','jogTurn','jogTurnReplay'],
      replays:{jogTurn:'jogTurnReplay'}}},onEvent:e=>events.push(e),
      write:patch=>writes.push(patch),wasm:assert.fail}
    const {decision,player}=open(descriptor,options,nav)
    assert.equal(decision.renderer,'native')
    player.show()
    player.setPaused(true)
    player.onKeyUp({code:'ArrowDown'})
    assert.equal(writes.at(-1).clip,'jogTurn')
    assert(!writes.at(-1).playing)
    assert(player.dispatch('swipe',1))
    assert.equal(writes.at(-1).clip,'jogTurnReplay')
    assert(player.dispatch('voice','jogTurn'))
    assert.equal(writes.at(-1).clip,'jogTurn')
    assert(!player.dispatch('gesture','nod'))
    assert.deepEqual(events.map(e=>[e.type,e.layer,e.source]),['ArrowDown','swipe','voice'].map(s=>['select','runner',s]))
    assert.equal(open(descriptor,{...options,assets:{original:{src:'/a.glb',clips:['jog','jogTurn']}},
      wasm:d=>d.reason},nav).player,'replay')
    player.reject(player.status().generation)
    assert(player.status().failed)
    player.dispose()
    for(const [scene,opts,reason] of [
      [{...descriptor,camera:{mode:'head'}},{},'headTracking'],
      [{...descriptor,camera:{yaw:45}},{},'exactYaw'],
      [descriptor,{light:'enhanced'},'exactLighting'],
      [descriptor,{assets:{}},'asset-unavailable'],
      [descriptor,{plugins:[{}]},'applicationAdapter'],
      [descriptor,{requirements:{seek:true}},'seek']]){
      const result=open(scene,{...options,...opts,wasm:d=>d.reason},nav)
      assert.equal(result.player,reason)
      assert.equal(open(scene,{...options,...opts,renderer:'native'},nav).player,null)
    }
  }
  const scene={layers:[{asset:'a',clip:'b',transform:{x:200}}]}
  assert.equal(openInkStage(scene,{wasm:d=>d.reason},nav).player,'layout')
  assert.equal(selectInkRenderer({ink:'0.22.0',light:'dual'}).renderer,'native')
})

test('public players recheck rendering on show and input without changing adapters',()=>{
  for(const open of [openInkPlayback,openInkScene,openInkStage]){
    const host={...nav,renderingEnabled:true},writes=[]
    const options={
      assets:{original:{src:'/a.glb',clips:['jog','jogTurn','again'],replays:{jogTurn:'again'}}},
      write:p=>writes.push(p),wasm:assert.fail}
    const {player}=open===openInkPlayback?open({...options,items:[{src:'/a.glb',clip:'jog'}]},host):open(descriptor,options,host)
    player.show()
    player.hide()
    host.renderingEnabled=false
    assert.equal(player.show(),false)
    assert.equal(writes.at(-1).playing,false)
    host.renderingEnabled=true
    player.show()
    player.pause()
    host.renderingEnabled=false
    assert.equal(player.pause(false),false)
    assert(!player.status().visible)
    assert(player.status().paused)
    host.renderingEnabled=true
    player.show()
    assert.equal(writes.at(-1).playing,false)
    player.dispose()
  }
})

test('project compiler preserves initial pose, keys and clip catalog or refuses incompatible Stage semantics',async t=>{
  const path=workspace(t)
  await assert.rejects(buildInkProject(path('bad'),{ink:null}),/host target/)
  const result=await buildInkProject(path('ok'),{scene:'gym',descriptor,stage:true})
  assert.deepEqual(result.items.map(i=>i.clip),['jog','jogTurn'])
  const {p,key}=mount(path('ok'))
  key('ArrowUp')
  assert.equal(p.data.clip,'jog')
  key('ArrowDown')
  assert.equal(p.data.clip,'jogTurn')
  p.onUnload()
  for(const scene of [{...descriptor,camera:{mode:'simulate'}},{...descriptor,markers:[{id:'beat',clip:'jog',row:1}]},
    {layers:[{asset:'original',clip:'jog'},{asset:'boxing',clip:'jog'}]}])
    await assert.rejects(buildInkProject(path('bad'),{scene:'gym',descriptor:scene,stage:true}),/original Scene or Stage/)
  assert(!existsSync(path('bad')))
})

test('ordinary Tai Chi replay restarts and resumes a paused form',async t=>{
  const dir=workspace(t)('forms')
  await buildInkProject(dir,{scene:'taichi',forms:true,paused:true})
  const {p,key,clock}=mount(dir)
  assert.equal(p.data.playing,false)
  const clip=p.data.clip
  key('KeyR');key('KeyR')
  assert.equal(p.data.clip,clip+'Replay')
  assert(p.data.playing)
  clock.pulse(17)
  key('Enter')
  assert(!p.data.playing)
  p.replay()
  assert(p.data.playing)
  assert.equal(p.data.clip,clip)
  p.onUnload()
})

test('descriptor replay aliases retrigger the same form, keep pause and leave unbound arrows alone',async t=>{
  const path=workspace(t)
  const form={layers:[{id:'a',asset:'taichi',clip:'q01'}],triggers:[{key:'Enter',layer:'a',clip:'q01'}]}
  for(const paused of [false,true]){
    const dir=path(String(paused))
    const built=await buildInkProject(dir,{scene:'taichi',descriptor:form,stage:true,paused})
    assert.equal(built.items[0].replay,'q01Replay')
    const {p,clock}=mount(dir)
    let used=0
    for(const code of ['Enter','Enter','KeyR','ArrowUp','KeyR']){
      const before=p.data.clip
      p.onKeyUp({code,preventDefault(){used++}})
      assert.equal(p.data.clip,code==='ArrowUp'?before:before==='q01'?'q01Replay':'q01')
      assert.equal(p.data.playing,!paused)
      clock.pulse(clock.now()+17)
    }
    assert.equal(used,4)
    for(const code of ['Enter','KeyR'])for(const count of [2,3]){
      const before=p.data.clip,generation=p.player.status().generation
      for(let i=0;i<count;i++)p.onKeyUp({code,preventDefault(){used++}})
      assert.equal(p.data.clip,before==='q01'?'q01Replay':'q01')
      assert.equal(p.player.status().generation,generation+1)
      assert.equal(p.data.playing,!paused)
      clock.pulse(clock.now()+17)
    }
    p.onKeyUp({code:'Enter',preventDefault(){}})
    p.onHide()
    assert.equal(clock.raf,null)
    p.onUnload()
    const catalog={src:'/actor.glb',...inkModel(read(dir,'assets/actor.glb'))}
    const writes=[]
    const {player}=openInkStage(form,{assets:{taichi:catalog},write:w=>writes.push(w),paused},nav)
    player.show()
    assert(player.dispatch('gesture','nod'))
    assert.equal(writes.at(-1).clip,'q01Replay')
    assert.equal(writes.at(-1).playing,!paused)
    assert(player.dispatch('voice','q01'))
    assert.equal(writes.at(-1).clip,'q01')
    player.dispose()
  }
  const other=path('other')
  await buildInkProject(other,{scene:'taichi',descriptor:{...form,triggers:[
    ...form.triggers,{key:'ArrowDown',layer:'a',clip:'q02'}]},stage:true,paused:true})
  const {p,key,clock}=mount(other)
  key('Enter');key('Enter');key('ArrowDown')
  assert.equal(p.data.clip,'q02')
  assert(!p.data.playing)
  assert.equal(clock.raf,null)
  key('KeyR');key('KeyR')
  assert.equal(p.data.clip,'q02Replay')
  p.onUnload()
  assert.equal(clock.raf,null)
  const glb=readFileSync('examples/characters/misa-360/Misa.glb')
  const model={layers:[{asset:'model',clip:'Hello'}],triggers:[{key:'Enter',clip:'Hello'}]}
  await assert.rejects(buildInkProject(path('bad'),{scene:'model',glb,descriptor:model}),/replay alias/)
  await assert.rejects(buildInkProject(path('bad'),{still:true,ink:'0.21.1'}),/Eye pose/)
  await assert.rejects(buildInkProject(path('bad'),{still:true,actions:['Jog'],ink:'0.21.1'}),/compatibility/)
  assert(!existsSync(path('bad')))
})

test('multi-outfit Gym shares sample buffers, switches visibility and never changes model URL',async t=>{
  const path=workspace(t),dir=path('gym')
  const result=await buildInkProject(dir,{scene:'gym'})
  assert.equal(result.items.length,24)
  assert.deepEqual([...new Set(result.items.map(i=>i.src))],['/assets/actor.glb'])
  const {json:g}=parseGlb(read(dir,'assets/actor.glb'))
  assert.equal(g.skins.length,3)
  assert.equal(g.animations.length,24)
  for(let i=0;i<8;i++){
    for(const offset of [8,16])assert.deepEqual(g.animations[i].samplers.slice(0,-3),g.animations[i+offset].samplers.slice(0,-3))
  }
  const {p,key}=mount(dir)
  key('Enter')
  for(const {clip,src} of result.items){
    assert.equal(p.data.clip,clip)
    assert.equal(p.data.src,src)
    assert(!p.data.playing)
    key('ArrowDown')
  }
  p.onUnload()
  writeFileSync(join(dir,'assets/second.wasm'),'unexpected')
  assert.throws(()=>packInkProject(dir,result.engine),/single Ink renderer/)
})

test('mesh geometry reports actual model and GLB, exporter refuses unrepresented appearance options',async t=>{
  const path=workspace(t)
  const result=await buildInkProject(path('stage'),{scene:'geometry',layers:hurdle().map(mesh=>({mesh}))})
  assert.equal(result.component,'model')
  assert.equal(result.items[0].src,'/assets/geometry.glb')
  assert.match(page(path('stage')),/<model [^>]*src="\/assets\/geometry.glb"/)
  assert.equal(mount(path('stage')).p.data.src,result.items[0].src)
  for(const opt of [{light:'bogus'},{light:'dual'},{model:'boxing'},{scene:'taichi',model:'original'}])
    assert.throws(()=>buildNativeMisaGlb(opt),/options/)
})

test('old profiles retain exact controls, explicit previews never mix renderers',t=>{
  const path=workspace(t)
  cli('misa-360','--eye-v3',path('r2'),'zh','r2','--renderer=auto')
  assert.match(page(path('r2')),/yaw\*Math.PI/)
  assert.throws(()=>cli('misa-360','--eye-v3',path('bad'),'zh','timed','--renderer=native'),/courseClock/)
  assert(!existsSync(path('bad')))
  const light=cli('misa-360','--eye-v3',path('light'),'zh','--renderer=auto','--light=enhanced')
  assert.match(light,/exactLighting/)
  assert.match(page(path('light')),/misa360\.wasm/)
  cli('taichi',path('tc'),'en','--renderer=auto','--host=0.21.1')
  assert.match(page(path('tc')),/taichi.wasm/)
  cli('dynamic',path('live'),'fr','--renderer=native')
  assert.match(page(path('live')),/<model /)
  assert.doesNotMatch(page(path('live')),/WebAssembly|\.wasm/)
  assert.throws(()=>cli('distribute',path('no'),'all','--renderer=native','--identity-from','old.json'),/releaseIdentity/)
  assert(!existsSync(path('no')))
})

for(const renderer of ['native','wasm'])test(renderer+' Bench starts side-on, pause intent survives hide, late input and return',async t=>{
  const path=workspace(t)
  for(const paused of [false,true]){
    const dir=path(String(paused))
    await buildInkProject(dir,{renderer,bench:true,paused})
    const {p,key,clock}=mount(dir)
    await p.onReady?.()
    assert.equal(p.data.playing,!paused)
    if(renderer==='native'){
      const {json:g}=parseGlb(read(dir,'assets/actor.glb'))
      assert(Math.abs(g.nodes.find(n=>n.name==='Turn').rotation[1]-Math.SQRT1_2)<1e-6)
    }else assert.match(page(dir),/90\+24\*Math.min/)
    p.onHide();p.onHide()
    key('Enter')
    assert(!p.data.playing)
    assert.equal(clock.raf,null)
    p.onShow();p.onShow()
    assert.equal(p.data.playing,!paused)
    key('Enter')
    assert.equal(p.data.playing,paused)
    p.onUnload()
    assert.equal(clock.raf,null)
  }
})

test('host rendering veto prevents compatibility context creation, uploads and frame requests',async t=>{
  const path=workspace(t)
  for(const [key,options] of Object.entries({
    bench:{bench:true},'360':{scene:'360'},eye:{},gym:{scene:'gym'},taichi:{scene:'taichi'},dynamic:{scene:'dynamic'}
  })){
    const dir=path(key)
    await buildInkProject(dir,{renderer:'wasm',...options})
    const {p,clock,ctx}=mount(dir,{...nav,renderingEnabled:false})
    await p.onReady()
    p.onHide()
    p.onShow()
    assert.equal(clock.timer,null,key)
    assert.equal(clock.raf,null,key)
    clock.advance(300)
    for(let i=1;i<=3;i++)clock.pulse(300+i*50)
    p.onUnload()
    assert.deepEqual([ctx.opens,ctx.traffic.puts,ctx.traffic.flushes,clock.timer,clock.raf],[0,0,0,null,null],key)
    if(['bench','360'].includes(key)){
      const control=mount(dir,{...nav,renderingEnabled:true})
      await control.p.onReady()
      for(let i=1;i<=3;i++){
        control.clock.advance(i*50)
        control.clock.pulse(i*50)
      }
      assert(control.ctx.traffic.puts>0&&control.ctx.traffic.flushes>0,key+' '+JSON.stringify(control.ctx.traffic))
      control.p.onUnload()
    }
  }
})

test('revocation during load, delayed start and playback retires outstanding host work',async t=>{
  const path=workspace(t)
  for(const key of ['bench','360','timed']){
    const dir=path(key)
    if(key==='timed')cli('misa-360','--eye-v3',dir,'zh','timed')
    else await buildInkProject(dir,key==='bench'?{bench:true,renderer:'wasm'}:{scene:key,ink:'0.21.1'})
    const host={...nav,renderingEnabled:true}
    const {p,clock,ctx}=mount(dir,host)
    const ready=p.onReady()
    host.renderingEnabled=false
    await ready
    await new Promise(resolve=>setImmediate(resolve))
    clock.advance(200)
    clock.pulse(210)
    assert.deepEqual([ctx.instances,ctx.opens,clock.timer,clock.raf],[0,0,null,null],key)
    host.renderingEnabled=true
    p.onShow()
    clock.advance(370)
    for(let i=0;i<100&&!ctx.opens;i++)await new Promise(resolve=>setTimeout(resolve,2))
    for(let i=1;i<=3;i++){clock.advance(370+i*40);clock.pulse(370+i*40)}
    const before=ctx.traffic.flushes
    assert(before>0,key)
    host.renderingEnabled=false
    for(let i=1;i<=3;i++){clock.advance(490+i*40);clock.pulse(490+i*40)}
    assert.deepEqual([ctx.traffic.flushes,clock.timer,clock.raf],[before,null,null],key)
    p.onShow()
    host.renderingEnabled=true
    p.onShow()
    for(let i=1;i<=3;i++){clock.advance(610+i*40);clock.pulse(610+i*40)}
    assert(ctx.traffic.flushes>before,key)
    assert.equal(ctx.instances,1,key)
    p.onUnload()
    if(key==='timed'){
      const late=mount(dir,host)
      host.renderingEnabled=false
      late.p.onReady()
      late.clock.advance(240)
      assert.deepEqual([late.ctx.instances,late.clock.timer,late.clock.raf],[0,null,null])
      late.p.onUnload()
    }
  }
  const dir=path('native')
  await buildInkProject(dir,{scene:'360'})
  const host={...nav,renderingEnabled:false}
  const {p}=mount(dir,host)
  assert(!p.data.mounted&&!p.data.playing)
  host.renderingEnabled=true
  p.onShow()
  assert(p.data.playing)
  p.onHide()
  host.renderingEnabled=false
  p.onShow()
  assert(!p.data.playing)
  host.renderingEnabled=true
  p.onShow()
  assert(p.data.playing)
  p.toggle()
  p.onHide()
  p.onShow()
  assert(!p.data.playing)
  p.onUnload()
})

test('3DoF retires timers, display jobs and simulated sensors before refocus or redraw',async t=>{
  const dir=workspace(t)('spatial')
  cli('dynamic','--spatial',dir,'en')
  for(const mode of ['timer','display','throw']){
    const host={...nav,renderingEnabled:true}
    let starts=0,stops=0,focus
    const {p,ctx,clock}=mount(dir,host,(scope,ctx)=>{
      Object.assign(ctx,{translate(){},scale(){},drawImage(){},rotate(){}})
      scope.Canvas=class{getContext(){return transferStage()}}
      scope.wx.onFocusChange=fn=>{focus=fn;return ()=>{focus=null}}
      scope.AbsoluteOrientationSensor=class{
        addEventListener(){}
        removeEventListener(){}
        start(){starts++}
        stop(){stops++}
      }
      if(mode==='timer')scope.requestAnimationFrame=scope.cancelAnimationFrame=undefined
      if(mode==='throw')scope.requestAnimationFrame=()=>{throw Error('no display')}
    })
    const tick=base=>{for(let i=0;i<3;i++){clock.advance(base+i*40);clock.pulse(base+i*40)}}
    await p.onReady()
    tick(0)
    const first=ctx.traffic.flushes
    assert(first>1,mode)
    host.renderingEnabled=false
    tick(120);tick(240)
    assert.deepEqual([ctx.traffic.flushes,clock.raf,clock.timer,starts,stops],[first,null,null,1,1],mode)
    host.renderingEnabled=true
    p.onShow()
    tick(360)
    const resumed=ctx.traffic.flushes
    assert(resumed>first,mode)
    focus(false)
    host.renderingEnabled=false
    focus(true)
    tick(480)
    assert.deepEqual([ctx.traffic.flushes,clock.raf,clock.timer,starts,stops],[resumed,null,null,2,2],mode)
    host.renderingEnabled=true
    p.onShow();p.onShow()
    tick(600)
    assert(ctx.traffic.flushes>resumed,mode)
    p.onUnload()
    assert.deepEqual([starts,stops,focus],[3,3,null])
  }
})

test('suspended input cannot resume or redraw paused pages until a permitted show',async t=>{
  const path=workspace(t)
  for(const name of ['bench','360','timed','native']){
    const dir=path(name),host={...nav,renderingEnabled:true}
    if(name==='timed')cli('misa-360','--eye-v3',dir,'zh','timed')
    else await buildInkProject(dir,name==='native'?{scene:'360'}:
      name==='bench'?{bench:true,renderer:'wasm'}:{scene:'360',renderer:'wasm'})
    const {p,key,clock,ctx}=mount(dir,host)
    await p.onReady?.()
    const native=name==='native',pause=name==='bench'||native?'Enter':'KeyP'
    for(let i=0;!native&&!ctx.opens&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,2))
    clock.advance(200)
    clock.pulse(210)
    key(pause)
    const paused=()=>native?p.player.status().paused:name==='bench'?!p.intent:p.paused
    assert(paused(),name)
    const before=[ctx.traffic.puts,ctx.traffic.flushes,p.data.clip]
    host.renderingEnabled=false
    key('ArrowDown')
    key(pause)
    if(native){p.toggle();p.replay()}
    clock.advance(310)
    clock.pulse(320)
    assert(paused(),name)
    assert.deepEqual([ctx.traffic.puts,ctx.traffic.flushes,p.data.clip],before,name)
    assert.deepEqual([clock.timer,clock.raf],[null,null],name)
    host.renderingEnabled=true
    p.onShow()
    assert(paused(),name)
    key(pause)
    assert(!paused(),name)
    p.onUnload()
  }
})

test('revoking an outstanding Cube or Gym load suppresses the first upload and permits one restart',async t=>{
  const path=workspace(t)
  cli('create-starters',path('start'),'zh','--projects')
  {
    const host={...nav,renderingEnabled:true}
    const {p,ctx}=mount(path('start/projects/cube'),host,scope=>{
      const instantiate=scope.WebAssembly.instantiate
      scope.WebAssembly.instantiate=(...args)=>{
        const result=instantiate(...args)
        host.renderingEnabled=false
        scope.WebAssembly.instantiate=instantiate
        return result
      }
    })
    await p.onReady()
    assert.deepEqual([ctx.instances,ctx.traffic.flushes],[1,0])
    assert(!p.player)
    host.renderingEnabled=true
    p.onShow();p.onShow()
    for(let i=0;!p.player&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,2))
    assert(p.player)
    assert.equal(ctx.instances,2)
    p.onUnload()
  }
  for(const name of ['cube','gym']){
    const dir=path('start/projects/'+name),host={...nav,renderingEnabled:true}
    const {p,key,clock,ctx}=mount(dir,host)
    const pending=p.onReady()
    host.renderingEnabled=false
    await pending
    clock.advance(200)
    clock.pulse(210)
    assert.deepEqual([ctx.traffic.puts,ctx.traffic.flushes,clock.timer,clock.raf],[0,0,null,null],name)
    assert.equal(ctx.instances,0,name)
    if(name==='cube')assert.equal(ctx.opens,0)
    host.renderingEnabled=true
    await p.onShow()
    for(let i=0;i<100&&!ctx.traffic.flushes;i++){
      await new Promise(resolve=>setTimeout(resolve,2))
      clock.advance(220+i*20)
      clock.pulse(230+i*20)
    }
    assert(ctx.traffic.flushes>0,name+' '+JSON.stringify(p.data))
    assert.equal(ctx.opens,1,name)
    const pause=name==='cube'?'Enter':'KeyP'
    key(pause)
    const before=ctx.traffic.puts
    host.renderingEnabled=false
    key(pause)
    key('KeyR')
    if(p.dispatch)assert.equal(p.dispatch('voice','model'),false)
    assert.equal(ctx.traffic.puts,before,name)
    host.renderingEnabled=true
    await p.onShow()
    assert(name==='cube'?p.paused:p.gym.status().paused,name)
    assert.equal(ctx.opens,1,name)
    p.onUnload()
  }
})

test('legacy demos and starters honor the same disabled host before opening a Canvas',async t=>{
  const path=workspace(t)
  cli('misa-360','--eye-v3',path('timed'),'zh','timed','--renderer=auto')
  cli('live-mesh',path('live'),'en')
  cli('showcase',path('showcase'),'zh')
  cli('create-starters',path('start'),'zh','--projects')
  for(const name of ['timed','live','showcase','start/projects/cube','start/projects/static','start/projects/gym']){
    const {p,clock,ctx}=mount(path(name),{...nav,renderingEnabled:false})
    await p.onReady()
    assert.deepEqual([clock.timer,clock.raf,ctx.opens],[null,null,0],name)
    p.onUnload()
  }
})

test('legacy engine ranges cannot target prerelease hosts',async t=>{
  const path=workspace(t),ink='0.22.0-rc.20261226144220'
  for(const [name,...args] of [['misa-360',path('bad'),'zh','--pack'],['distribute',path('bad'),'all','--no-preview'],
    ['create-starters',path('bad'),'zh','--projects'],['gym',path('bad'),'zh']]){
    assert.throws(()=>cli(name,...args,'--renderer=wasm','--host='+ink),/stable Ink/)
    assert(!existsSync(path('bad')))
  }
  for(const renderer of ['wasm','native']){
    const built=await buildInkProject(path(renderer),{scene:'360',renderer,ink})
    assert.equal(built.engine,'>='+ink)
    assert.equal(JSON.parse(read(path(renderer),'app.json')).engine,'>='+ink)
  }
})

test('Gym includes only requested outfits and adds the cord only for rope',async t=>{
  const path=workspace(t)
  for(const model of [undefined,'original','songfeng','boxing']){
    for(const action of ['jog','rope']){
      const dir=path((model??'all')+action)
      const built=await buildInkProject(dir,{scene:'gym',model,actions:[action]})
      const {json}=parseGlb(read(dir,'assets/actor.glb'))
      const count=model?1:3
      assert.equal(json.skins.length,count)
      assert.equal(json.meshes.length,count+Number(action==='rope'))
      assert.equal(built.items.length,count*2)
      assert(built.items.every(i=>i.clip.includes(action)))
    }
  }
})

test('Honey alpha is rejected at direct import, descriptor, catalog and final packaging boundaries',async t=>{
  const path=workspace(t),file='examples/characters/monkey-v3/Honey.glb'
  const glb=readFileSync(file),{materials}=parseGlb(glb).json
  assert(materials.some(m=>m.alphaMode==='MASK'))
  const scene={layers:[{asset:'model',clip:'KneeLift'}]}
  for(const descriptor of [undefined,scene])await assert.rejects(
    buildInkProject(path('bad'),{scene:'model',glb,descriptor,stage:!!descriptor}),/OPAQUE[\s\S]*hyper3d.*--preset character --renderer wasm --clip 0/)
  assert.throws(()=>cli('ink',path('bad'),'model','--glb='+file,'--pack'),/OPAQUE[\s\S]*hyper3d.*--preset character --renderer wasm --clip 0/)
  assert(!existsSync(path('bad'))&&!existsSync(path('bad.aix')))
  for(const list of [materials,[{alphaMode:'BLEND'}]]){
    assert(nativeLighting({materials:list}).blocked)
    assert.equal(openInkPlayback({items:[{src:'/actor.glb',clip:'KneeLift',materials:list}],write:assert.fail},nav).player,null)
    assert.equal(selectInkRenderer({scene:'model',ink:'0.22.0',materials:list}).reason,'material')
    const assets={model:{src:'/actor.glb',clips:['KneeLift'],materials:list}}
    for(const open of [openInkScene,openInkStage])
      assert.equal(open(scene,{assets,write:assert.fail,renderer:'native'},nav).player,null)
  }
  const dir=path('valid')
  const built=await buildInkProject(dir,{scene:'eye',actions:['Jog']})
  writeFileSync(join(dir,'.aix/agent-id'),'wrong')
  assert.throws(()=>packInkProject(dir,built.engine),/identity mismatch/)
  writeFileSync(join(dir,'assets/actor.glb'),glb)
  assert.throws(()=>packInkProject(dir,built.engine),/OPAQUE/)
  assert(!existsSync(dir+'.aix'))
})
