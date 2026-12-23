// Regenerate fixed R2 masks and the optional three-row B masks from source.
// Input to the moving sweep is the conservative R2 set for Jog, not a device trace.
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {optimized} from '../misa-360/compile.mjs'
import {model,clips} from './model.mjs'

const check=process.argv[2]==='--check'
if(process.argv.length!==(check?3:2))throw Error('Usage: node mask-build.mjs [--check]')
await import('./sector-build.mjs')
const url=name=>new URL(name,import.meta.url)
const mesh=model(),poses=clips(),sectors=readFileSync(url('sectors.bin'))
const ids=new WebAssembly.Instance(new WebAssembly.Module(optimized(mesh,poses,'ids'))).exports
ids.init()
const face=new Uint32Array(ids.memory.buffer,960000,480*352)
const visibility=Buffer.alloc(8192),fixed=Buffer.alloc(300*128)
for(let i=0;i<8;i++)for(const z of [.95,1.025])for(let k=0;k<1350;k++){
  const yaw=i*45*Math.PI/180
  ids.render(k,Math.cos(yaw),Math.sin(yaw),1,0,z,480,352)
  const at=(8*i+Math.min(7,Math.floor(k/150)))*128
  const row=z===.95?-1:i===0&&k<150?k:i===2&&k>=900&&k<1050?k-750:-1
  for(const id of face)if(id){
    if(id>1000)throw Error('Bad face index')
    const byte=(id-1)>>3,bit=1<<((id-1)&7)
    visibility[at+byte]|=bit
    if(row>=0)fixed[128*row+byte]|=bit
  }
}
function emit(name,data){
  if(check)assert(data.equals(readFileSync(url(name))),name)
  else writeFileSync(url(name),data)
  console.log(name,createHash('sha256').update(data).digest('hex'))
}
emit('visibility.bin',visibility)
const dir=mkdtempSync(join(tmpdir(),'misa-miss-'))
try{
  const input=join(dir,'input'),sweep=join(dir,'sweep'),output=join(dir,'turn.bin')
  writeFileSync(input,Buffer.concat([mesh.subarray(16,16+869*28+6000),
    poses.subarray(900*648,1050*648),sectors.subarray(6*16384,7*16384)]))
  execFileSync(process.env.CXX||'clang++',['-std=c++17','-O3','-fno-fast-math','-ffp-contract=off',
    '-pthread',fileURLToPath(url('miss-box.cpp')),'-o',sweep],{stdio:'inherit'})
  execFileSync(sweep,[input,output,'1536','4'],{stdio:'inherit'})
  const turn=readFileSync(output)
  assert.equal(turn.length,450*128)
  const table=Buffer.alloc(8+32000),all=Buffer.concat([fixed,turn])
  table.write('BOX1');table.writeUInt32LE(32000,4)
  for(let j=0;j<750;j++)for(let i=0;i<128;i++)table[8+128*Math.floor(j/3)+i]|=all[j*128+i]
  emit('miss.bin',table)
}finally{rmSync(dir,{recursive:true,force:true})}
