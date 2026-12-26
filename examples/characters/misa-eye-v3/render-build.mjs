// Rebuild just the optional profiles. The original modules stay independent.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {optimized} from '../misa-360/compile.mjs'
import {model as original,tracks} from '../misa-360/model.mjs'
import {model,clips} from './model.mjs'

const check=process.argv[2]==='--check'
if(process.argv.length!==(check?3:2))throw Error('Usage: node render-build.mjs [--check]')
function emit(path,bytes){
  const file=new URL(path,import.meta.url)
  if(check)assert(bytes.equals(readFileSync(file)),'Outdated '+path)
  else writeFileSync(file,bytes)
  console.log(path,bytes.length)
}
emit('../misa-360/speed.wasm',optimized(original(),tracks(),'buffered'))
for(const profile of ['r2','b'])emit(profile+'.wasm',optimized(model(),clips(),profile))
