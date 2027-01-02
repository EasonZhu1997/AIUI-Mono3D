// One Ink project, one renderer. This file is build-time only. No CLI, host
// probes, asset IO or Wasm instantiation at library import.
import {randomUUID,createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {selectInkRenderer,inkModelMinimum} from '../lib/ink-renderer.js'
import {misaLight} from '../lib/misa-light.js'
import {bundleModules,checkOfflineScript,fitInkPage} from './bundle.mjs'
import {auditGlb,parseGlb} from './glb-audit.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const read=file=>readFileSync(join(root,file))
const source=file=>read(file).toString('utf8').replaceAll('\r\n','\n')
const output='pages/index/index.ink'
const labels=JSON.parse(source('examples/ink/ui.json'))
const outfits=['original','songfeng','boxing']
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const literal=value=>JSON.stringify(value).replaceAll('<','\\u003c')

function save(target,files){
  mkdirSync(target)
  for(const [file,bytes] of Object.entries(files)){
    const path=join(target,file)
    mkdirSync(dirname(path),{recursive:true})
    writeFileSync(path,bytes,{flag:'wx'})
  }
}

function project(target,options,page,assets,selection,report={}){
  const {scene,lang}=options
  const local=!!(options.local||options.glb)
  const id=randomUUID(),version=JSON.parse(source('package.json')).version
  const name='Mono3D '+scene+' '+lang.toUpperCase()+(local?' Local':'')
  const engine=selection.renderer==='native'||options.ink.includes('-rc.')?'>='+inkModelMinimum:'>=0.20.0'
  const license=source('LICENSE')+'\n'+source('examples/characters/misa-taichi/ASSETS.md')+
    (local?'\nLocal review only. Do not redistribute imported assets.\n':'')
  const files={
    '.aix/agent-id':id+'\n',
    'agent.json':JSON.stringify({id:'develop.rokid.agent.'+id,name,version}),
    'app.json':JSON.stringify({pages:['pages/index/index'],agentName:name,nativeVersion:version,engine}),
    'AGENTS.md':name+' '+version+'\n\nKeep assets and LICENSE together. Run aix check before packing.\n',
    'LICENSE':license,'assets/icon.png':read('assets/brand/mark-128.png'),...assets,
    [output]:fitInkPage(page,scene)
  }
  const script=files[output].match(/<script setup>([\s\S]*?)<\/script>/)[1]
  checkOfflineScript(script,scene,'module',selection.renderer==='native'?[]:['wx','../../assets/misa360.wasm'])
  save(target,files)
  return {scene,engine,local,...selection,...report,assets:Object.fromEntries(Object.entries(assets)
    .map(([name,b])=>[name,{bytes:b.length,sha256:hash(b)}]))}
}

// 0.22 silently chooses the first animation on a typo. Reject missing or
// duplicate names at build time, before creating any output.
export function inkModel(bytes,actions){
  const {info,fail,warn}=auditGlb(bytes)
  const {json,bin}=parseGlb(bytes)
  if(fail.length||!info.triangles||!bin||json.buffers?.length!==1||
     json.buffers[0].byteLength>bin.length||json.bufferViews?.some(v=>
       v.buffer!==0||!(v.byteLength>0)||(v.byteOffset??0)<0||(v.byteOffset??0)+v.byteLength>bin.length))
    throw Error('Unsupported or incomplete Ink GLB '+fail.map(x=>x.id).join(','))
  if(warn.some(x=>['primitive-mode','sparse','joints-1','buffers','image-format'].includes(x.id)))
    throw Error('Unsupported Ink model features '+warn.map(x=>x.id).join(','))
  const names=info.clips.map(x=>x.name)
  if(new Set(names).size!==names.length||names.some(name=>typeof name!=='string'||!name.trim())||
      info.clips.some(c=>!c.channels||Object.keys(c.interpolation).some(k=>!['LINEAR','STEP'].includes(k))))
    throw Error('Invalid Ink animation')
  if(actions&&(!Array.isArray(actions)||!actions.length||new Set(actions).size!==actions.length||
      actions.some(name=>!names.includes(name))))throw Error('Unknown or repeated Ink clip')
  return {clips:actions??names,materials:json.materials??[],warnings:warn.map(w=>w.id)}
}

function bench(target,options,selection){
  const folder='examples/characters/misa-360/'
  const engine=bundleModules(['lib/host-capabilities.js','lib/playback-jobs.js','lib/rg-direct.js',
    folder+'misa.js',folder+'direct.js'])
  const page=source('examples/ink/bench.ink.in').replace('// ENGINE',()=>engine)
    .replace('/* CONFIG */null',()=>literal({ui:labels[options.lang],paused:options.paused}))
  const wasm=read('examples/characters/misa-eye-v3/r2-turn.wasm')
  return project(target,options,page,{'assets/misa360.wasm':wasm},selection,{clips:['Bench','Jog']})
}

function compatibility(target,options,selection){
  const {scene,lang,light,local,spatial,actions,model,paused}=options
  if(spatial||actions||model||options.orbit||(!options.bench&&paused)||options.strictGreen===true)
    throw Error('No matching compatibility project for these options')
  if(options.bench)return bench(target,options,selection)
  const lights=light==='original'?[]:['--light='+light]
  const builder={
    eye:['misa-360','--eye-v3',target,lang,'r2',...lights],
    '360':['misa-360',target,lang,'stock'],
    gym:['gym',target,lang,...lights],
    taichi:['taichi',target,lang],
    dynamic:['dynamic',target,lang]
  }[scene]
  if(!builder||lights.length&&!['gym','eye'].includes(scene))
    throw Error('No matching compatibility project for '+scene)
  const [tool,...args]=builder
  execFileSync(process.execPath,[join(root,'tools',tool+'.mjs'),...args],
    {cwd:root,env:{...process.env,MONO3D_LOCAL_GYM:local||''}})
  const file=join(target,'app.json'),app=JSON.parse(readFileSync(file))
  if(options.ink.includes('-rc.')){
    app.engine='>='+inkModelMinimum
    writeFileSync(file,JSON.stringify(app))
  }
  return {scene,...selection,engine:app.engine}
}

async function nativeProject(target,options,selection){
  const {scene,lang,model,local,actions,light,spatial,paused,bench,strictGreen}=options
  const {nativeLighting}=await import('../lib/native-light.js')
  const assets={},items=[],warnings=[],materials=[]
  const ui=labels[lang]
  let markup='',styles='',animated=false
  if(scene==='geometry'){
    const {buildNativeGeometry}=await import('./native-geometry.mjs')
    const geometry=buildNativeGeometry({fallbackText:ui.alt})
    markup=geometry.markup
    styles=geometry.wxss
    for(const clip of geometry.clips)items.push({clip,src:''})
  }else{
    const models=scene==='gym'&&!model?outfits:[model]
    const gym=JSON.parse(source('examples/characters/misa-gym/ui.json'))[lang]
    for(const outfit of models){
      let bytes,names
      if(scene==='model')bytes=options.glb
      else if(scene==='dynamic')bytes=read('examples/characters/misa-4062/Misa.glb')
      else{
        const {buildNativeMisaGlb}=await import('./native-misa-glb.mjs')
        const result=await buildNativeMisaGlb({scene,model:outfit,bench,local,actions,turn:!bench,light})
        bytes=result.glb
        names=result.clips
      }
      const checked=inkModel(bytes,names??actions)
      const file='assets/'+(models.length>1?outfit:'actor')+'.glb'
      assets[file]=bytes
      materials.push(...checked.materials)
      warnings.push(...checked.warnings)
      animated||=checked.clips.length>0
      for(const clip of checked.clips.length?checked.clips:['']){
        const label=outfit?gym.models[outfits.indexOf(outfit)]+' · '+clip:clip||'Mono3D'
        items.push({src:'/'+file,clip,label})
      }
    }
    // Orbit changes the initial camera on Ink Web. Keep calibrated views
    // and preset turns free of the host's interactive orbit transform.
    markup='<model class="actor" src="{{src}}" width="448" height="294" '+
      (options.orbit?'stagemode="orbit" ':'')+
      (animated?'animation-name="{{clip}}" autoplay="{{playing}}" loop':'')+
      '><text class="alt">{{alt}}</text></model>'
  }
  const lighting=nativeLighting({scene:scene==='dynamic'?'eye':scene,
    light,strictGreen:strictGreen??scene!=='model',materials})
  if(lighting.fallback.length)throw Error('Unsupported native lighting: '+JSON.stringify(lighting.fallback))
  const modules=['lib/ink-renderer.js']
  if(spatial)modules.push('lib/stage-keys.js','lib/ring-input.js','lib/xr-space.js')
  const session=`this.space=createSpaceSession({
      onChange:({active})=>{if(!this.dead)this.setData({spaceLabel:active?ui.exit:ui.enter})},
      onError:()=>{if(!this.dead)this.setData({spaceLabel:ui.denied})}
    })`
  const page=source('examples/ink/player.ink.in')
    .replace('// ENGINE',()=>bundleModules(modules))
    .replace('/* CONFIG */null',()=>literal({items,ui,scene,animated,paused:!animated||paused}))
    .replace('// SPACE',()=>spatial?session:'')
    .replace('<!-- SPACE BUTTON -->',spatial?'<text class="space" bindtap="toggleSpace">{{spaceLabel}}</text>':'')
    .replace('<!-- STAGE -->',()=>markup)
    .replace('/* STYLE */',()=>lighting.wxss+styles)
  return project(target,options,page,assets,selection,{items,warnings,lighting})
}

export async function buildInkProject(directory,input={}){
  if(typeof directory!=='string'||!directory.trim())throw Error('Expected a new Ink project directory')
  const target=resolve(directory)
  const options={scene:'eye',lang:'zh',ink:'0.22.0',light:'original',paused:false,bench:false,...input}
  if(options.forms){
    if(options.scene!=='taichi'||options.actions)throw RangeError('Use forms only with the full Tai Chi catalog')
    options.actions=Array.from({length:24},(_,i)=>'q'+String(i+1).padStart(2,'0'))
  }
  const {scene,lang,ink,light,model,actions,local,bench,renderer,requirements,available}=options
  if(!Object.hasOwn(labels,lang)||!['eye','360','gym','taichi','geometry','dynamic','model'].includes(scene))
    throw RangeError('Unknown Ink scene or language')
  if((!!options.glb)!==(scene==='model')||local&&scene!=='gym'||model&&(scene!=='gym'||!outfits.includes(model))||
      actions&&['geometry','model','dynamic'].includes(scene)||bench&&(scene!=='eye'||actions||light!=='original'))
    throw RangeError('Incompatible Ink project options')
  if(typeof ink!=='string'||!/^\d+\.\d+\.\d+$/.test(ink)&&
      !(/^0\.22\.0-rc\.\d{14}$/.test(ink)&&ink>=inkModelMinimum))
    throw RangeError('Unsupported Ink host target')
  if(ink.startsWith('0.')&&Number(ink.split('.')[1])<20)throw RangeError('Ink 0.20 or later required')
  const mode=misaLight(light)
  const requested=Object.keys(requirements??{}).filter(k=>requirements[k])
  const unsupported=requested.find(k=>!['exactLighting','orbit'].includes(k))
  if(unsupported)throw Error(unsupported+' requires a custom compatibility player, not a standalone project')
  options.orbit=!!(options.orbit||requirements?.orbit)
  if(bench&&options.orbit)throw Error('Orbit changes the benchmark camera')
  const exact=!!(mode&(255|2048))||options.exactLight
  const selection=selectInkRenderer({scene,renderer,ink,available,compatible:!['model','geometry'].includes(scene),
    requirements:{...requirements,exactLighting:!!exact||!!requirements?.exactLighting}})
  if(selection.renderer==='unavailable')throw Error('Ink renderer unavailable: '+selection.reason)
  return selection.renderer==='wasm'?compatibility(target,options,selection):nativeProject(target,options,selection)
}
