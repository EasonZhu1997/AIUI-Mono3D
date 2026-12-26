import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {glb} from '../misa-360/glb.mjs'
import {leb,segment} from '../misa-360/compile.mjs'
import {read,sha,mesh,motion,idx,vertices,row,fps,count,clips} from './source.mjs'
import {compress} from './compress.mjs'

const check=process.argv[2]==='--check'
if(process.argv.length!==(check?3:2))throw Error('node build.mjs [--check]')
const frames=motion(),table=compress(frames)
function compile(retina){
  const offset=retina?5800000:1664000
  const pages=String(Math.ceil((offset+table.length)/65536))
  const flags=retina?['--use','MISA_RETINA=1']:[]
  const core=execFileSync(process.execPath,['../misa-live/node_modules/assemblyscript/bin/asc.js',
    'kernel.ts',...flags,'--runtime','stub','--initialMemory',pages,'--maximumMemory',pages,
    '--noAssert','-O3','--outFile'],{cwd:fileURLToPath(new URL('.',import.meta.url))})
  const data=Buffer.concat([leb(2),segment(8192,mesh),segment(offset,table)])
  const wasm=Buffer.concat([core,Buffer.from([11]),leb(data.length),data])
  assert(WebAssembly.validate(wasm))
  return wasm
}
const model=glb(frames,{vertices,idx},{name:'Misa Tai Chi',rate:fps,timeline:[['Songfeng',count]],
  sample:row,credit:'Songfeng V3 and T24 motion, Mono3D demo use. See ASSETS.md.'})
const manifest=['Misa-Songfeng.json','tracks.json',...clips.map(c=>c.file)].map(f=>sha(read(f))+'  '+f+'\n')
function deliver(f,bytes){
  if(check)assert(read(f).equals(bytes),'Stale '+f)
  else writeFileSync(new URL(f,import.meta.url),bytes)
  manifest.push(sha(bytes)+'  '+f+'\n')
  console.log(f,bytes.length,sha(bytes))
}
deliver('taichi.wasm',compile(false))
deliver('taichi-hd.wasm',compile(true))
deliver('Misa-TaiChi.glb',model)
deliver('SHA256SUMS',Buffer.from(manifest.join('')))
