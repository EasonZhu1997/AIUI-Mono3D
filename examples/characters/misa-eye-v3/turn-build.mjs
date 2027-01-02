// Explicit experimental build only. Both the complete model and the stock
// Jog-only data section are pinned. Never compile from an arbitrary slice.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {leb,segment} from '../misa-360/compile.mjs'

// The B scan remains an in-memory regression comparison only.
export const turnProfiles=Object.freeze(['stock','r2'])
const input={
  stock:['misa-eye-v3',39,'6206ac67b4e342d140710b2bc30365404bbadb2eacc68af5da354e0ab4d0fb1e',
    '70bfde0db3b36fd86f053e02158686952d2e00aaeeb2d20ad3ba3f73cf2934f4'],
  r2:['r2',43,'5bb6049e28b71df0780952058571de844a4c8fd0a31c249c03c6c586c5cef2cb',
    '6584adc51a4067eaeb8d5e4af604be0f8bca09fdc3842d9eeca7b3042f4634fe'],
  b:['b',44,'7330906a817a6277ae3d3f91baaf8d6ea8a977f08a9e9e6f6dc353e374f54212',
    '7399208e5c0a86960350f83fe92f26b759ad64c25a79757e45a0d79d9330b0a6']
}
const hash=b=>createHash('sha256').update(b).digest('hex')
const read=file=>readFileSync(new URL(file,import.meta.url))

// R2 intersects every dictionary word with the active sector. Set the
// bits that NO caller of that word can observe to 1 (pass through).
// Runs of 0xff compress better in the embedded module. This changes
// neither the checked-in proof nor the set/order of faces at runtime.
function jogMask(table){
  const sectors=read('sectors.bin')
  assert.equal(hash(sectors),'87f6b88a32c5fc0815ac76402c1e34999488d484e5f245a4626113748444444b')
  const used=Buffer.alloc(table.length)
  for(let row=0;row<150;row++)for(let group=0;group<32;group++){
    const src=(24+Math.floor(row*4/150))*4096+group*4
    const dst=4800+128*table[row*32+group]
    for(let k=0;k<32;k++){
      const p=dst+4*k
      used.writeUInt32LE((used.readUInt32LE(p)|sectors.readUInt32LE(src+128*k))>>>0,p)
    }
  }
  const out=Buffer.from(table)
  for(let i=4800;i<out.length;i++)out[i]|=~used[i]
  return out
}

// Trusted modules above end with one active data section, with fewer
// than 128 segments. Prepending our segments keeps all existing offsets,
// mesh bytes, full motion rows and selected page chunks unchanged.
function data(bytes,extra){
  let p=8
  while(p<bytes.length){
    const id=bytes[p++]
    let size=0,shift=0
    do{size|=(bytes[p]&127)<<shift;shift+=7}while(bytes[p++]&128)
    if(id===11){
      assert(p+size===bytes.length&&bytes[p]+extra.length<128)
      const body=Buffer.concat([leb(bytes[p]+extra.length),...extra,bytes.subarray(p+1)])
      return Buffer.concat([Buffer.from([11]),leb(body.length),body])
    }
    p+=size
  }
  throw Error('Missing eye-v3 data section')
}

export async function buildTurn(profile,options={}){
  return compileTurn(profile,options,false)
}

// Only the local diagnostics page needs these extra exports.
export function buildTurnProbe(){
  return compileTurn('r2',{half:true},true)
}

