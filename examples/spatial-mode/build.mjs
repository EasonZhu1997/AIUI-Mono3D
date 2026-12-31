// Opt-in AIX project: the stock 2x cube, optionally placed in an AIUI 0.22
// spatial session. Offline build, no network. Usage:
//   node examples/spatial-mode/build.mjs <new directory> [zh|en]
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {bundleModules,fitInkPage,checkOfflineScript} from '../../tools/bundle.mjs'

export const locales={
  zh:{loading:'载入中',failed:'载入失败',hint:'滑动切换头动 · 握拳退出空间',enter:'进入空间',exit:'退出空间',
    animOn:'转动：开',animOff:'转动：关',headOn:'头动：开',headOff:'头动：关',xrFailed:'空间模式不可用：',exitFailed:'退出空间失败：',
    names:{fixed:'立方体 · 固定',head:'立方体 · 头动重绘',space:'立方体 · 空间'},
    modes:{fixed:'普通页面',head:'3DoF',space:'系统校正'}},
  en:{loading:'Loading',failed:'Load failed',hint:'Swipe: head view · Fist: leave space',enter:'Enter space',exit:'Exit space',
    animOn:'Spin: on',animOff:'Spin: off',headOn:'Head: on',headOff:'Head: off',xrFailed:'Space unavailable: ',exitFailed:'Exit failed: ',
    names:{fixed:'Cube · fixed',head:'Cube · head redraw',space:'Cube · space'},
    modes:{fixed:'page',head:'3DoF',space:'system'}}
}
export const modules=['lib/matrix.js','lib/mono3d.js','examples/cube.js','lib/orientation.js','lib/camera.js',
  'lib/stage-keys.js','lib/input.js','lib/host-capabilities.js','lib/ring-input.js','lib/xr-space.js']
const root=new URL('../../',import.meta.url)
const read=p=>readFileSync(new URL(p,root))
const text=p=>read(p).toString('utf8').replaceAll('\r\n','\n')

// Optional build-time defaults for device tests, where a launcher start has no
// query string: {probe:'1', fps:'15', hold:'0', anim:'0', view:'head'}. Same keys as the
// page's query options. Empty by default, so the shipped page is unchanged.
const defaultKeys={probe:/^1$/,fps:/^\d{1,2}$/,hold:/^[01]$/,anim:/^[01]$/,view:/^head$/}
export function spacePage(lang,defaults={}){
  for(const [key,value] of Object.entries(defaults))
    if(!Object.hasOwn(defaultKeys,key)||!defaultKeys[key].test(String(value)))throw RangeError('Invalid page default '+key)
  if(!Object.hasOwn(locales,lang))throw Error('lang must be zh or en')
  const license=text('LICENSE')
  const engine=bundleModules(modules)
  const page=text('examples/spatial-mode/spatial.ink.in').replace('// ENGINE',()=>'/*\n'+license+'*/\n'+engine)
    .replace('/* LOCALE */null',()=>JSON.stringify(locales[lang]))
    .replace('/* DEFAULTS */{}',()=>JSON.stringify(Object.fromEntries(Object.entries(defaults).map(([k,v])=>[k,String(v)]))))
  const fitted=fitInkPage(page,'spatial-mode')
  const script=fitted.match(/<script setup>([\s\S]*?)<\/script>/)[1]
  // import wx / wasm are Ink module imports, the only two allowed.
  checkOfflineScript(script,'spatial-mode','module',['wx','../../assets/mono3d.wasm'])
  return fitted
}

export function projectFiles(lang,id='develop.rokid.agent.'+randomUUID(),defaults={},label=''){
  const name=('Mono3D Space '+lang.toUpperCase()+(label?' '+label:'')).slice(0,40),version='0.1.0'
  return {
    'assets/mono3d.wasm':read('assets/mono3d.wasm'),
    'LICENSE':text('LICENSE'),
    'pages/index/index.ink':spacePage(lang,defaults),
    'agent.json':JSON.stringify({id,name,version}),
    // The page probes navigator.xr and the hook onRingEvent is simply never
    // called on an older host, so the project keeps the 0.20 floor.
    'app.json':JSON.stringify({pages:['pages/index/index'],agentName:name,nativeVersion:version,engine:'>=0.20.0'})
  }
}

export function build(dir,lang,defaults={},label=''){
  mkdirSync(dir)
  for(const [path,bytes] of Object.entries(projectFiles(lang,undefined,defaults,label))){
    const full=join(dir,path)
    mkdirSync(join(full,'..'),{recursive:true})
    writeFileSync(full,bytes,{flag:'wx'})
  }
}

const entry=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(entry===import.meta.url){
  const [dir,lang='zh',...extra]=process.argv.slice(2)
  const flags={'--probe':{probe:1},'--no-hold':{hold:0},'--still':{anim:0},'--head':{view:'head'}}
  const defaults={}
  let label=''
  for(const flag of extra){
    const fps=/^--fps=(\d{1,2})$/.exec(flag)
    if(fps)Object.assign(defaults,{fps:fps[1]})
    else if(Object.hasOwn(flags,flag))Object.assign(defaults,flags[flag])
    else if(flag.startsWith('--label='))label=flag.slice(8)
    else throw Error('node examples/spatial-mode/build.mjs <new directory> [zh|en] [--probe] [--no-hold] [--still] [--head] [--fps=N] [--label=TEXT]')
  }
  if(!dir?.trim())throw Error('node examples/spatial-mode/build.mjs <new directory> [zh|en] [--probe] [--no-hold] [--still] [--head] [--fps=N] [--label=TEXT]')
  build(dir,lang,defaults,label)
}
