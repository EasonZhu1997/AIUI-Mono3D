import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {glb} from './glb.mjs'
import {model,tracks,count} from './model.mjs'
const root=fileURLToPath(new URL('.',import.meta.url))
const check=process.argv.includes('--check')
export const deliver=(name,bytes)=>{
  const f=new URL(name,import.meta.url)
  if(check){
    if(!readFileSync(f).equals(bytes))throw Error('Stale generated asset: '+name)
  }else writeFileSync(f,bytes)
  console.log(name,bytes.length)
}
function leb(n,signed=false){
  const a=[]
  do{
    const low=n&127
    n>>>=7
    const more=n!==0||(signed&&(low&64)!==0)
    a.push(low|(more?128:0))
    if(!more)break
  }while(true)
  return Buffer.from(a)
}
function segment(at,bytes){
  return Buffer.concat([Buffer.from([0,65]),leb(at,true),Buffer.from([11]),leb(bytes.length),bytes])
}
const clips=tracks()
const core=execFileSync(process.execPath,['../misa-live/node_modules/assemblyscript/bin/asc.js','kernel.ts',
  '--runtime','stub','--initialMemory','39','--maximumMemory','39','--noAssert','-O3','--outFile'],{cwd:root})
const data=Buffer.concat([leb(2),segment(8192,model()),segment(1664000,clips)])
const bytes=Buffer.concat([core,Buffer.from([11]),leb(data.length),data])
const w=new WebAssembly.Instance(new WebAssembly.Module(bytes),{}).exports
w.init()
w.render(count-1,1,0,1,0,1,480,352)
deliver('misa360.wasm',bytes)
deliver('Misa.glb',glb(clips))
