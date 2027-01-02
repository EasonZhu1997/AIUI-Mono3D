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
import {buildInkProject} from 'aiui-mono3d/ink/build'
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

function mount(root,host=nav){
  const clock=new Clock(),ctx=transferStage()
  const scope={navigator:host,performance:clock,console:{log(){}},wx:{createCanvasContext:()=>{ctx.opens++;return ctx}}}
  Object.assign(ctx,{opens:0,save(){},restore(){},beginPath(){},setTransform(){}})
  for(const key of ['setTimeout','clearTimeout','requestAnimationFrame','cancelAnimationFrame'])
    scope[key]=clock[key].bind(clock)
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
    const writes=[],options={assets:{original:{src:'/actor.glb',clips:['jog','jogTurn']}},
      write:patch=>writes.push(patch),wasm:assert.fail}
    const {decision,player}=open(descriptor,options,nav)
    assert.equal(decision.renderer,'native')
    player.show()
    player.setPaused(true)
    player.onKeyUp({code:'ArrowDown'})
    assert.equal(writes.at(-1).clip,'jogTurn')
    assert(!writes.at(-1).playing)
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