async function compileTurn(profile,{
  scan=true,mask=profile==='r2',comparisonOnly=false,half=false,shortSpans=false,spanLight=false,
  occlusion=shortSpans,light
}={},probe){
  if(!(turnProfiles.includes(profile)||profile==='b'&&comparisonOnly===true)||typeof scan!=='boolean'||typeof mask!=='boolean'||
     typeof half!=='boolean'||typeof shortSpans!=='boolean'||(half||shortSpans)&&(!mask||!scan)||
     typeof occlusion!=='boolean'||occlusion&&!shortSpans||
     typeof spanLight!=='boolean'||spanLight&&!half||
     light!==undefined&&(profile!=='r2'||!Number.isInteger(light)||light<0||light>4095)||
     mask&&profile!=='r2'||!mask&&!scan)throw RangeError('Invalid turn profile')
  const [name,pages,full,jog]=input[profile]
  const original=read(name+'.wasm')
  assert.equal(hash(original),full,'Unexpected eye-v3 model or kernel')
  const flags=profile==='stock'?['--use','MISA_DOUBLE_SIDED=1']:['--disable','nontrapping-f2i']
  if(profile==='b')flags.push('--use','MISA_MISS=1')
  if(scan)flags.push('--use','MISA_TURN=1')
  if(light!==undefined)flags.push('--use','MISA_LIGHT='+light)
  if(shortSpans)flags.push('--use','MISA_SHORT_SPANS=1')
  const extra=[]
  if(mask){
    const table=read('turn.bin')
    assert.equal(hash(table),'d7b47b06a860b5e285ed665379d8f3496eaf6b02339ee18bbddd5d4c84359a76')
    assert.equal(table.length,4800+76*128)
    extra.push(segment(248384,jogMask(table)))
    flags.push('--use','MISA_TURN_MASK=1')
  }
  if(occlusion){
    const table=read('occlusion.bin')
    assert.equal(hash(table),'c3ad9af6e8ab21d8fbbc5a38b73e41fd75fabb3569384e20dbcaffe9778e9c3d')
    assert.equal(table.length,14400+(220+94)*128)
    // Codes follow the original turn table. Jog words fit between RGBA
    // and tracks, Easy words between the first sectors and projections.
    extra.push(segment(262912,table.subarray(0,14400)),
      segment(1635840,table.subarray(14400,42560)),segment(141536,table.subarray(42560)))
    flags.push('--use','MISA_OCCLUSION=1')
  }
  const asc=await import('../misa-live/node_modules/assemblyscript/dist/asc.js')
  assert.equal(asc.version,'0.27.31')
  let core
  const dir=fileURLToPath(new URL('../misa-360/',import.meta.url))
  const entry=half?'half.ts':profile==='stock'?'kernel.ts':'cpu.ts'
  const result=await asc.main([entry,'--baseDir',dir,...flags,
    '--runtime','stub','--initialMemory',String(pages),'--maximumMemory',String(pages),
    '--noAssert','-O3','--outFile','turn.wasm'],{
    // File-local constants specialize both loops without changing the
    // full-row modules or adding a mode check in the inner scan loop.
    ...((half||light!==undefined)&&{readFile(name,root){
      const reduced='const MISA_HALF_ROWS=true\n'+(spanLight?'const MISA_SPAN_LIGHT=true\n':'')
      if(light!==undefined&&name===entry)
        return read('../misa-360/'+entry).toString()+"\nexport {setLightV1} from '../misa-live/lighting'\n"
      if(probe&&name==='half.ts')return read('../misa-360/half.ts').toString()+'\n'+read('turn-probe.ts')
      if(name==='half-cpu.ts'){
        const cpu=read('../misa-360/cpu.ts').toString()
        const scan="from '../misa-live/turn'"
        assert.equal(cpu.split(scan).length,2,'Unexpected R2 scan import')
        return reduced+cpu.replace(scan,"from './half-scan'")
      }
      if(name==='half-scan.ts')return reduced+read('../misa-live/turn.ts').toString()
      try{return readFileSync(join(root,name),'utf8')}catch{return null}
    }}),
    writeFile(name,data){assert.equal(name,'turn.wasm');core=Buffer.from(data)}
  })
  if(result.error)throw Error(result.stderr.toString())
  function assemble(bytes){
    const result=Buffer.concat([core,data(bytes,extra)])
    const module=new WebAssembly.Module(result)
    assert.equal(WebAssembly.Module.imports(module).length,0)
    const w=new WebAssembly.Instance(module).exports
    w.init()
    assert.equal(w.memory.buffer.byteLength,pages*65536)
    return result
  }
  return {profile,scan,mask,bytes:assemble(original),replaceJog(kernel){
    assert.equal(hash(kernel),jog,'Unexpected Jog module')
    return assemble(kernel)
  }}
}

async function main(){
  const [dir,only,...rest]=process.argv.slice(2)
  if(!dir||rest.length||only!==undefined&&!turnProfiles.includes(only))
    throw Error('node turn-build.mjs NEW_DIRECTORY [r2|stock]')
  const {eyeSlice}=await import('../../../tools/ink-scenes/sources.mjs')
  mkdirSync(dir)
  for(const profile of only?[only]:turnProfiles){
    const build=await buildTurn(profile),{kernel}=eyeSlice(profile)
    for(const [name,b] of [[profile+'.wasm',build.bytes],[profile+'-jog.wasm',build.replaceJog(kernel)]]){
      writeFileSync(join(dir,name),b,{flag:'wx'})
      console.log(JSON.stringify({profile,name,scan:build.scan,mask:build.mask,bytes:b.length,sha256:hash(b)}))
    }
  }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main()
