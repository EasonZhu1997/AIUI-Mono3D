import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {targetArgs,targetRenderer} from './ink-target.mjs'
import {languages} from './profiles.mjs'

const controls={eye:'exactYaw','360':'exactYaw',gym:'headTracking',taichi:'seek',
  dynamic:'crossFade',spatial:'headTracking',trajectory:'courseClock',
  motion:'rowPlayback',live:'courseClock',showcase:'canvasSubmission'}

// Called before opening any assets. Passing a profile, trace or other legacy
// option is a request for that exact implementation even on a new host.
export async function routeDemo(kind,args){
  const {target,rest,preview,pack}=targetArgs(args)
  const explicit=rest.length!==args.length
  const scene=kind==='motion'?'dynamic':kind
  const lights=rest.filter(a=>a.startsWith('--light='))
  const positional=rest.filter(a=>!a.startsWith('--'))
  const [dir,lang]=positional
  const batch=kind==='motion'||kind==='dynamic'&&!lang
  const simple=['eye','360','taichi','gym','dynamic','motion'].includes(kind)&&
    positional.length<=(kind==='motion'?1:2)&&rest.length===positional.length+lights.length&&lights.length<=1
  const constraint=kind==='eye'&&['timed','adaptive','performance'].includes(positional[2])?'courseClock':controls[kind]
  const requirements=preview&&simple?{}:{[constraint]:true}
  const light=lights[0]?.slice(8)??'original'
  const selection=targetRenderer({...target,scene,light,requirements})
  if(selection.renderer==='wasm'){
    if(explicit&&simple&&kind==='eye'&&lights.length&&dir)
      rest.splice(0,rest.length,dir,lang??'zh','r2',...lights)
    if(pack&&(!dir||batch||['live','showcase','trajectory','spatial'].includes(kind)&&!lang))
      throw Error('Select one compatibility project with a language before packing')
    if(pack){
      const prefix=kind==='eye'?['--eye-v3']:['trajectory','spatial'].includes(kind)?['--'+kind]:[]
      execFileSync(process.execPath,[process.argv[1],...prefix,...rest])
      const {packInkProject}=await import('./ink-pack.mjs')
      const result=packInkProject(dir,'>=0.20.0')
      writeFileSync(1,JSON.stringify({...selection,package:result})+'\n')
      return true
    }
    if(explicit)console.log(JSON.stringify(selection))
    args.splice(0,args.length,...rest)
    return false
  }
  if(!dir?.trim()||lang!==undefined&&!languages.includes(lang))throw Error('Expected directory and optional language')
  const {buildInkProject}=await import('./ink-project.mjs')
  const local=kind==='gym'?process.env.MONO3D_LOCAL_GYM:undefined
  if(local)console.warn('Local review only. Do not redistribute imported assets.')
  if(batch)mkdirSync(dir)
  for(const locale of batch?languages:[lang??'zh']){
    const path=batch?join(dir,locale):dir
    const result=await buildInkProject(path,{scene,lang:locale,light,local,pack,...target})
    writeFileSync(1,JSON.stringify({...result,lang:locale,controls:'clip-preview'})+'\n')
  }
  return true
}
