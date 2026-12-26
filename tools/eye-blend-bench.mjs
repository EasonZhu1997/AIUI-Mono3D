// node tools/eye-blend-bench.mjs <trusted 1121170 source directory>
// --check instead of a directory runs only eight untimed ownership assertions.
// Serial only. Constructor counts and elapsed time use separate runs.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {Clock,eyeKernel,plane} from './playback-fixtures.mjs'
import {createEyePlayback as current} from '../examples/characters/misa-eye-v3/playback.js'
import {eyeLayout} from '../examples/characters/misa-360/direct.js'

if(process.argv.length!==3)throw Error('Supply --check or a trusted 1121170 source directory')
const source=eyeKernel('r2'),stock=eyeKernel('misa-eye-v3')
const borrowed=new Int16Array(stock.memory.buffer,stock.pose(0),324),saved=borrowed.slice()
const fade={blendMs:2000}
function start(create,ctx,blendWasm,observe){
  const host=new Clock()
  const p=create(ctx,source,{host,hz:40,blendWasm,yaw:.31,pitch:-.12,zoom:.91,
    onSubmit:observe?()=>{}:undefined,liveOnly:true})
  p.play(0)
  p.play(6,fade)
  return {host,p}
}
function tick({p,host},i,interval){
  // Interrupt before the fade ends. The cut itself renders at weight zero.
  if(i&&i%interval===0)p.play((6+i/interval)%8,fade)
  else host.wake()
}
function finish({p,host},n){
  const stats=p.stats()
  p.dispose()
  assert.equal(stats.errors,0,stats.lastError?.stack)
  assert.equal(stats.submissions,n+2)
  assert(!host.timer&&!host.raf)
  assert.deepEqual(borrowed,saved)
}

function count(create,n,observe,interval=64){
  // The real sampler, SLERP, quantization and row restoration run unchanged.
  // Only mixer raster and canvas copies are elided. Hash every borrowed pose.
  let buffers=0,views=0,rowSets=0,calls=0
  const hash=createHash('sha256')
  const mix={...stock,render(){
    hash.update(borrowed)
    calls++
    return eyeLayout.rgba
  }}
  const ctx={createImageData:()=>({data:{set(){}}}),putImageData(){},clearRect(){}}
  const Native=globalThis.Int16Array
  class Counter extends Native {
    constructor(...args){
      super(...args)
      if(args[0]===324)buffers++
      else if(args[2]===324)views++
    }
    set(data,offset=0){
      if(this.buffer===borrowed.buffer&&this.byteOffset===borrowed.byteOffset&&data.length===324)rowSets++
      super.set(data,offset)
    }
  }
  try{
    globalThis.Int16Array=Counter
    const r=start(create,ctx,mix,observe)
    buffers=views=rowSets=0 // exclude setup, original row backup and two non-blend draws
    for(let i=0;i<n;i++)tick(r,i,interval)
    finish(r,n)
    assert.equal(calls,n)
  }finally{globalThis.Int16Array=Native}
  return {calls,buffers,bufferBytes:buffers*648,views,rowSets,sha256:hash.digest('hex')}
}

function real(create){
  const ctx=plane(),r=start(create,ctx,stock,false),hash=createHash('sha256')
  const z=Buffer.from(stock.memory.buffer,eyeLayout.depth,ctx.bytes.byteLength)
  const frames=24
  let ms=0
  for(let i=0;i<frames;i++){
    const start=performance.now()
    tick(r,i,8)
    ms+=performance.now()-start
    assert.equal(r.p.stats().writer,'blend')
    assert.deepEqual(borrowed,saved)
    hash.update(ctx.bytes).update(z)
  }
  finish(r,frames)
  assert.equal(ctx.flushes,frames+2)
  return {frames,ms,sha256:hash.digest('hex')}
}

const result={node:process.version}
if(process.argv[2]==='--check'){
  const a=count(current,8,false,4),b=count(current,8,true,4)
  assert.equal(a.sha256,b.sha256)
  assert.equal(a.buffers,3)
  assert.equal(b.buffers,8)
  assert.equal(a.rowSets,8)
  assert.equal(b.rowSets,8)
  result.check={private:a,published:b}
}else{
  const entry=resolve(process.argv[2],'examples/characters/misa-eye-v3/playback.js')
  const {createEyePlayback:base}=await import(pathToFileURL(entry))
  result.actual=[]
  for(const order of [['base','current'],['current','base']]){
    const pair={}
    for(const name of order)pair[name]=real(name==='base'?base:current)
    assert.equal(pair.base.sha256,pair.current.sha256)
    result.actual.push(pair)
  }
  for(const [name,n,observe] of [['private',100000,false],['published',128,true]]){
    const a=count(base,n,observe),b=count(current,n,observe)
    assert.equal(a.sha256,b.sha256)
    assert.equal(a.buffers,n)
    assert.equal(a.rowSets,2*n)
    assert.equal(b.rowSets,n)
    if(observe)assert.equal(b.buffers,n)
    else assert(b.buffers<=3)
    result[name]={base:a,current:b}
  }
}
console.log(JSON.stringify(result,null,2))
