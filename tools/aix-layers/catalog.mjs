import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {buildAssets} from '../assets.mjs'
import {readProfiles} from '../profiles.mjs'
import {gymAssets} from '../../examples/characters/misa-gym/source.mjs'
import {splitKernel} from './layout.mjs'

const read=file=>readFileSync(new URL('../../'+file,import.meta.url))
export const version=JSON.parse(read('package.json')).version
export const chunkBytes=65536
export const suffixes={identity:'',gzip:'.gz',br:'.br'}
export const sha=data=>createHash('sha256').update(data).digest('hex')
export const pin=data=>({bytes:data.length,sha256:sha(data)})
export const profiles=readProfiles()

export function planFor(stem){
  if(!Object.hasOwn(profiles,stem))throw Error('Unknown AIX profile')
  const [profile,kernel]=profiles[stem]
  const core={'icon.png':read('assets/brand/mark-128.png')}
  if(profile==='gym'){
    const {files,meta,pack}=gymAssets()
    for(const [id,body] of Object.entries(files))if(id!=='motion')core[id+'.wasm']=body
    core['word.png']=read('assets/brand/mono3d-dark.png')
    return {stem,profile,kind:'gym',core,pack,meta,clips:meta.tracks.map(({id,frames,fps})=>({id,frames,fps}))}
  }
  const kind=profile==='taichi'?'taichi':stem.startsWith('Misa-eye')?'eye':'360'
  const data=read('examples/characters/'+kernel)
  const split=splitKernel(data,kind)
  const name=kind==='taichi'?'taichi.wasm':'misa360.wasm'
  core[name]=split.core
  const clips=[split.initial,...split.optional].map(({id,start,frames})=>({id,start,frames}))
  const assets=Object.fromEntries(split.optional.map(c=>[c.id,c.data]))
  return {stem,profile,kind,core,original:data,name,clips,pack:buildAssets({version,chunkBytes,assets})}
}

// One set of physical chunks serves all locales and all profiles using
// identical pose data. Distinct meshes are never substituted for one another.
export function mergePacks(plans){
  const chunks=new Map(),assets=new Map()
  for(const {pack} of plans){
    assert.equal(pack.manifest.version,version)
    for(const asset of pack.manifest.assets){
      if(assets.has(asset.id))assert.deepEqual(assets.get(asset.id),asset)
      else assets.set(asset.id,asset)
    }
    for(const [hash,data] of pack.chunks){
      if(chunks.has(hash))assert(chunks.get(hash).equals(data))
      else chunks.set(hash,data)
    }
  }
  return {manifest:{format:1,version,assets:[...assets.values()]},chunks}
}

export function wirePins(directory,hashes){
  const wire={}
  for(const hash of hashes){
    assert.match(hash,/^[a-f0-9]{64}$/)
    wire[hash]=Object.fromEntries(Object.entries(suffixes).map(([coding,suffix])=>
      [coding,pin(readFileSync(join(directory,hash+'.bin'+suffix)))]))
  }
  return wire
}

function describe(items,wire){
  return items.map(item=>{
    let offset=0
    const chunks=item.chunks.map(chunk=>{
      const extra=wire?{wire:wire[chunk.sha256]}:{encoding:'identity'}
      if(wire)assert.deepEqual(extra.wire.identity,chunk)
      const part={offset,...chunk,...extra}
      offset+=chunk.bytes
      return part
    })
    return {...item,chunks}
  })
}
export function transportManifest(pack,wire){
  return {schema:'mono3d-actions/1',format:1,version,chunkBytes,assets:describe(pack.manifest.assets,wire)}
}
export function catalog({kind,profile,clips,core,pack},wire){
  const builtin=buildAssets({version,chunkBytes,assets:core}).manifest.assets
  return {...transportManifest(pack,wire),profile,kind,clips,
    core:describe(builtin).map(a=>({...a,path:'assets/'+a.id}))}
}

// Ink Web 0.21.1 can package JSON but cannot import it as a script module.
// Compile the small decoded pins into the page. The full transport ledger
// stays in assets/manifest.json, independently checked during readback.
export function clientPins({format,version,kind,clips,assets}){
  return {format,version,kind,clips,assets:assets.map(({id,bytes,sha256,chunks})=>({
    id,bytes,sha256,chunks:chunks.map(({sha256,bytes})=>({sha256,bytes}))
  }))}
}
