// Build a dedicated module for each source. Never overwrite another model's
// group table, even when both bind the same skeleton.
import {existsSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {characterABI,characterTag,inspectCharacter} from '../lib/character.js'
import {packModel} from '../examples/characters/misa-360/model.mjs'
import {leb,segment} from '../examples/characters/misa-360/compile.mjs'

const core=scale=>readFileSync(new URL('../examples/characters/misa-gym/'+(scale===2?'gym-hd':'gym')+'.wasm',import.meta.url))
export const digest=b=>createHash('sha256').update(b).digest('hex')
function section(id,data){return Buffer.concat([Buffer.from([id]),leb(data.length),data])}
// AssemblyScript may emit a data-count and constants for sin/cos. Extend
// those sections rather than producing two data sections in one module.
function withSegments(core,segments){
  let cursor=8,found=false
  const parts=[core.subarray(0,8)]
  function next(){
    let value=0,bits=0
    do{
      if(cursor>=core.length||bits>28)throw Error('Character section')
      value|=(core[cursor]&127)<<bits
      bits+=7
    }while(core[cursor++]&128)
    return value
  }
  while(cursor<core.length){
    const id=core[cursor++],size=next(),end=cursor+size
    if(id===11||id===12){
      const count=next()+segments.length
      found||=id===11
      parts.push(section(id,Buffer.concat([leb(count),core.subarray(cursor,end),...id===11?segments:[]])))
    }else parts.push(section(id,core.subarray(cursor,end)))
    cursor=end
  }
  if(!found)parts.push(section(11,Buffer.concat([leb(segments.length),...segments])))
  return Buffer.concat(parts)
}
// Compile once for all outfits, entirely in memory.
// The stock packing path never imports a compiler or changes the shared core.
export async function createClippedPacker(){
  return compileGym(1,['--use','MISA_CLIP_SEGMENTS=1'])
}
export async function createLitPacker(light,scale=1){
  if(!Number.isInteger(light)||light<0||light>4095||(scale!==1&&scale!==2))
    throw RangeError('Gym lighting or scale')
  return compileGym(scale,['--use','MISA_LIGHT='+light],light)
}
async function compileGym(size,flags,light){
  const cwd=new URL('../examples/characters/misa-gym/',import.meta.url)
  const compiler=new URL('../misa-live/node_modules/assemblyscript/dist/asc.js',cwd)
  if(!existsSync(compiler))throw Error('Missing local misa-live AssemblyScript 0.27.31 compiler')
  const asc=await import(compiler)
  if(asc.version!=='0.27.31')throw Error('Expected the misa-live AssemblyScript 0.27.31 compiler')
  let program
  const pages=size===2?'88':'25'
  if(size===2)flags.push('--use','MISA_RETINA=1')
  const {error,stderr}=await asc.main([light===undefined?'kernel.ts':'lit.ts','--baseDir',fileURLToPath(cwd),
    ...flags,'--use','MISA_DOUBLE_SIDED=1','--runtime','stub',
    '--initialMemory',pages,'--maximumMemory',pages,'--noAssert','-O3','--outFile','gym.wasm'],
    {writeFile(name,data){if(name==='gym.wasm')program=Buffer.from(data)}})
  if(error)throw Error(stderr.toString())
  if(!program||WebAssembly.Module.imports(new WebAssembly.Module(program)).length)
    throw Error('Expected a standalone Gym kernel')
  return (id,groups,{scale=1}={})=>{
    if(scale!==size)throw RangeError('Expected a '+size+'x character')
    const packed=assemble(id,groups,scale,program)
    if(light!==undefined)packed.descriptor.light=light
    return packed
  }
}
export function packCharacter(id,groups,{scale=1}={}){
  return assemble(id,groups,scale)
}
function assemble(id,groups,scale,program){
  if(scale!==1&&scale!==2)throw RangeError('Character scale')
  const {vertices,idx,slots}=inspectCharacter(groups)
  const mesh=packModel(vertices,idx)
  const metadata=Buffer.alloc(8)
  metadata.writeUInt32LE(groups.length)
  metadata.writeUInt32LE(slots.reduce((m,s)=>m|(1<<s),0),4)
  const bytes=withSegments(program??core(scale),[segment(5760,metadata),segment(8192,mesh)])
  if(!WebAssembly.validate(bytes))throw Error('Character build')
  const descriptor={id,scale,abi:characterABI,rig:'misa28',groups:groups.length,vertices:vertices.length,
    faces:idx.length/3,slots,meshBytes:mesh.length,meshTag:characterTag(mesh),meshSha256:digest(mesh),
    bytes:bytes.length,tag:characterTag(bytes),sha256:digest(bytes)}
  return {descriptor,bytes}
}

// A read-only source of native world poses, packaged as a standard Wasm
// asset so the same bytes can be opened by Ink or by an offline browser.
export function packMotions(clips){
  let offset=0
  const blocks=[],records=[]
  for(const {id,fps,bytes} of clips){
    const frames=bytes.length/1344
    if(!Number.isInteger(frames)||frames<2||frames>10000||!Number.isFinite(fps)||fps<=0||fps>120)
      throw RangeError('Motion length or fps')
    for(let p=0;p<bytes.length;p+=4)if(!Number.isFinite(bytes.readFloatLE(p)))throw Error('Motion sample')
    blocks.push(bytes)
    records.push({id,offset,fps,frames,sha256:digest(bytes)})
    offset+=bytes.length
  }
  const pages=leb(Math.ceil(offset/65536))
  const bytes=Buffer.concat([Buffer.from([0,97,115,109,1,0,0,0]),
    section(5,Buffer.concat([Buffer.from([1,1]),pages,pages])),
    section(7,Buffer.from([1,6,109,101,109,111,114,121,2,0])),
    section(11,Buffer.concat([leb(1),segment(0,Buffer.concat(blocks))]))])
  if(!WebAssembly.validate(bytes))throw Error('Motion build')
  return {bytes,records}
}
