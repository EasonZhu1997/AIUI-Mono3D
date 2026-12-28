// Identical 48 Hz source inputs for both arms. Host time advances motion only.
// Measure outside this clock. Every tick must paint, put and flush real RGBA.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

const eye='examples/characters/misa-eye-v3/'
const size=480*352*4
const Bytes=Uint8ClampedArray
export const sha256=bytes=>createHash('sha256').update(bytes).digest('hex')

export async function loadEye(root){
  const bytes=readFileSync(join(root,eye+'r2.wasm'))
  const {createEyePlayback}=await import(pathToFileURL(join(root,eye+'playback.js')))
  return {createEyePlayback,module:new WebAssembly.Module(bytes),hash:sha256(bytes)}
}

export function traffic(){
  return {allocations:0,allocatedBytes:0,sets:0,setBytes:0,fullSets:0,clears:0,clearBytes:0,
    puts:0,putBytes:0,flushes:0,hits:0,hitSets:0,hitSetBytes:0,hitPutBytes:0}
}

// A synchronous packed upload sink, not a browser. It consumes every byte.
// Unlike a JS compositor this doesn't create one subarray per scan line.
// Count the copy into ImageData separately from the host-side receipt.
export function sink(counts){
  const receipt=new Bytes(size)
  let x=0,y=0,w=0,h=0
  return {
    receipt,puts:0,flushes:0,
    createImageData(width,height){
      const data=new Bytes(width*height*4)
      if(counts){
        counts.allocations++
        counts.allocatedBytes+=data.byteLength
        data.set=function(src,offset){
          Bytes.prototype.set.call(this,src,offset)
          counts.sets++
          counts.setBytes+=src.byteLength
          if(src.byteLength===size)counts.fullSets++
        }
      }
      return {data,width,height}
    },
    clearRect(left,top,width,height){
      if(left||top||width!==480||height!==352)throw Error('Unexpected partial clear')
      receipt.fill(0)
      if(counts){counts.clears++;counts.clearBytes+=size}
    },
    putImageData(picture,left,top){
      x=left;y=top;w=picture.width;h=picture.height
      if(x<0||y<0||x+w>480||y+h>352||picture.data.length!==w*h*4)throw Error('Invalid upload')
      receipt.set(picture.data)
      this.puts++
      if(counts){
        counts.puts++;counts.putBytes+=picture.data.byteLength
        this.upload=picture.data
      }
    },
    flush(){
      this.flushes++
      if(counts)counts.flushes++
    },
    bounds(){return [x,y,w,h]}
  }
}

export function replay(eye,scene,{counts,trace,observe}={}){
  assert.ok(scene==='side'||scene==='turn')
  const ctx=sink(counts),wasm=new WebAssembly.Instance(eye.module).exports
  const turn=scene==='turn'?Math.PI*24/180:0
  let tick=0,time=0,wake=null
  const host={
    now(){return time},
    setTimeout(fn,delay){
      if(wake||!(delay>0))throw Error('Invalid deadline')
      wake=fn
      return 0
    },
    clearTimeout(){wake=null}
  }
  let sets=0,setBytes=0,putBytes=0
  function submitted(frame,result){
    if(counts){
      if(result.hit){
        counts.hits++
        counts.hitSets+=counts.sets-sets
        counts.hitSetBytes+=counts.setBytes-setBytes
        counts.hitPutBytes+=counts.putBytes-putBytes
      }
      sets=counts.sets;setBytes=counts.setBytes;putBytes=counts.putBytes
    }
    observe?.(frame,result,ctx,wasm)
  }
  const player=eye.createEyePlayback(ctx,wasm,{host,hz:48,yaw:Math.PI/2,zoom:.95,turn,trace,
    onSubmit:counts||observe?submitted:null})
  function step(){
    // Deliver at the same source instant independent of machine load.
    // One microsecond of slack avoids early wakes from floating-point sums.
    if(!tick)player.play(6)
    else{
      time=tick*1000/48+.001
      const fn=wake
      wake=null
      fn()
    }
    tick++
  }
  function check(){
    const s=player.stats()
    assert.equal(s.errors,0,s.lastError?.stack)
    for(const n of [s.draws,s.submissions,s.lookups,ctx.puts,ctx.flushes])assert.equal(n,tick)
    assert.equal(s.skipped,0)
    if(turn)assert.equal(s.hits,0)
    else if(tick>=600)assert.ok(s.hits>=tick-154)
    return {draws:s.draws,submits:s.submissions,hits:s.hits,cacheBytes:player.cacheBytes}
  }
  function dispose(){
    player.dispose()
    assert.equal(wake,null)
    assert.equal(player.cacheBytes,0)
    return player.cacheBytes
  }
  return {step,check,dispose}
}

// Audit only JS-visible constructors and methods, separately from timings.
// Native code and engine-internal views are not instrumented. The sink uses
// a captured constructor so that host allocations are reported separately.
export function countViews(run){
  const views={},restore=[]
  const note=name=>{views[name]=(views[name]??0)+1}
  const proto=Object.getPrototypeOf(Uint8Array.prototype)
  try{
    for(const name of ['Uint8Array','Uint8ClampedArray','Int8Array','Int16Array','Uint16Array',
      'Int32Array','Uint32Array','Float32Array','Float64Array','DataView']){
      const ctor=globalThis[name]
      globalThis[name]=new Proxy(ctor,{construct(target,args,newTarget){
        const view=Reflect.construct(target,args,newTarget)
        note(name+(view.buffer===args[0]?'.view':'.storage'))
        return view
      }})
      restore.push(()=>{globalThis[name]=ctor})
    }
    for(const name of ['slice','subarray']){
      const method=proto[name]
      proto[name]=function(...args){
        const result=method.apply(this,args)
        note(name)
        return result
      }
      restore.push(()=>{proto[name]=method})
    }
    run()
    return views
  }finally{for(const undo of restore)undo()}
}
