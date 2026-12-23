import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('.',import.meta.url))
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

// Both models share the 27-joint layout and the eight public motion clips.
export function compile(mesh,clips,{doubleSided=false}={}){
  if(mesh.length>153600-8192||clips.length!==1350*648)throw Error('Unexpected Misa 360 data size')
  const core=execFileSync(process.execPath,['../misa-live/node_modules/assemblyscript/bin/asc.js','kernel.ts',
    ...(doubleSided?['--use','MISA_DOUBLE_SIDED=1']:[]),
    '--runtime','stub','--initialMemory','39','--maximumMemory','39','--noAssert','-O3','--outFile'],{cwd:root})
  const data=Buffer.concat([leb(2),segment(8192,mesh),segment(1664000,clips)])
  const bytes=Buffer.concat([core,Buffer.from([11]),leb(data.length),data])
  const w=new WebAssembly.Instance(new WebAssembly.Module(bytes),{}).exports
  w.init()
  w.render(clips.length/648-1,1,0,1,0,1,480,352)
  return bytes
}
