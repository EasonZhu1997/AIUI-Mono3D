// In an opaque native 1x pass, nonzero RGBA and positive inverse depth
// have identical coverage (moon/raster.mbt). Ink keeps that invariant.
function opaqueEdges1x(depth,rgba,ink,factor,left,top,right,bottom){
  const min=Math.min
  let edges=0
  for(let y=top;y<bottom;y++){
    const row=y*480,up=y?480:0,down=y<351?480:0
    let p=row+left,end=row+right
    // Trim only empty groups at the two ends. Keep holes and disjoint
    // meshes inside, and read neighbors beyond the write clip.
    while(p+4<=end&&!(rgba[p]|rgba[p+1]|rgba[p+2]|rgba[p+3]))p+=4
    while(p+4<=end&&!(rgba[end-1]|rgba[end-2]|rgba[end-3]|rgba[end-4]))end-=4
    if(p===end)continue
    // Multiplication by factor >= 1 preserves order, so only the least
    // neighbor matters. Clamp missing neighbors to z (never an edge).
    let z=depth[p],before=p===row?z:depth[p-1]
    for(;p<end;p++){
      const next=p===row+479?z:depth[p+1]
      if(z&&z>min(before,next,depth[p-up],depth[p+down])*factor){
        rgba[p]=ink
        edges++
      }
      before=z
      z=next
    }
  }
  return edges
}

// One 2x output-pixel neighborhood spans two samples in each direction.
// Skip empty groups at the row ends only. There is no transparent-write
// flag here, so check the byte mask even when inverse depth is positive.
function sampleEdges2x(depth,mask,ink,factor){
  const words=new Uint32Array(mask.buffer,mask.byteOffset,mask.length/4)
  let edges=0
  for(let row=0;row<mask.length;row+=960){
    let p=row,end=row+960
    while(p<end&&!words[p>>2])p+=4
    while(p<end&&!words[(end>>2)-1])end-=4
    if(p===end)continue
    const up=row?960:0,down=row<mask.length-960?960:0
    const up2=row>=1920?1920:0,down2=row<mask.length-1920?1920:0
    for(;p<end;p++){
      if(!mask[p])continue
      const a=p>row?p-1:p,b=p<row+959?p+1:p
      const c=p>=row+2?p-2:p,d=p<row+958?p+2:p
      if(!mask[a]||!mask[b]||!mask[c]||!mask[d]||
         !mask[p-up]||!mask[p+down]||!mask[p-up2]||!mask[p+down2]||
         depth[p]>Math.min(depth[a],depth[b],depth[c],depth[d],
           depth[p-up],depth[p+down],depth[p-up2],depth[p+down2])*factor){
        mask[p]=ink
        edges++
      }
    }
  }
  return edges
}

// Call after the last draw, BEFORE finish. 1x already has palette RGBA,
// 2x still has a byte per sample. Only write on the near, nonzero side,
// so the support mask, z-buffer and stock lit count stay intact.
// Set rasterOnly only if all writes since begin() went through Mono3D.draw.
export function depthOutline(renderer,{green=245,jump=.04,clip=[0,0,480,352],rasterOnly=false}={}){
  const {scale,scratch,out}=renderer
  if(scale!==1&&scale!==2)throw Error('begin before depthOutline')
  const [left,top,w,h]=clip
  if(!Number.isInteger(green)||green<1||green>255||!Number.isFinite(jump)||jump<0||
     clip.length!==4||![left,top,w,h].every(Number.isInteger)||left<0||top<0||
     w<0||h<0||left+w>480||top+h>352)throw RangeError('outline settings')
  const buffer=renderer.storage(scale),width=480*scale,height=352*scale,n=width*height
  const depth=new Float32Array(buffer,scratch,n),head=scratch+4*n
  const rgba=scale===1?new Uint32Array(buffer,out,n):null
  const right=(left+w)*scale,bottom=(top+h)*scale,factor=1+jump
  // Re-read the frame header and palette after storage() rebinds memory.
  // See begin_frame in moon/scene.mbt. A zero write sets word 2 until begin.
  const header=rgba?new Uint32Array(buffer,head,16+256):null
  const ink=header?header[16+green]:green
  if(rasterOnly===true&&header&&header[0]===out&&header[2]===0)
    return opaqueEdges1x(depth,rgba,ink,factor,left,top,right,bottom)
  const step=rgba?4:1,stride=width*step
  const mask=rgba?new Uint8Array(buffer,out+1,n*4-1):new Uint8Array(buffer,head,n)
  if(rasterOnly===true&&scale===2&&w===480&&h===352)
    return sampleEdges2x(depth,mask,ink,factor)
  let edges=0
  for(let y=top*scale;y<bottom;y++){
    for(let x=left*scale,p=y*width+x;x<right;x++,p++){
      const k=p*step
      if(!mask[k])continue
      const z=depth[p]
      // Sample up to one output pixel away. Read across the write clip,
      // but never invent a background beyond the edge of the viewport.
      if((x&&(!mask[k-step]||z>depth[p-1]*factor))||
         (x+1<width&&(!mask[k+step]||z>depth[p+1]*factor))||
         (y&&(!mask[k-stride]||z>depth[p-width]*factor))||
         (y+1<height&&(!mask[k+stride]||z>depth[p+width]*factor))||
         (scale===2&&(
           (x>=2&&(!mask[p-2]||z>depth[p-2]*factor))||
           (x+2<width&&(!mask[p+2]||z>depth[p+2]*factor))||
           (y>=2&&(!mask[p-width*2]||z>depth[p-width*2]*factor))||
           (y+2<height&&(!mask[p+width*2]||z>depth[p+width*2]*factor))))){
        if(rgba)rgba[p]=ink
        else mask[p]=ink
        edges++
      }
    }
  }
  return edges
}
