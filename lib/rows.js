// Optional indexed RGBA rows for small, fixed-view actors. One row consists
// of (x, count) as u8 for widths <=255 or little-endian u16 otherwise,
// followed by count palette indices. Index 0
// is transparent black. Unlike an inter-frame codec every pose is seekable.
const rowsShape = (w,h) => {
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>480||h>352)
    throw new RangeError('expected a 1..480 by 1..352 rectangle')
}

// Build time only. The caller may reuse the same indexed plane on each call.
export function bakeRows(width,height,count,draw,maxBytes=32*1024*1024){
  rowsShape(width,height)
  if(!Number.isInteger(count)||count<1||count>65535||
      !Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>0xffffffff||
      typeof draw!=='function') throw new RangeError('invalid row clip')
  const offsets=[0],frames=[]
  const row=new Uint8Array((width+4)*height)
  for(let i=0;i<count;i++){
    const px=draw(i)
    if(!(px instanceof Uint8Array)||px.length!==width*height)throw new RangeError('indexed plane')
    let p=0
    for(let y=0;y<height;y++){
      const base=y*width
      let x=0,end=width
      while(x<width&&!px[base+x])x++
      while(end>x&&!px[base+end-1])end--
      const n=end-x
      if(!n)x=0
      row[p++]=x
      if(width>255)row[p++]=x>>8
      row[p++]=n
      if(width>255)row[p++]=n>>8
      row.set(px.subarray(base+x,base+end),p)
      p+=n
    }
    if(offsets[i]+p>maxBytes)throw new RangeError('row budget exceeded')
    offsets.push(offsets[i]+p)
    frames.push(row.slice(0,p))
  }
  const data=new Uint8Array(offsets[count])
  frames.forEach((frame,i)=>data.set(frame,offsets[i]))
  return {width,height,count,offsets,data}
}

// One decoder for scenes sharing a palette. Pass the trusted rows.wasm kernel
// distributed with this module. The target is caller-owned, e.g. ImageData.data.
export async function createRowDecoder(kernel,palette){
  if(!(palette instanceof Uint8Array)||palette.length!==1024||
     (palette[0]|palette[1]|palette[2]|palette[3]))throw new RangeError('expected 256 RGBA colours with transparent slot 0')
  const memory=new WebAssembly.Memory({initial:22,maximum:22})
  const module=await WebAssembly.instantiate(kernel,{env:{memory}})
  const {pairs,paint}=(module.instance||module).exports
  const bytes=new Uint8Array(memory.buffer)
  bytes.set(palette,2048)
  pairs()
  return function decode({width,height,count,offsets,data},index,target){
    rowsShape(width,height)
    if(!Number.isInteger(index)||index<0||index>=count||
       !(data instanceof Uint8Array)||!offsets||offsets.length!==count+1)
      throw new RangeError('bad row index')
    const start=offsets[index],stop=offsets[index+1],length=stop-start
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(stop)||start<0||
       stop>data.length||length<(width>255?4:2)*height||length>(width+4)*height)
      throw new RangeError('bad row bounds')
    if(!(target instanceof Uint8Array||target instanceof Uint8ClampedArray)||
       target.byteLength!==4*width*height)throw new RangeError('wrong RGBA target size')
    bytes.set(data.subarray(start,stop),4096)
    if(!paint(4096+length,width,height))throw new RangeError('invalid row data')
    new Uint8Array(target.buffer,target.byteOffset,target.byteLength)
      .set(bytes.subarray(196608,196608+target.byteLength))
    return target
  }
}
