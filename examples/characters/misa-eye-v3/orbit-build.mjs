// Explicit local diagnostic builds only. Never replace shipped assets.
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {orbitKernels} from '../misa-360/compile.mjs'
import {model,clips} from './model.mjs'

const [out,id,workers='2',...extra]=process.argv.slice(2)
if(!out||!/^[0-7]$/.test(id)||!/^[1-4]$/.test(workers)||extra.length)
  throw Error('Usage: node orbit-build.mjs <new-directory> <clip 0-7> [threads 1-4]')
mkdirSync(out)
const clip=Number(id),threads=Number(workers)
for(const {bytes,groups} of orbitKernels(model(),clips(),{clip,threads})){
  const name='orbit-'+clip+'-'+groups+'.wasm'
  writeFileSync(join(out,name),bytes,{flag:'wx'})
  console.log(JSON.stringify({name,clip,groups,bytes:bytes.length,
    sha256:createHash('sha256').update(bytes).digest('hex')}))
}
