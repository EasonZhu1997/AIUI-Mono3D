// Model a synchronous native upload, including partial clears and placement.
// Measure traffic in correctness passes only. The timed passes use the same
// compositor without intercepting writes to individual ImageData objects.
import assert from 'node:assert/strict'
import {eyeLayout} from '../examples/characters/misa-360/direct.js'

const {width,height}=eyeLayout
export const planeBytes=width*height*4
export const view=v=>Buffer.from(v.buffer,v.byteOffset,v.byteLength)
export const depth=w=>Buffer.from(w.memory.buffer,eyeLayout.depth,planeBytes)
export const color=w=>Buffer.from(w.memory.buffer,eyeLayout.rgba,planeBytes)

export function transferStage(trace=true){
  const pixels=new Uint8ClampedArray(planeBytes).fill(91),native=new WeakSet()
  const traffic={alloc:0,allocated:0,sets:0,fullSets:0,setBytes:0,fills:0,fillBytes:0,
    puts:0,putBytes:0,clears:0,clearBytes:0,flushes:0}
  function bounds(x,y,w,h){
    assert(x>=0&&y>=0&&w>0&&h>0&&x+w<=width&&y+h<=height)
  }
  return {traffic,pixels,native,
    createImageData(w,h){
      const data=new Uint8ClampedArray(w*h*4)
      if(trace){
        native.add(data.buffer)
        traffic.alloc++;traffic.allocated+=data.byteLength
        data.set=function(src,offset){
          traffic.sets++;traffic.setBytes+=src.byteLength
          if(src.byteLength===planeBytes)traffic.fullSets++
          Uint8ClampedArray.prototype.set.call(this,src,offset)
        }
        data.fill=function(value,start=0,end=this.length){
          traffic.fills++;traffic.fillBytes+=end-start
          return Uint8ClampedArray.prototype.fill.call(this,value,start,end)
        }
      }
      return {w,h,width:w,height:h,data}
    },
    clearRect(x=0,y=0,w=width,h=height){
      if(trace){bounds(x,y,w,h);traffic.clears++;traffic.clearBytes+=w*h*4}
      if(w===width)pixels.fill(0,y*width*4,(y+h)*width*4)
      else for(let i=0,dst=(y*width+x)*4;i<h;i++,dst+=width*4)pixels.fill(0,dst,dst+w*4)
    },
    putImageData({w,h,data},x,y){
      if(trace){
        bounds(x,y,w,h)
        assert.equal(data.byteLength,w*h*4)
        traffic.puts++;traffic.putBytes+=w*h*4
      }
      for(let i=0,dst=(y*width+x)*4;i<h;i++,dst+=width*4)
        pixels.set(data.subarray(i*w*4,(i+1)*w*4),dst)
    },
    flush(){traffic.flushes++}
  }
}

// As in the single-page example, the display angle may be rounded for text,
// never for painting. The input records are independent of callback speed.
export function turnInputs({count=720,turn=true,zoom=.95,all=false}={}){
  return Array.from({length:count},(_,i)=>{
    const t=i/48,id=all?Math.floor(t/6)%8:6,seconds=all?t%6:t
    const yaw=((90+(turn?t*24:0))%360)*Math.PI/180
    return [id,seconds,yaw,0,zoom]
  })
}
