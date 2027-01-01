// Compare a live-only turn export against the unchanged full R2 turn kernel.
// The optional short-stride path borrows the depth scratch at 280000.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {color,depth} from './raster-transfer-fixtures.mjs'

function open(bytes){
  const w=new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  w.init()
  assert.equal(w.memory.buffer.byteLength,43*65536)
  return w
}
const band=w=>Buffer.from(w.memory.buffer,2540000,192*352*4)
// Coincident faces from groups 0 and 12 can be visited in opposite
// orders. Force both masks open in these private, disposable instances.
function ties(a,b,half){
  for(const w of [a,b]){
    const mem=w.memory.buffer,pose=new Int16Array(mem,w.pose(900),324)
    pose.fill(0)
    pose[0]=pose[5]=pose[10]=30000
    pose[7]=10780
    new Uint8Array(mem,8208,869*28).fill(0)
    new Uint8Array(mem,202768,128).fill(0).fill(255,0,125)
    new Uint8Array(mem,253184,76*128).fill(255)
    const indices=new Int32Array(mem,220000,3000)
    indices.fill(153600)
    for(let i=0;i<6;i++){
      const [x,y]=[[-.2,0],[.2,0],[0,.3]][i%3]
      new Float32Array(mem,8208+i*28,6).set([x,y,0,0,0,1])
      indices[(i<3?0:12*96)+i%3]=153600+16*i
    }
  }
  let first
  for(const swap of [false,true]){
    for(const w of [a,b])for(let i=0;i<6;i++)
      new Uint16Array(w.memory.buffer,8208+i*28+26,1)[0]=(i<3)!==swap?24:220
    const args=[900,Math.cos(.01),Math.sin(.01),1,0,.95]
    assert.equal(a.present(...args,false),half?b.present(...args,false):b.turn(...args))
    assert(band(a).equals(band(b))&&depth(a).equals(depth(b)),'equal-depth priority')
    if(first)assert(!first.equals(band(a)),'the earlier group must control the color')
    first=Buffer.from(band(a))
  }
}

export function compareTurn(reference,trial,{compact=false,half=false,full=false,light=false,degrees=1}={}){
  assert(Number.isInteger(degrees)&&degrees>0&&[compact,half,full].filter(Boolean).length<=1)
  assert(!light||half)
  const histogram=light?new Float64Array(256):null
  const a=open(reference),w=open(trial)
  // Also exercise present() on a full-only module or before half rows latch.
  const b=full?{...w,turn:(...args)=>w.present(...args,false)}:w
  const track=w=>Buffer.from(w.memory.buffer,1664000,648*1350)
  const before=Buffer.from(track(a))
  let frames=0,wide=0
  function check(row,yaw,z){
    const args=[row,Math.cos(yaw),Math.sin(yaw),1,0,z],label=args.join(',')
    const p=a.present(...args,false)
    assert.equal(b.turn(...args),p,label)
    if(!p)wide++
    else if(half){
      const original=band(a),output=band(b),src=depth(a),dst=depth(b)
      for(let y=0;y<352;y++){
        const pos=(y&~1)*768
        if(!light)assert.equal(output.compare(original,pos,pos+768,y*768,(y+1)*768),0,'row '+label)
        else{
          if(y&1)assert.equal(output.compare(output,pos,pos+768,y*768,(y+1)*768),0,'duplicate '+label)
          for(let i=pos,j=y*768;i<pos+768;i+=4,j+=4){
            if(original[i+3]!==output[j+3])throw Error('coverage '+label)
            // The green channel is the original 8-bit palette index.
            if(original[i+3])histogram[Math.abs(original[i+1]-output[j+1])]++
          }
        }
        if(!(y&1))assert.equal(dst.compare(src,y*1920,(y+1)*1920,y*960,y*960+1920),0,'depth '+label)
      }
    }else assert(band(a).equals(band(b)),'band '+label)
    if(!p||!compact&&!half){
      assert(color(a).equals(color(b)),'color '+label)
      assert(depth(a).equals(depth(b)),'depth '+label)
    }else if(compact){
      const src=depth(a),dst=depth(b)
      for(let y=0;y<352;y++)
        assert.equal(src.compare(dst,y*768,(y+1)*768,y*1920+576,y*1920+1344),0,'depth '+label)
    }
    if(frames++%127===0)for(const save of [true,false]){
      assert.equal(b.present(...args,save),a.present(...args,save))
      assert(color(a).equals(color(b))&&depth(a).equals(depth(b)),'present '+label)
    }
  }
  for(let id=0;id<8;id++)for(const z of [.95,1.025]){
    const row=i=>150*id+i%(id===7?300:150)
    for(let i=0;i<360;i+=degrees)check(row(i),i*Math.PI/180,z)
    for(let k=0;k<32;k++)for(const d of [-1e-6,0,1e-6])
      check(row(k*13),(k+.5)*Math.PI/16+d,z)
    check(row(17),.15,3)
  }
  assert(wide>0&&wide<frames)
  assert(before.equals(track(b)))
  if(!compact)ties(a,b,half)
  if(light){
    const covered=histogram.reduce((s,n)=>s+n)
    assert(covered>0)
    let sum=0,count=0,p95,max
    for(const [delta,n] of histogram.entries()){
      sum+=delta*n
      count+=n
      if(n)max=delta
      if(p95===undefined&&count>=.95*covered)p95=delta
    }
    return {frames,wide,covered,meanAbsolute:sum/covered,p95,max}
  }
  return {frames,wide}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [reference,trial,mode]=process.argv.slice(2)
  console.log(compareTurn(readFileSync(reference),readFileSync(trial),{
    compact:mode==='compact',half:mode==='half'||mode==='light',full:mode==='full',light:mode==='light'
  }))
}
