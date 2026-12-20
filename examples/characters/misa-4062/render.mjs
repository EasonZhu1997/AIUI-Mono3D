import { readFile } from 'node:fs/promises'
const read=file=>readFile(new URL(file,import.meta.url))

// A clip holds one native foreground rectangle for the entire loop.
// x, y, width, height use the 480 x 352 canvas, with no rescaling.
export const motions=[
  ['Hello',150,140,34,148,257],
  ['March',150,189,33,104,258],
  ['Target',150,175,35,120,264],
  ['Knee',150,185,33,112,258],
  ['Curl',150,182,33,116,258],
  ['Open',150,140,35,200,256],
  ['Jog',150,189,31,104,260],
  ['Easy',300,191,34,100,257]
]

export async function misa(){
  const memory=new WebAssembly.Memory({initial:40,maximum:40})
  const {instance}=await WebAssembly.instantiate(await read('raster.wasm'),{env:{memory}})
  const {begin,pose,raster}=instance.exports
  const data=await read('poses.bin')
  const n=3551,m=4062,base=4096,faces=base+28*n,keys=faces+6*m
  const total=motions.reduce((s,c)=>s+c[1],0)
  if(data.length!==keys-base+628*total)throw Error('incorrect Misa data length')
  const vertices=base+data.length,depth=vertices+16*n,out=depth+480*352*4
  const bytes=new Uint8Array(memory.buffer)
  bytes.set(data,base)
  begin()
  const palette=bytes.slice(3072,4096)
  const clips=[]
  let start=0
  for(const [id,count,x,y,width,height] of motions){
    const first=start
    clips.push({id,count,x,y,width,height,draw(index){
      if(!Number.isInteger(index)||index<0||index>=count)throw RangeError('bad pose')
      pose(base,n,keys+(first+index)*628,vertices)
      raster(vertices,faces,m,depth,out)
      const frame=new Uint8Array(width*height)
      // The original 8-bit green value is also the exact RGBA palette index.
      for(let j=0;j<height;j++){
        const src=out+((j+y)*480+x)*4+1
        for(let i=0;i<width;i++)frame[j*width+i]=bytes[src+4*i]
      }
      return frame
    }})
    start+=count
  }
  return {palette,clips}
}
