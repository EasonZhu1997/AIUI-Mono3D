import {bindSubmission} from './host-capabilities.js'

// Compile pixel-centre sampling once. A putImageData call ignores canvas
// transforms and clips, so the actual upload must fit the borrowed rectangle.
function stageAxis(n,start,size,position,anchor,scale,stride){
  const indices=new Int32Array(size)
  for(let i=0;i<size;i++){
    const j=Math.floor((start+i+.5-position)/scale+anchor*n)
    indices[i]=j>=0&&j<n?j*stride:-1
  }
  return indices
}

// Two disjoint crops that exactly tile the viewport own every destination
// sample. In that case copying transparent zero is itself the required clear.
function splitStage(layers,width,height){
  if(layers.length!==2)return false
  const a=layers[0].crop,b=layers[1].crop
  return a.width*a.height+b.width*b.height===width*height&&
    (a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y)
}

function stageBlit(layer,order,dst,width,s,split){
  const {transform:t,anchor:a,crop:r,z}=layer
  const left=r.x*s,top=r.y*s
  const cols=stageAxis(480*s,left,r.width*s,t.x*s,a.x,t.scale,1)
  const rows=stageAxis(352*s,top,r.height*s,t.y*s,a.y,t.scale,480*s)
  // Check the actual pixel-centre map, including fractional anchors and
  // clipping. Do not assume a unit transform always maps consecutive words.
  const full=split&&cols[0]>=0&&cols.every((x,i)=>x===cols[0]+i)&&rows.every(y=>y>=0)
  let last,src
  return {layer,order,z,full,paint(bytes){
    // ABI 1 clears to transparent zero and draws only opaque colours.
    // A reused actor's output is borrowed only until its next frame().
    // Growing Wasm memory may detach a view without changing its identity.
    if(bytes.byteLength!==480*352*4*s*s)throw RangeError('Unexpected character scale')
    if(bytes!==last){
      src=new Uint32Array(bytes.buffer,bytes.byteOffset,480*352*s*s)
      last=bytes
    }
    if(full){
      // No temporary subarray views in the hot loop, even at 2x.
      for(let j=0,out=top*width+left;j<rows.length;j++,out+=width){
        let from=rows[j]+cols[0],to=out,end=from+cols.length
        for(;from+3<end;from+=4,to+=4){
          dst[to]=src[from];dst[to+1]=src[from+1]
          dst[to+2]=src[from+2];dst[to+3]=src[from+3]
        }
        for(;from<end;from++)dst[to++]=src[from]
      }
      return
    }
    for(let j=0;j<rows.length;j++){
      const offset=rows[j]
      if(offset<0)continue
      let out=(top+j)*width+left
      for(let i=0;i<cols.length;i++,out++){
        const x=cols[i]
        if(x<0)continue
        const colour=src[offset+x]
        if(colour)dst[out]=colour
      }
    }
  }}
}

export function stageSurface(ctx,scene,resolve,host,splitCopy=!resolve){
  if(typeof splitCopy!=='boolean')throw TypeError('Stage split copy')
  const {x,y,width,height}=scene.viewport
  const {allowed,submit}=bindSubmission(ctx,host,{upload:true,live:true})
  if(!allowed||typeof ctx?.putImageData!=='function')
    throw TypeError('Stage needs putImageData')
  const image=typeof ctx.createImageData==='function'?ctx.createImageData(width,height):
    typeof ImageData==='function'?new ImageData(width,height):null
  if(image?.data?.byteLength!==width*height*4||
     (image.width??width)!==width||(image.height??height)!==height)
    throw RangeError('Stage ImageData size')
  const s=resolve?2:1
  const pixels=resolve?new Uint8ClampedArray(width*height*16):image.data
  const words=new Uint32Array(pixels.buffer,pixels.byteOffset,width*height*s*s)
  const [layer]=scene.layers,t=layer.transform
  const single=scene.ownsSurface&&scene.layers.length===1&&t.scale===1&&
    t.x===layer.anchor.x*480&&t.y===layer.anchor.y*352&&
    layer.crop.width===480&&layer.crop.height===352
  const split=splitCopy&&splitStage(scene.layers,width,height)
  const plans=single?[{layer,paint:bytes=>pixels.set(bytes)}]:
    scene.layers.map((l,i)=>stageBlit(l,i,words,width*s,s,split)).sort((a,b)=>a.z-b.z||a.order-b.order)
  const upload=()=>ctx.putImageData(image,x,y)
  return {plans,begin:single||plans.every(p=>p.full)?null:()=>words.fill(0),bytes:image.data.byteLength+(resolve?pixels.byteLength:0),
    put:resolve?()=>{resolve(pixels,image.data,width);upload()}:upload,
    submit}
}
