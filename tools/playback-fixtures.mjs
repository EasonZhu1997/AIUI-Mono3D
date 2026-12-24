import {readFileSync} from 'node:fs'

export function eyeKernel(name='r2'){
  const bytes=readFileSync(new URL('../examples/characters/misa-eye-v3/'+name+'.wasm',import.meta.url))
  return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
}

// Handles may be zero. Removing a callback from the host queue cannot
// prevent a stale copy of its closure from being delivered later.
export class Clock {
  nowMs=0
  timer=null
  raf=null
  now(){return this.nowMs}
  requestAnimationFrame(fn){
    if(this.raf)throw Error('Overlapping display requests')
    this.raf=fn
    return 0
  }
  cancelAnimationFrame(){this.raf=null}
  setTimeout(fn,delay){
    if(this.timer||!(delay>=0))throw Error('Invalid timer')
    this.timer={fn,at:this.nowMs+delay}
    return 0
  }
  clearTimeout(){this.timer=null}
  wake(at=this.timer.at){
    this.nowMs=at
    const {fn}=this.timer
    this.timer=null
    fn()
  }
  pulse(at){
    this.nowMs=at
    const fn=this.raf
    this.raf=null
    fn?.()
  }
  advance(at){
    while(this.timer&&this.timer.at<=at)this.wake()
    this.nowMs=at
  }
}

// Composite the exact dirty rectangles; stale margins fail comparisons.
export function plane(){
  const bytes=new Uint8ClampedArray(480*352*4)
  bytes.fill(255)
  return {bytes,flushes:0,flush(){this.flushes++},
    createImageData(w,h){return {w,h,data:new Uint8ClampedArray(w*h*4)}},
    clearRect(){bytes.fill(0)},
    putImageData({w,h,data},x,y){
      for(let i=0;i<h;i++)
        bytes.set(data.subarray(i*w*4,(i+1)*w*4),((y+i)*480+x)*4)
    }}
}
