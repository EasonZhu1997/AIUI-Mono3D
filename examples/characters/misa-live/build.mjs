import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {model,poses} from './model.mjs'

const hash=data=>createHash('sha256').update(data).digest('hex')
function leb(n,signed=false){
  const bytes=[]
  do {
    const low=n&127
    n>>>=7
    const more=n!==0||(signed&&(low&64)!==0)
    bytes.push(low|(more?128:0))
    if(!more)break
  } while(true)
  return Buffer.from(bytes)
}
// Active segment in memory zero, i32.const with a signed offset.
function segment(at,bytes){
  return Buffer.concat([Buffer.from([0,65]),leb(at,true),Buffer.from([11]),leb(bytes.length),bytes])
}
function compile(pages){
  return execFileSync(process.execPath,['node_modules/assemblyscript/bin/asc.js','live.ts',
    '--runtime','stub','--initialMemory',String(pages),'--maximumMemory',String(pages),
    '--noAssert','-O3','--outFile'])
}
function embed(core,geometry,clips=false){
  const parts=[segment(8192,geometry)]
  if(clips)parts.push(segment(1664000,poses))
  const data=Buffer.concat([leb(parts.length),...parts])
  const bytes=Buffer.concat([core,Buffer.from([11]),leb(data.length),data])
  const f=new WebAssembly.Instance(new WebAssembly.Module(bytes),{}).exports
  f.init()
  if(clips)f.key(299)
  return bytes
}
const [mode,dir,...extra]=process.argv.slice(2)
if(extra.length||!['--check','--compare',undefined].includes(mode)||
   (mode==='--compare'?!dir:dir!==undefined))throw Error('node build.mjs [--check | --compare <new directory>]')
if(mode!=='--compare'){
  const bytes=embed(compile(26),model())
  if(mode==='--check'){
    if(!readFileSync('misa.wasm').equals(bytes))throw Error('Stale warm-up kernel')
  }else writeFileSync('misa.wasm',bytes)
  console.log('Misa Live Mesh',bytes.length,hash(bytes))
}
if(mode){
  const core=compile(29)
  const kernels=[false,true].map(simplify=>embed(core,model({simplify,warmup:false}),true))
  if(mode==='--check'){
    const {comparisonWasm}=JSON.parse(readFileSync('../../../reports/rg-live-mesh.json','utf8'))
    kernels.forEach((bytes,i)=>{
      if(hash(bytes)!==comparisonWasm[i])throw Error('Changed comparison kernel '+i)
    })
    console.log('Both comparison kernels match the measured files')
  }else{
    const {generate}=await import('./compare.mjs')
    generate(dir,kernels)
  }
}
