import { createDynamicPlayer } from '../../lib/dynamic.js'
import { createSpatialLayer } from '../../lib/spatial.js'
import { submitContext } from '../../lib/host-capabilities.js'

// Misa adapter. The engine itself has no mesh layout or Canvas dependency.
export async function livePlayer({ctx,clips,kernel,model,first=6,spatial,...options}){
  if(model.byteLength!==971616)throw Error('model size')
  const memory=new WebAssembly.Memory({initial:42,maximum:42})
  const instance=await WebAssembly.instantiate(kernel,{env:{memory}})
  const wasm=(instance.instance||instance).exports
  new Uint8Array(memory.buffer,4096,971600).set(new Uint8Array(model,16))
  wasm.begin()
  return createDynamicPlayer({...options,clips,first,open(clip){
    const {width:w,height:h,x,y,start}=clip
    const layer=spatial&&createSpatialLayer(ctx,clip,spatial)
    const picture=ctx.createImageData(w,h)
    const drawBytes=new Uint8Array(picture.data.buffer,picture.data.byteOffset,picture.data.byteLength)
    const mono=new Uint8Array(memory.buffer,1940000,clip.maxBytes)
    const rgba=new Uint8Array(memory.buffer,2000000,w*h*4)
    function expand(frame){
      if(frame.buffer!==mono.buffer)mono.set(frame)
      wasm.expand(frame.byteLength,w*h)
      drawBytes.set(rgba)
    }
    return {
      render(i){
        const length=wasm.render(start+i,x,y,w,h)
        return mono.subarray(0,length)
      },
      change(i,prev){return wasm.change(start+i,start+prev)},
      compose:layer&&layer.compose,
      pressure:layer&&layer.pressure,
      close:layer&&layer.dispose,
      prepare:layer&&layer.canPrepare?(frame,i)=>{
        if(layer.canPrepare){expand(frame);layer.prepare(picture,i)}
      }:null,
      present(frame,i,fresh){
        if(layer&&layer.use(i))return
        expand(frame)
        if(layer)return layer.upload(picture)
        if(fresh)ctx.clearRect(0,0,480,352)
        ctx.putImageData(picture,x,y)
        submitContext(ctx)
      }
    }
  }})
}
