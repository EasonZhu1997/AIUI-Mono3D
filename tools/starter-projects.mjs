// Optional public Ink projects. Keep the installed skill and the canonical
// browser pages independent of the native CLI.
import {randomUUID} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {bundleModules,checkOfflineScript,fitInkPage} from './bundle.mjs'
import {cubeModules} from '../examples/cube-lab/build.mjs'
import {gymProject} from '../examples/characters/misa-gym/generate.mjs'

const read=file=>readFileSync(new URL('../'+file,import.meta.url))
const {version}=JSON.parse(read('package.json'))
export const runnerModules=Object.freeze(['skills/aiui-mono3d/assets/mono3d-runner.js'])
const sources={static:[...runnerModules,'lib/host-capabilities.js'],cube:cubeModules}

export function starterInk(kind,{forProbe=false}={}){
  if(!Object.hasOwn(sources,kind))throw Error('Unknown Ink starter: '+kind)
  const file='tools/starters/'+kind+'.ink.in',template=read(file).toString()
  const scripts=[...template.matchAll(/<script setup>([\s\S]*?)<\/script>/g)]
  if(scripts.length!==1||scripts[0][1].split('// ENGINE').length!==2)
    throw Error(file+': expected one setup script with one // ENGINE marker')
  const setup=scripts[0][1].replace('// ENGINE',()=>bundleModules([...sources[kind],'lib/ink-gate.js']))
  if(/<\/script/i.test(setup))throw Error(file+': invalid embedded script')
  checkOfflineScript(setup,file,'module',kind==='cube'?['wx','../../assets/mono3d.wasm']:['wx'])
  const page=template.replace(scripts[0][1],()=>setup)
  // Probe insertion matches exact source lines. Its final output has a
  // separate, stricter check which also forbids external asset imports.
  return forProbe?page:fitInkPage(page,file)
}

export function createProjects(root,lang='zh'){
  const pages=Object.keys(sources).map(kind=>[kind,starterInk(kind)])
  mkdirSync(root)
  for(const [kind,page] of pages){
    const target=join(root,kind),id=randomUUID()
    const name=kind==='cube'?'Mono3D Cube':'Mono3D Misa'
    for(const dir of ['.aix','assets','pages/index'])mkdirSync(join(target,dir),{recursive:true})
    const write=(file,data)=>writeFileSync(join(target,file),data,{flag:'wx'})
    write('.aix/agent-id',id+'\n')
    write('agent.json',JSON.stringify({id:'develop.rokid.agent.'+id,name,version}))
    write('app.json',JSON.stringify({pages:['pages/index/index'],agentName:name,
      nativeVersion:version,engine:'>=0.20.0'}))
    write('LICENSE',read('LICENSE'))
    write('assets/icon.png',read('assets/brand/mark-128.png'))
    if(kind==='cube')write('assets/mono3d.wasm',read('assets/mono3d.wasm'))
    write('pages/index/index.ink',page)
  }
  gymProject(join(root,'gym'),lang)
}

// Keep the original Canvas drawing, head-controlled cube and checkpoint
// player in createProjects. These three are independent 0.22 examples.
export async function createInkStarters(root,lang='zh',target={}){
  const {targetRenderer}=await import('./ink-target.mjs')
  const decision=targetRenderer({...target,scene:'model'})
  if(decision.renderer==='wasm'){
    createProjects(root,lang)
    return decision
  }
  const {buildInkProject}=await import('./ink-project.mjs')
  mkdirSync(root)
  for(const [kind,options] of Object.entries({
    static:{scene:'eye',actions:['Jog'],still:true},
    cube:{scene:'geometry',shape:{type:'box',width:.48,height:.48,depth:.48,tilt:-22,yaw:35}},
    gym:{scene:'gym'}
  }))await buildInkProject(join(root,kind),{...options,lang,ink:target.ink??'0.22.0',renderer:'native'})
  return decision
}
