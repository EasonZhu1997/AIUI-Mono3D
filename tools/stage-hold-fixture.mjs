import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {buildAssets} from './assets.mjs'
import {packMotions,digest} from './character.mjs'
import {characterTag} from '../lib/character.js'

export function stillMeta(){
  const {meta,files}=gymAssets()
  const jog=meta.tracks.find(t=>t.id==='jog')
  const buffer=new WebAssembly.Instance(new WebAssembly.Module(files.motion)).exports.memory.buffer
  const row=n=>Buffer.from(buffer,jog.offset+n*1344,1344)
  const assets={hold:Buffer.concat(Array(4).fill(row(0))),change:Buffer.concat([row(0),row(0),row(0),row(30)])}
  const motion=packMotions(Object.entries(assets).map(([id,bytes])=>({id,bytes,fps:40})))
  files.motion=motion.bytes
  meta.files.motion={tag:characterTag(motion.bytes),bytes:motion.bytes.length,sha256:digest(motion.bytes)}
  meta.tracks=[meta.tracks[0],...motion.records]
  meta.manifest=buildAssets({version:meta.version,assets}).manifest
  return {meta,files}
}
