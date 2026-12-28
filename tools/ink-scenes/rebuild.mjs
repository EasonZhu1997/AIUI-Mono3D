// Recompile only the two inline Wasm functions under test. No Moon SDK
// or arbitrary binary editing. The reference MUST reproduce exactly with
// this encoder before we accept any changes to its two function bodies.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import wabtFactory from 'wabt'

const [stock,output,...rest]=process.argv.slice(2)
if(!stock||!output||rest.length)throw Error('node tools/ink-scenes/rebuild.mjs STOCK_SNAPSHOT --check|NEW_WASM_PATH')
const ref=pathToFileURL(resolve(stock)+'/'),root=new URL('../../',import.meta.url)
const read=(dir,file)=>readFileSync(new URL(file,dir))
const sha=b=>createHash('sha256').update(b).digest('hex')
const original=read(ref,'assets/mono3d.wasm')
assert.equal(sha(original),'d6ab6add121d1cb64c7f7fb9ba6f68b0c990182c2d3bf224b53863935303fd17')
const wabt=await wabtFactory()

function compile(source){
  const wat=wabt.parseWat('module.wat',source)
  try{
    wat.resolveNames()
    wat.validate()
    return Buffer.from(wat.toBinary({}).buffer)
  }finally{wat.destroy()}
}
function leb(n){return n<128?Buffer.from([n]):Buffer.concat([Buffer.from([128|(n&127)]),leb(n>>>7)])}
function reader(b){
  let i=0
  return {get at(){return i},byte(){assert(i<b.length);return b[i++]},
    take(n){const start=i;i+=n;assert(i<=b.length);return b.subarray(start,i)},
    number(){
      let v=0,s=0,z
      do{z=this.byte();v+=(z&127)*2**s;s+=7}while(z>=128)
      return v
    }}
}
function code(b){
  const r=reader(b)
  r.take(8)
  while(r.at<b.length){
    const id=r.byte(),pos=r.at,n=r.number(),end=r.at+n
    if(id===10){
      const blocks=Array.from({length:r.number()},()=>r.take(r.number()))
      assert.equal(r.at,end)
      return {head:b.subarray(0,pos),blocks,tail:b.subarray(end)}
    }
    r.take(n)
  }
  throw Error('Missing code section')
}

// The pinned compiler emitted one-byte alignment hints and signed LEB
// local indices. Limit the decoder to the actual instruction set here.
function moonLocals(b){
  const r=reader(b),out=[]
  let from=0
  for(let i=r.number();i--;){r.number();r.byte()}
  while(r.at<b.length){
    const op=r.byte()
    if(op>=0x20&&op<=0x22){
      const i=r.number()
      assert(i<128)
      if(i>=64){
        out.push(b.subarray(from,r.at-1),Buffer.from([128|i,0]))
        from=r.at
      }
    }else if(op>=2&&op<=4)assert([64,127].includes(r.byte()))
    else if(op===12||op===13||op===65||op===66)r.number()
    else if(op>=40&&op<=62){r.number();r.number()}
    else if(op===67)r.take(4)
    else assert([5,11,27].includes(op)||op>=69&&op<=191,'Unexpected instruction '+op)
  }
  return Buffer.concat([...out,b.subarray(from)])
}
function inline(dir,file,name){
  const text=read(dir,'moon/'+file+'.mbt').toString().replaceAll('\r\n','\n')
  const parts=text.split('extern "wasm" fn '+name+'(')
  assert.equal(parts.length,2)
  return parts[1].split('\n\n')[0].split('\n').filter(line=>line.includes('#|'))
    .map(line=>line.split('#|')[1]).join('\n')
    .replace(/\b([if]\d+\.(?:store|load)\w*(?: offset=\d+)?)(?=\s*\()/g,'$1 align=1')
}
const {head,blocks,tail}=code(original)
for(const [file,name,index] of [['scene','downsample',0],['raster','raster',2]]){
  const old=inline(ref,file,name),next=inline(root,file,name)
  assert.equal(old.split('(local ')[0],next.split('(local ')[0],'Signature changed')
  // The adapter cannot compile changes elsewhere in the Moon source.
  const body=dir=>read(dir,'moon/'+file+'.mbt').toString().replaceAll('\r\n','\n')
    .split('extern "wasm" fn '+name+'(')[0]
  assert.equal(body(root),body(ref))
  const encode=fn=>moonLocals(code(compile('(module (import "env" "memory" (memory 1))\n'+fn+'\n)')).blocks[0])
  assert(encode(old).equals(blocks[index]),'Reference mismatch '+name)
  blocks[index]=encode(next)
}
const payload=Buffer.concat([leb(blocks.length),...blocks.flatMap(b=>[leb(b.length),b])])
// 6d69191 still carries the 0.12.0 module name. Mirror moonc's name
// subsection from the current manifest and leave producers untouched.
const sized=b=>Buffer.concat([leb(b.length),b])
function nameSection(id){
  const moduleName=Buffer.concat([Buffer.from([0]),sized(sized(Buffer.from(id)))])
  return Buffer.concat([Buffer.from([0]),sized(Buffer.concat([sized(Buffer.from('name')),moduleName]))])
}
const oldName=nameSection('airider/mono3d@0.12.0')
assert(tail.subarray(0,oldName.length).equals(oldName),'Unexpected reference name section')
const mod=read(root,'moon/moon.mod').toString().replaceAll('\r\n','\n')
const version=/^version = "(\d+\.\d+\.\d+)"$/m.exec(mod)
assert(version&&/^name = "airider\/mono3d"$/m.test(mod),'Unsupported Moon manifest')
const kernel=Buffer.concat([head,leb(payload.length),payload,
  nameSection('airider/mono3d@'+version[1]),tail.subarray(oldName.length)])
assert(WebAssembly.validate(kernel))
const gym='examples/characters/misa-gym/'
const spans=compile(read(root,gym+'rope-spans.wat').toString())
const embedded='new WebAssembly.Module(Uint8Array.from('+JSON.stringify([...spans])+'))'
assert(read(root,gym+'rope-cache.js').toString().includes(embedded),'Recompile rope-spans.wat with wat2wasm and refresh Uint8Array.from')
if(output==='--check')assert(read(root,'assets/mono3d.wasm').equals(kernel),'Stale kernel')
else writeFileSync(output,kernel,{flag:'wx'})
console.log(JSON.stringify({baseline:sha(original),module:sha(kernel),bytes:kernel.length,
  scanner:sha(spans),scannerBytes:spans.length,verifiedBodies:2}))
