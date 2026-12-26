import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {reviewHTML} from '../../../tools/inspect/review.mjs'
import {misaSession} from '../../../tools/inspect/misa.mjs'
import {sampleSession} from '../../../tools/inspect/sample.mjs'
import {gymAssets} from './source.mjs'
import {offline} from '../misa-taichi/preview.mjs'
import {viewer} from '../misa-360/viewer.mjs'

const read=f=>readFileSync(new URL(f,import.meta.url))
const text=f=>read(f).toString().replaceAll('\r\n','\n')
const {version}=JSON.parse(read('../../../package.json'))
const labels=JSON.parse(read('ui.json'))
const license=text('../../../LICENSE')+'\n'+text('../misa-taichi/ASSETS.md')
const modules=['../../../lib/orientation.js','../../../lib/camera.js','../../../lib/character.js',
  '../../../lib/pacing.js','../../../lib/playback-metrics.js','../../../lib/playback.js','../../../lib/rigid-blend.js',
  '../../../lib/asset-io.js','../../../lib/assets.js','studio.js','tracks.js','gym.js']
// The self-contained pages never request INTERNET permission. Keep stores
// and digests, but leave the opt-in HTTP adapters in the ESM library only.
function offlineModule(path){
  const src=text(path)
  if(!path.endsWith('/asset-io.js'))return src
  const [stores,http]=src.split('// Optional HTTP transports')
  if(!http)throw Error('Missing transport boundary')
  return stores+"function webReader(){throw Error('Offline build')}\nconst inkReader=webReader"
}
function bundle(local){
  const rights=license+(local?'\nLocal review only. Do not redistribute imported assets.\n':'')
  const engine='/*\n'+rights+'*/\n'+modules.map(offlineModule).join('\n')
    .replace(/^import .*$/gm,'').replace(/^export /gm,'')
  return {engine,rights}
}

export function gymProject(target,lang='zh',local){
  if(!Object.hasOwn(labels,lang))throw Error('Gym locale')
  const {files,meta}=gymAssets(local)
  const {rights,engine}=bundle(local)
  const uuid=randomUUID(),name=labels[lang].title+' '+lang.toUpperCase()+(local?' LOCAL':'')
  const page=text('index.ink.in').replace('// ENGINE',()=>engine)
    .replace('/* META */null',()=>JSON.stringify(meta))
    .replace('/* LOCALE */null',()=>JSON.stringify(labels[lang]))
  mkdirSync(target)
  for(const p of ['.aix','assets','pages/index'])mkdirSync(join(target,p),{recursive:true})
  const save=(path,bytes)=>writeFileSync(join(target,path),bytes,{flag:'wx'})
  save('.aix/agent-id',uuid+'\n')
  save('agent.json',JSON.stringify({id:'develop.rokid.agent.'+uuid,name,version}))
  save('app.json',JSON.stringify({pages:['pages/index/index'],agentName:name,nativeVersion:version,engine:'>=0.20.0'}))
  save('AGENTS.md',name+' '+version+'\n\nOffline gym. Optional orientation sensor. Keep assets and LICENSE together. Run aix check before packing.\n')
  save('LICENSE',rights)
  save('assets/icon.png',read('../../../assets/brand/mark-128.png'))
  save('assets/word.png',read('../../../assets/brand/mono3d-dark.png'))
  for(const [k,bytes] of Object.entries(files))save('assets/'+k+'.wasm',bytes)
  save('pages/index/index.ink',page)
}

export function gymOffline(lang='auto',local){
  if(lang!=='auto'&&!Object.hasOwn(labels,lang))throw Error('Gym locale')
  const {files,meta}=gymAssets(local,2)
  const {engine}=bundle(local)
  const b64=bytes=>Buffer.from(bytes).toString('base64')
  // Store each classic entry once. The Tai Chi dialog can still open its
  // original embedded 360 and eye-v3 viewers, even after a file:// download.
  const comparison=misaSession()
  comparison.clips=comparison.clips.slice(0,1)
  const legacy={inspect:b64(reviewHTML(comparison)),probe:b64(reviewHTML(sampleSession())),tai:offline(undefined,{classic:'@@CLASSIC@@',eye:'@@EYE@@'}),
    classic:b64(viewer(false)),eye:b64(viewer(true))}
  const parts={VERSION:version,INITIAL:lang,ENGINE:engine,META:JSON.stringify(meta),LABELS:JSON.stringify(labels),
    MARK:b64(read('../../../assets/brand/mark.svg')),WORD:text('../../../assets/brand/mono3d-dark.svg'),
    FILES:JSON.stringify(Object.fromEntries(Object.entries(files).map(([k,b])=>[k,b64(b)]))),
    LEGACY:JSON.stringify(legacy).replaceAll('<','\\u003c')}
  return text('viewer.html.in').replace(/__([A-Z]+)__/g,(_,key)=>{
    if(!Object.hasOwn(parts,key))throw Error('Unknown field '+key)
    return parts[key]
  })
}
