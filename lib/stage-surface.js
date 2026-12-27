import {bindDisplay,probeContext,submitContext} from './host-capabilities.js'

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

function stageBlit(layer,order,dst,width,s){
  const {transform:t,anchor:a,crop:r,z}=layer
  const left=r.x*s,top=r.y*s
  const cols=stageAxis(480*s,left,r.width*s,t.x*s,a.x,t.scale,1)
  const rows=stageAxis(352*s,top,r.height*s,t.y*s,a.y,t.scale,480*s)
  let last,src
  return {layer,order,z,paint(bytes){
    // ABI 1 clears to transparent zero and draws only opaque colours.
    // A reused actor's output is borrowed only until its next frame().
    // Growing Wasm memory may detach a view without changing its identity.
    if(bytes.byteLength!==480*352*4*s*s)throw RangeError('Unexpected character scale')
    if(bytes!==last){
      src=new Uint32Array(bytes.buffer,bytes.byteOffset,480*352*s*s)
      last=bytes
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

export function stageSurface(ctx,scene,resolve,host){
  const {x,y,width,height}=scene.viewport
  const display=bindDisplay(ctx,host)
  if(!(display.capabilities?.putImageData??probeContext(ctx).putImageData))
    throw TypeError('Stage needs putImageData')
  // A host binding owns submission, including an explicit null. For an
  // unbound context keep live replacement without bypassing a legacy mask.
  const submit=typeof host?.bindContext==='function'?()=>display.submit?.():
    display.submit||!host?.probeContext?()=>submitContext(ctx):null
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
  const plans=single?[{layer,paint:bytes=>pixels.set(bytes)}]:
    scene.layers.map((l,i)=>stageBlit(l,i,words,width*s,s)).sort((a,b)=>a.z-b.z||a.order-b.order)
  const upload=()=>ctx.putImageData(image,x,y)
  return {plans,begin:single?null:()=>words.fill(0),bytes:image.data.byteLength+(resolve?pixels.byteLength:0),
    put:resolve?()=>{resolve(pixels,image.data,width);upload()}:upload,
    submit}
}
