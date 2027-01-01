// Same draw call in Node, standalone HTML and Ink. Only the disposable
// XYZ + green stream is projected. Indices and source vertices stay intact.
import {loadMono3D,focalFor,workBytes,pixelBytes} from '../../lib/mono3d.js'
import {createLighting} from '../../lib/lighting.js'
import {transform,product} from '../../lib/matrix.js'

export async function turntable(kernel,bytes,{vertices:count,faces}){
  const length=3*faces
  if(!Number.isInteger(count)||count<3||count>65536||!Number.isInteger(faces)||faces<1||
    faces>10000||bytes.byteLength!==16*count+2*length)throw Error('Invalid mesh size')
  const source=new Float32Array(bytes.buffer,bytes.byteOffset,count*4)
  const vertices=4096,indices=vertices+count*16
  const scratch=indices+Math.ceil(length/2)*4,out=scratch+workBytes(1)
  const pages=Math.ceil((out+pixelBytes)/65536)
  const memory=new WebAssembly.Memory({initial:pages,maximum:pages})
  const target=new Float32Array(memory.buffer,vertices,count*4)
  const triangles=new Uint16Array(memory.buffer,indices,length)
  triangles.set(new Uint16Array(bytes.buffer,bytes.byteOffset+count*16,length))
  if(triangles.some(i=>i>=count))throw Error('Invalid index')
  const renderer=await loadMono3D(kernel,memory,scratch,out)
  const mesh={vertices,count,indices,length,solid:0}
  const light={shader:createLighting(count),space:'eye',ambient:.36,
    lights:[[-.48,.66,.78,.79],[.75,.25,-.53,.42]]}
  let radius=0,halfHeight=0
  for(let i=0;i<source.length;i+=4){
    radius=Math.max(radius,Math.hypot(source[i],source[i+2]))
    halfHeight=Math.max(halfHeight,Math.abs(source[i+1]))
  }
  // Bound near depth and vertical extent for every angle, including tilt.
  const pitch=.11,focal=focalFor()
  const distance=radius+pitch*halfHeight+focal*Math.max(radius/218,(halfHeight+pitch*radius)/156)
  const view=transform(0,0,-distance,pitch)
  return {seconds:10,frame(phase){
    target.set(source)
    renderer.begin()
    renderer.draw(mesh,product(view,transform(0,0,0,0,phase*2*Math.PI)),focal,light)
    renderer.finish()
    return renderer.pixels
  }}
}
