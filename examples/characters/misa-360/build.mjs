import {compile} from './compile.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import {glb} from './glb.mjs'
import {model,tracks} from './model.mjs'
const check=process.argv.includes('--check')
export const deliver=(name,bytes)=>{
  const f=new URL(name,import.meta.url)
  if(check){
    if(!readFileSync(f).equals(bytes))throw Error('Stale generated asset: '+name)
  }else writeFileSync(f,bytes)
  console.log(name,bytes.length)
}
const clips=tracks()
deliver('misa360.wasm',compile(model(),clips))
deliver('Misa.glb',glb(clips))
