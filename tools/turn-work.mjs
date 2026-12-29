// Offline instrumentation of the actual selected Wasm. Counters are added
// to a separate copy, never linked into either measurement page.
import assert from 'node:assert/strict'
import {turnProfiles} from '../examples/characters/misa-eye-v3/turn-build.mjs'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import wabtFactory from './ink-scenes/node_modules/wabt/index.js'
import {hash} from './ink-scenes/codec.mjs'
import {eyeSlice} from './ink-scenes/sources.mjs'
import {color,depth} from './raster-transfer-fixtures.mjs'

const [dir,name,...extra]=process.argv.slice(2)
if(!dir||extra.length||name!==undefined&&!turnProfiles.includes(name))
  throw Error('node tools/turn-work.mjs TURN_BUILD_DIRECTORY [r2|stock]')
const wabt=await wabtFactory()
const open=b=>new WebAssembly.Instance(new WebAssembly.Module(b)).exports
const counters=['indices','zTests','paletteReads','casts','floatTrunc','ceil']
function instrument(bytes){
  let p=8
  while(p<bytes.length&&bytes[p]!==11){
    p++
    let n=0,shift=0
    do{n|=(bytes[p]&127)<<shift;shift+=7}while(bytes[p++]&128)
    p+=n
  }
  assert.equal(bytes[p],11)
  const m=wabt.readWasm(Uint8Array.from(bytes.subarray(0,p)),{readDebugNames:false})
  const raw=m.toText({foldExprs:false,inlineExport:false}).trimEnd()
  m.destroy()
  assert(raw.endsWith(')'))
  const globals=counters.map(n=>'(global $'+n+' (export "'+n+'") (mut i32) (i32.const 0))').join('\n')
  const add=n=>'(global.set $'+n+' (i32.add (global.get $'+n+') (i32.const 1)))'
  const count=(n,base,size)=>'(if (i32.lt_u (i32.sub (local.get $addr) (i32.const '+base+')) (i32.const '+size+')) (then '+add(n)+'))'
  // Count effective addresses. Stock uses explicit base additions and R2
  // includes Wasm offsets. Palette reads occur once per accepted fragment.
  const helper='(func $loadAddress (param $p i32) (param $offset i32) (result i32) (local $addr i32)'+
    '(local.set $addr (i32.add (local.get $p) (local.get $offset)))'+
    count('indices',220000,12000)+count('zTests',280000,675840)+count('paletteReads',3072,1024)+' (local.get $p))'
  const wat=raw.slice(0,-1).replace(/^(\s*)([if]32\.load)(?: offset=(\d+))?(?=\s|\))/gm,
    (s,space,op,offset)=>space+'i32.const '+(offset??0)+' call $loadAddress '+s.trim())
    .replace(/^(\s*)(i32\.trunc(?:_sat)?_f32_s|f32\.trunc|f32\.ceil)\b/gm,
      (s,space,op)=>space+add(op==='f32.trunc'?'floatTrunc':op==='f32.ceil'?'ceil':'casts')+' '+op)+
    '\n'+globals+'\n'+helper+')'
  const parsed=wabt.parseWat('eye-counter.wat',wat)
  const binary=parsed.toBinary({}).buffer
  parsed.destroy()
  return open(Buffer.concat([binary,bytes.subarray(p)]))
}
const round=n=>Math.round(n*100)/100
const average=(w,n)=>Object.fromEntries(counters.map(k=>[k==='indices'?'faces':k,
  round(w[k].value/n/(k==='indices'?3:1))]))
function run(before,after,hz,side){
  const pair=[before,after].map(bytes=>{
    const plain=open(bytes),meter=instrument(bytes)
    plain.init();meter.init()
    for(const k of counters)meter[k].value=0
    return {plain,meter}
  })
  const n=side?150:hz*15
  for(let i=0;i<n;i++){
    const t=side?i/60:i/hz,yaw=Math.PI/2+(side?0:t*Math.PI*24/180)
    const row=900+Math.floor(t*60+1e-6)%150
    const args=[row,Math.cos(yaw),Math.sin(yaw),1,0,hz===48?.95:1.025]
    const draw=w=>w.present?w.present(...args,side):w.render(...args,480,352)
    let first
    for(const {plain,meter} of pair){
      const p=draw(plain)
      assert.equal(draw(meter),p)
      if(!first)first=plain
      for(const w of [plain,meter]){
        assert(color(first).equals(color(w)),'RGBA '+i)
        assert(depth(first).equals(depth(w)),'depth '+i)
      }
    }
  }
  for(const {meter:w} of pair){
    assert.equal(w.indices.value%3,0)
    assert(w.indices.value>=300*n&&w.indices.value<=3000*n)
    assert(w.zTests.value>=w.paletteReads.value&&w.paletteReads.value>0)
  }
  const [base,trial]=pair.map(({meter})=>average(meter,n))
  assert(trial.casts<base.casts&&trial.floatTrunc>0)
  return {hz,scene:side?'cold fixed':'turn',frames:n,base,trial}
}
for(const profile of name?[name]:turnProfiles){
  const {kernel}=eyeSlice(profile),trial=readFileSync(join(dir,profile+'-jog.wasm'))
  for(const hz of [44,48])for(const fixed of [true,false]){
    const result=run(kernel,trial,hz,fixed)
    const {base,trial:after}=result
    if(profile==='r2'&&!fixed){
      assert(after.faces<base.faces&&after.zTests<base.zTests&&after.paletteReads<base.paletteReads)
    }else{
      assert.equal(after.faces,base.faces)
      assert.equal(after.zTests,base.zTests)
      assert.equal(after.paletteReads,base.paletteReads)
    }
    console.log(JSON.stringify({profile,original:hash(kernel),module:hash(trial),...result}))
  }
}
