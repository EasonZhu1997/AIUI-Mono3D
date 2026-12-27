// Count issued Wasm operations in private copies, never in the application.
// Decode only the two known public 1x builds checked below.
import assert from 'node:assert/strict'
import {lstatSync,readFileSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {leb} from '../../../examples/characters/misa-360/compile.mjs'
import {studioLines} from '../../../examples/characters/misa-gym/studio.js'
import {gymAssets} from '../../../examples/characters/misa-gym/source.mjs'
import {cameraMatrix} from '../../../lib/orientation.js'
import {digest} from '../../character.mjs'

const stockHash='7e9297489503590f577bf2588a58db81c187f42b46227a32a04267ac365eccb4'
const clippedHash='ffb96664a044435eca6728bc1e01d1871125113022f62e4bcb7a4c7fdd6a7a99'
const motionHash='3626c56e90687062585c44bea0bac54aae2dfbfef0544efd914cc7395b5a1bee'

// No module imports from the supplied project. Reject unknown code before
// interpreting any instruction, allocating a counter or instantiating Wasm.
function project(dir){
  function read(name,sizes){
    const file=join(dir,'assets',name+'.wasm')
    const item=lstatSync(file)
    if(!item.isFile()||!sizes.includes(item.size))throw Error('Unexpected Gym asset')
    return readFileSync(file)
  }
  const boxing=read('boxing',[42066,43065]),hash=digest(boxing)
  if(hash!==stockHash&&hash!==clippedHash)throw Error('Unsupported Gym actor')
  if(digest(read('motion',[338726]))!==motionHash)throw Error('Unexpected Gym motion')
  return {boxing,variant:hash===stockHash?'stock':'clipped'}
}

const instantiate=bytes=>new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
// Projected vertices end at 153600 + 999 * 16. The index table starts at 220000.
const scratch=170000
function observe(raw){
  assert(WebAssembly.validate(raw),'invalid Gym module')
  let at=8
  function next(){
    let x=0,shift=0
    do{x|=(raw[at]&127)<<shift;shift+=7}while(raw[at++]&128)
    return x
  }
  while(raw[at]!==10){assert(at<raw.length);at++;const size=next();at+=size}
  const prefix=raw.subarray(0,++at),length=next(),limit=at+length
  const blocks=[],bodies=[],count=next()
  for(let fn=0;fn<count;fn++){
    const size=next(),start=at,end=at+size
    for(let i=next();i;i--){next();at++}
    const parts=[raw.subarray(start,at)]
    let block
    while(at<end){
      const p=at,op=raw[at++]
      if(op===0xfc){
        const kind=next()
        if(kind===11)assert.equal(next(),0)
        else assert(kind<=7)
      }else if(op===67)at+=4
      else if(op===68)at+=8
      else if(op>=40&&op<=62){next();next()}
      else if([2,3,4,12,13,16,32,33,34,35,36,65,66].includes(op))next()
      else assert([0,1,5,11,15,26,27].includes(op)||op>=69&&op<=196,'opcode '+op)
      if(!block){
        const addr=leb(scratch+4*blocks.length,true)
        // A stack-neutral increment before each straight-line block.
        parts.push(Buffer.from([65,...addr,65,...addr,40,2,0,65,1,106,54,2,0]))
        blocks.push(block={ops:0,div:0,store:0})
      }
      if(![2,3,5,11].includes(op))block.ops++
      if(op===149)block.div++
      if(op===56)block.store++
      parts.push(raw.subarray(p,at))
      if(op<=5||op>=11&&op<=15)block=null
    }
    assert.equal(at,end)
    const body=Buffer.concat(parts)
    bodies.push(leb(body.length),body)
  }
  assert(at===limit&&scratch+4*blocks.length<220000)
  const code=Buffer.concat([leb(count),...bodies])
  const w=instantiate(Buffer.concat([prefix,leb(code.length),code,raw.subarray(limit)]))
  assert.equal(w.abi(),1)
  assert.equal(w.memory.buffer.byteLength,25*65536)
  assert.deepEqual(Array.from(new Uint32Array(w.memory.buffer,8192,2)),[999,1152])
  const counts=new Uint32Array(w.memory.buffer,scratch,blocks.length)
  w.init()
  return {w,counts,read(){
    const result={ops:0,div:0,store:0}
    for(let i=0;i<counts.length;i++)for(const key of ['ops','div','store'])
      result[key]+=blocks[i][key]*counts[i]
    return result
  }}
}

function countWork(stock,{boxing,variant},index){
  const poses=instantiate(stock.motion).memory.buffer,room=studioLines()
  const ref=instantiate(stock.boxing)
  ref.init()
  const scenarios=[
    ['fixed',0,0,0,0,0],['rope',222,0,.005,-.01,.001],['side',238,120,.04,-.11,0],
    ['edge',226,-32,-.07,.16,.03],['outside',239,0,.05,.28,0],
    ['rolled',242,7,.06,-.01,.57],['away',13,0,0,.707,0]]
  const variants=[observe(stock.boxing),observe(boxing)]
  const point=(x,y)=>[(x-240)*5.6/638.4,1.06+(173-y)*5.6/638.4,0]
  function batch(x,y,u,v){
    const a=new Float32Array(380*7)
    for(let k=0;k<380;k++)a.set([...point(x,y),...point(u,v),127],k*7)
    return a
  }
  const synthetic=[1,2,14,15,16,17,18,24,31,32,64,192,350].flatMap(n=>[
    ['full'+n,0,0,0,0,0,batch(43,1,43+n-.125,1)],
    ['exit'+n,0,0,0,0,0,batch(480-n,352-n,479.875,351.875)]
  ])
  synthetic.push(['exit0',0,0,0,0,0,batch(99,75,99,75)])
  for(const n of [0,1,15,16,17,18,24,31,32,64])
    synthetic.push(['partial'+n,0,0,0,0,0,batch(-1.75,353.25-n,n-1.875,353.125)])
  for(const [name,row,yaw,x,y,z,srcRoom=room] of [...scenarios,...synthetic]){
    const view=cameraMatrix([0,0,0,1],[x,y,z,Math.sqrt(1-x*x-y*y-z*z)]),angle=yaw*Math.PI/180
    const render=(w,scene)=>{
      const mem=w.memory.buffer
      new Float32Array(mem,6000,336).set(new Float32Array(poses,row*1344,336))
      new Float32Array(mem,5400,12).set(view)
      if(scene)new Float32Array(mem,269336,srcRoom.length).set(srcRoom)
      w.render(Math.cos(angle),Math.sin(angle),scene?srcRoom.length/7:0,scene&&row>=222?(row-222)*2*Math.PI/30:-1)
    }
    const count=scene=>{
      render(ref,scene)
      return variants.map(({w,counts,read})=>{
        counts.fill(0);render(w,scene)
        for(const [plane,offset] of [['depth',280000],['rgba',960000]]){
          const bytes=buffer=>Buffer.from(buffer,offset,480*352*4)
          assert(bytes(w.memory.buffer).equals(bytes(ref.memory.buffer)),
            name+' '+(scene?'scene':'actor')+' '+plane+' mismatch')
        }
        return read()
      })
    }
    const full=count(true),actor=count(false)
    const a=full[0].ops,b=full[1].ops
    const scene=full.map((v,i)=>v.ops-actor[i].ops)
    console.log(JSON.stringify({project:index,variant,name,total:[a,b],savedPct:+(100*(1-b/a)).toFixed(2),
      actor:actor.map(v=>v.ops),scene,scenePct:scene[0]?+(100*(1-scene[1]/scene[0])).toFixed(2):null,
      div:full.map(v=>v.div),stores:full.map(v=>v.store)}))
  }
}

const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const [source,...dirs]=process.argv.slice(2)
  const usage='node tools/gym-present/actors/work.mjs . <exported project> [...]'
  try{
    if(!dirs.length||!source||source.startsWith('-')||dirs.some(d=>!d||d.startsWith('-'))||
       realpathSync(source)!==realpathSync(fileURLToPath(new URL('../../../',import.meta.url))))throw Error(usage)
    const stock=gymAssets().files
    if(digest(stock.boxing)!==stockHash||digest(stock.motion)!==motionHash)throw Error('Unexpected Gym source')
    const projects=dirs.map(project)
    projects.forEach((input,i)=>countWork(stock,input,i+1))
  }catch(error){
    // Do not expose a filesystem error, stack or input path in a report.
    console.error(error.code==='ERR_ASSERTION'?error.message:
      [usage,'Unexpected Gym asset','Unsupported Gym actor','Unexpected Gym motion','Unexpected Gym source']
        .includes(error.message)?error.message:'Cannot verify local Gym projects')
    process.exitCode=1
  }
}
