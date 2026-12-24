// Same compact layout and fixed camera as misa-4062/render.mjs. The trusted
// local Wasm only receives complete, verified mesh and pose streams.
const vertices=3551,triangles=4062
export const meshBytes=28*vertices+6*triangles
export const poseBytes=628

export async function actor(kernel,bytes){
  const count=(bytes.byteLength-meshBytes)/poseBytes
  if(!Number.isInteger(count)||count<1||count>1350)throw RangeError('invalid Misa clip')
  const base=4096,faces=base+28*vertices,keys=base+meshBytes
  const transformed=base+bytes.byteLength,depth=transformed+16*vertices
  const frameBytes=480*352*4,out=depth+frameBytes
  const pages=Math.ceil((out+frameBytes)/65536)
  const memory=new WebAssembly.Memory({initial:pages,maximum:pages})
  const result=await WebAssembly.instantiate(kernel,{env:{memory}})
  const {begin,pose,raster}=(result.instance||result).exports
  new Uint8Array(memory.buffer).set(bytes,base)
  begin()
  const pixels=new Uint8ClampedArray(memory.buffer,out,frameBytes)
  let image,canvas
  return {
    count,
    frame(index){
      if(!Number.isInteger(index)||index<0||index>=count)throw RangeError('invalid frame index')
      pose(base,vertices,keys+index*poseBytes,transformed)
      raster(transformed,faces,triangles,depth,out)
      return pixels
    },
    paint(ctx,seconds){
      if(ctx!==canvas){image=ctx.createImageData(480,352);canvas=ctx}
      image.data.set(this.frame(Math.floor(seconds*60)%count))
      ctx.putImageData(image,0,0)
    }
  }
}
