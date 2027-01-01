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
export function compareTurn(reference,trial,{compact=false,degrees=1}={}){
  const a=open(reference),b=open(trial)
  const track=w=>Buffer.from(w.memory.buffer,1664000,648*1350)
  const before=Buffer.from(track(a))
  let frames=0,wide=0
  function check(row,yaw,z){
    const args=[row,Math.cos(yaw),Math.sin(yaw),1,0,z],label=args.join(',')
    const p=a.present(...args,false)
    assert.equal(b.turn(...args),p,label)
    if(!p)wide++
    else assert(band(a).equals(band(b)),'band '+label)
    if(!compact||!p){
      assert(color(a).equals(color(b)),'color '+label)
      assert(depth(a).equals(depth(b)),'depth '+label)
    }else{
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
  return {frames,wide}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [reference,trial,mode]=process.argv.slice(2)
  console.log(compareTurn(readFileSync(reference),readFileSync(trial),{compact:mode==='compact'}))
}
