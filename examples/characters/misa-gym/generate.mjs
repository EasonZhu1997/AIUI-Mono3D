import {stagePage,browserInput} from '../../../tools/quality-input.mjs'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {reviewHTML} from '../../../tools/inspect/review.mjs'
import {misaSession} from '../../../tools/inspect/misa.mjs'
import {sampleSession} from '../../../tools/inspect/sample.mjs'
import {gymEngine,gymInkEngine} from '../../../tools/gym-bundle.mjs'
import {gymAssets} from './source.mjs'
import {offline} from '../misa-taichi/preview.mjs'
import {viewer} from '../misa-360/viewer.mjs'

const read=f=>readFileSync(new URL(f,import.meta.url))
const text=f=>read(f).toString().replaceAll('\r\n','\n')
const {version}=JSON.parse(read('../../../package.json'))
const labels=JSON.parse(read('ui.json'))
const license=text('../../../LICENSE')+'\n'+text('../misa-taichi/ASSETS.md')
function bundle(local,engineSource=gymEngine){
  const rights=license+(local?'\nLocal review only. Do not redistribute imported assets.\n':'')
  const engine='/*\n'+rights+'*/\n'+engineSource()
  return {engine,rights}
}

export function gymProject(target,lang='zh',local,packActor,{retained=false}={}){
  if(!Object.hasOwn(labels,lang))throw Error('Gym locale')
  const {files,meta}=gymAssets(local,1,packActor)
  const {rights,engine}=bundle(local,gymInkEngine)
  const uuid=randomUUID(),name=labels[lang].title+' '+lang.toUpperCase()+(local?' LOCAL':'')
  // Pin the ordered catalog, rates, application version and packaged resource
  // digests. Nothing from a local review or single-action page is persisted.
  const profile='gym-1.'+createHash('sha256').update(JSON.stringify(meta)).digest('hex')
  const page=stagePage(text('index.ink.in'),'gym').replace('// ENGINE',()=>engine)
    .replace('/* RECOVERY */null',local?'null':'createGymCheckpoint(wx,catalog,"'+profile+'")')
    .replace('/* SURFACE */false',retained===true?'{exclusive:true,retained:true}':'false')
    .replace('/* META */null',()=>JSON.stringify(meta))
    .replace('/* LOCALE */null',()=>JSON.stringify(labels[lang]))
  if(Buffer.byteLength(page)>131072)throw RangeError('Gym Ink exceeds 128 KiB')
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

export function gymOffline(lang='auto',local,packActor){
  if(lang!=='auto'&&!Object.hasOwn(labels,lang))throw Error('Gym locale')
  const {files,meta}=gymAssets(local,2,packActor)
  const {engine}=bundle(local)
  const b64=bytes=>Buffer.from(bytes).toString('base64')
  // Store each classic entry once. The Tai Chi dialog can still open its
  // original embedded 360 and eye-v3 viewers, even after a file:// download.
  const comparison=misaSession()
  comparison.clips=comparison.clips.slice(0,1)
  const legacy={inspect:b64(reviewHTML(comparison)),probe:b64(reviewHTML(sampleSession())),tai:offline(undefined,{classic:'@@CLASSIC@@',eye:'@@EYE@@'}),
    classic:b64(viewer(false)),eye:b64(viewer(true))}
  const parts={VERSION:version,INITIAL:lang,ENGINE:engine+browserInput(),META:JSON.stringify(meta),LABELS:JSON.stringify(labels),
    MARK:b64(read('../../../assets/brand/mark.svg')),WORD:text('../../../assets/brand/mono3d-dark.svg'),
    FILES:JSON.stringify(Object.fromEntries(Object.entries(files).map(([k,b])=>[k,b64(b)]))),
    LEGACY:JSON.stringify(legacy).replaceAll('<','\\u003c')}
  return text('viewer.html.in').replace(/__([A-Z]+)__/g,(_,key)=>{
    if(!Object.hasOwn(parts,key))throw Error('Unknown field '+key)
    return parts[key]
  })
}
