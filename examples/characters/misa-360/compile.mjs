import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {orbitMasks} from '../misa-eye-v3/orbit-masks.mjs'

const root=fileURLToPath(new URL('.',import.meta.url))
export function leb(n,signed=false){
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
export function segment(at,bytes){
  return Buffer.concat([Buffer.from([0,65]),leb(at,true),Buffer.from([11]),leb(bytes.length),bytes])
}

// Both models share the 27-joint layout and the eight public motion clips.
export function compile(mesh,clips,{doubleSided=false}={}){
  if(mesh.length>153600-8192||clips.length!==1350*648)throw Error('Unexpected Misa 360 data size')
  return assemble('kernel.ts',39,doubleSided?['--use','MISA_DOUBLE_SIDED=1']:[],mesh,clips)
}

// R2 owns a dedicated eye-v3 stage. The mask tables are valid only for the
// exact mesh, motion tracks, projection and lighting they were generated with.
export function optimized(mesh,clips,profile,{biasedConversion=false}={}){
  if(typeof biasedConversion!=='boolean'||(biasedConversion&&profile!=='r2'&&profile!=='b'))
    throw RangeError('Biased conversion requires R2 or B')
  return buildProfile(mesh,clips,profile,biasedConversion)
}

// Offline only. Build all sizes from one interval sweep. Never accept a
// caller-provided mask or mix it with B or the optional conversion.
export function orbitKernels(mesh,clips,{clip,threads=2,subdivisions=64}={}){
  if(!Number.isInteger(clip)||clip<0||clip>7||!Number.isInteger(threads)||threads<1||threads>4||
     !Number.isInteger(subdivisions)||subdivisions<2||subdivisions>64||subdivisions%2)
    throw RangeError('Invalid orbit settings')
  return buildProfile(mesh,clips,'r2',false,{clip,threads,subdivisions})
}

function buildProfile(mesh,clips,profile,biasedConversion,orbit){
  if(profile==='buffered')return assemble('speed.ts',39,[],mesh,clips)
  if(!['r2','b','ids'].includes(profile))throw Error('Unknown eye-v3 variant')
  const hash=x=>createHash('sha256').update(x).digest('hex')
  if(hash(mesh)!=='63efe1face829ba8483569f109062f494bfc7c684a4b4a44563995e074ae2037'||
     hash(clips)!=='46187d43ffdbf02ee7dac7df5899ac453da499c40eb63db083e2fa4694ff3852')
    throw Error('Mismatched eye-v3 geometry or tracks')
  const flags=['--disable','nontrapping-f2i']
  if(biasedConversion)flags.push('--use','MISA_BIASED_CONVERSION=1')
  if(profile==='ids')return assemble('cpu.ts',43,[...flags,'--use','MISA_CLASSIFY=1'],mesh,clips)
  function table(name,size,digest){
    const bytes=readFileSync(new URL('../misa-eye-v3/'+name+'.bin',import.meta.url))
    if(bytes.length!==size||hash(bytes)!==digest)throw Error('Mismatched '+name+' table')
    return bytes
  }
  const sectors=table('sectors',131072,'87f6b88a32c5fc0815ac76402c1e34999488d484e5f245a4626113748444444b')
  // Fit around the projected vertices and face index array. The last 192x352
  // upload ends below 43 pages. B adds one page, the 32-group orbit adds two.
  const extra=[segment(65536,table('visibility',8192,'7139ac2d14f5be73488af0c08b1a757126a5da5a2f5c6d6bcec5e2af99ce6d22')),segment(76000,sectors.subarray(0,65536)),
    segment(170000,sectors.subarray(65536,114688)),segment(232000,sectors.subarray(114688))]
  if(orbit){
    const variants=orbitMasks(mesh,clips,sectors,orbit)
    flags.push('--use','MISA_ORBIT=1')
    return variants.map(({groups,pages,parts})=>({groups,
      bytes:assemble('cpu.ts',pages,flags,mesh,clips,[...extra,...parts.map(([p,data])=>segment(p,data))])}))
  }
  if(profile==='b'){
    flags.push('--use','MISA_MISS=1')
    extra.push(segment(2818048,table('miss',32008,'d611e67fdf5385a772a2739ce2ac2b5a60321842cc217005f8ec7921aa0103f3')))
  }
  return assemble('cpu.ts',profile==='b'?44:43,flags,mesh,clips,extra)
}

function assemble(entry,pages,flags,mesh,clips,extra=[]){
  const core=execFileSync(process.execPath,['../misa-live/node_modules/assemblyscript/bin/asc.js',entry,...flags,
    '--runtime','stub','--initialMemory',String(pages),'--maximumMemory',String(pages),'--noAssert','-O3','--outFile'],{cwd:root})
  const data=Buffer.concat([leb(2+extra.length),segment(8192,mesh),...extra,segment(1664000,clips)])
  const bytes=Buffer.concat([core,Buffer.from([11]),leb(data.length),data])
  const w=new WebAssembly.Instance(new WebAssembly.Module(bytes),{}).exports
  w.init()
  w.render(clips.length/648-1,1,0,1,0,1,480,352)
  return bytes
}
