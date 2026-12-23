import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {compile} from '../misa-360/compile.mjs'
import {glb} from '../misa-360/glb.mjs'
import * as eye from './model.mjs'

const check=process.argv[2]==='--check'
if(process.argv.length!==(check?3:2))throw Error('Usage: node build.mjs [--check]')
const read=name=>readFileSync(new URL(name,import.meta.url))
function deliver(name,bytes){
  if(check)assert(read(name).equals(bytes),'Stale asset: '+name)
  else writeFileSync(new URL(name,import.meta.url),bytes)
  console.log(name,bytes.length)
}
// This mesh has open seams at the neck and legs. Draw both sides in
// each format without adding or changing triangles in the source.
const options={name:'Misa eye-v3',doubleSided:true}
const clips=eye.clips()
const files=[
  ['remake1000.json',read('remake1000.json')],
  ['misa-eye-v3.wasm',compile(eye.model(),clips,options)],
  ['Misa-eye-v3.glb',glb(clips,eye,options)]
]
for(const [name,bytes] of files.slice(1))deliver(name,bytes)
const sums=files.map(([name,bytes])=>createHash('sha256').update(bytes).digest('hex')+'  '+name+'\n')
deliver('SHA256SUMS',Buffer.from(sums.join('')))
