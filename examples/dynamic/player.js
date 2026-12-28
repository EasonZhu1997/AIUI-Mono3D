import { createDynamicPlayer } from '../../lib/dynamic.js'
import { createSpatialLayer } from '../../lib/spatial.js'
import { submitContext } from '../../lib/host-capabilities.js'

// live.ts uses this compact span as scratch, including during prefetch.
// No ImageData or pending compositor job may own a view of this heap.
const liveLayout=Object.freeze({pages:42,model:4096,modelBytes:971600,compact:1940000,rgba:2000000})

// Misa adapter. The engine itself has no mesh layout or Canvas dependency.
export async function livePlayer({ctx,clips,kernel,model,first=6,spatial,surface,...options}){
  if(model.byteLength!==liveLayout.modelBytes+16)throw Error('model size')
  const memory=new WebAssembly.Memory({initial:liveLayout.pages,maximum:liveLayout.pages})
  const instance=await WebAssembly.instantiate(kernel,{env:{memory}})
  const wasm=(instance.instance||instance).exports
  new Uint8Array(memory.buffer,liveLayout.model,liveLayout.modelBytes).set(new Uint8Array(model,16))
  wasm.begin()
  return createDynamicPlayer({...options,clips,first,open(clip){
    const {width:w,height:h,x,y,start}=clip
    const delayed=surface?.retainsUploads===true
    let mono,rgba,picture,data,closed=false
    function bind(){
      const buffer=memory.buffer
      mono=new Uint8Array(buffer,liveLayout.compact,clip.maxBytes)
      rgba=new Uint8Array(buffer,liveLayout.rgba,w*h*4)
    }
    function allocate(){
      const next=ctx.createImageData(w,h),pixels=next?.data
      if(!ArrayBuffer.isView(pixels)||pixels.BYTES_PER_ELEMENT!==1||pixels.byteLength!==w*h*4||
         pixels.buffer===memory.buffer||typeof pixels.set!=='function')throw RangeError('Dynamic image storage')
      picture=next
      data=pixels
    }
    bind()
    allocate()
    const layer=spatial&&createSpatialLayer(ctx,clip,spatial)
    function expand(frame){
      if(closed)return
      if(!data?.byteLength||data!==picture.data)allocate()
      if(closed)return
      if(mono.buffer!==memory.buffer)bind()
      if(frame.buffer!==mono.buffer)mono.set(frame)
      wasm.expand(frame.byteLength,w*h)
      data.set(rgba)
      // A deferred consumer has no completion signal. Hand it independent
      // native storage even when a prefetch immediately follows the upload.
      if(delayed)data=null
    }
    return {
      render(i){
        if(mono.buffer!==memory.buffer)bind()
        const length=wasm.render(start+i,x,y,w,h)
        if(!Number.isInteger(length)||length<0||length>mono.length)throw RangeError('Dynamic span')
        return mono.subarray(0,length)
      },
      change(i,prev){return wasm.change(start+i,start+prev)},
      compose:layer&&layer.compose,
      pressure:layer&&layer.pressure,
      close(){closed=true;picture=data=mono=rgba=null;layer?.dispose()},
      prepare:layer&&layer.canPrepare?(frame,i)=>{
        if(layer.canPrepare){expand(frame);if(!closed)layer.prepare(picture,i)}
      }:null,
      present(frame,i,fresh){
        if(layer&&layer.use(i))return
        expand(frame)
        if(closed)return
        if(layer)return layer.upload(picture)
        if(fresh)ctx.clearRect(0,0,480,352)
        if(!closed)ctx.putImageData(picture,x,y)
        if(!closed)submitContext(ctx)
      }
    }
  }})
}
