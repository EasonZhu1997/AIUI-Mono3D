// Native Gym ABI 1. The private character exposes its RGBA view after
// render. Only restore both completed planes in that same, live heap.
// The room has lines across the whole screen. Keep an exact reference,
// then save one differing span per scanline, including depth-only writes.
const layout={width:480,height:352,pose:6000,depth:280000,rgba:960000,heap:25*65536}
const count=layout.width*layout.height
const budget=16*1024*1024

function sameValues(saved,input){
  if(saved.length!==input?.length)return false
  for(let i=0;i<saved.length;i++)if(!Object.is(saved[i],input[i]))return false
  return true
}

// The optional integer scanner has no imports and never touches the actor.
// Its entire fixed memory, including scratch and pack space, counts against
// the cycle budget. Rebuild the embedded bytes from rope-spans.wat with
// tools/ink-scenes/rebuild.mjs. Old engines keep the original scalar path.
const scanBytes=62*65536
let spanModule
function makeSpanBase(rgba,depth,available){
  if(available<scanBytes)return
  let instance
  try{
    if(typeof WebAssembly.Module!=='function'||typeof WebAssembly.Instance!=='function')return
    spanModule??=new WebAssembly.Module(Uint8Array.from([0,97,115,109,1,0,0,0,1,5,1,96,0,1,127,3,2,1,0,5,4,1,1,62,62,7,17,2,6,109,101,109,111,114,121,2,0,4,115,99,97,110,0,0,10,167,2,1,164,2,1,6,127,3,64,32,0,33,1,32,0,65,128,15,106,33,0,32,0,33,2,2,64,2,64,3,64,32,1,41,3,0,32,1,41,3,128,192,82,133,32,1,41,3,8,32,1,41,3,136,192,82,133,132,32,1,41,3,128,160,41,32,1,41,3,128,224,123,133,32,1,41,3,136,160,41,32,1,41,3,136,224,123,133,132,132,80,69,13,1,32,1,65,16,106,33,1,32,1,32,2,73,13,0,12,2,11,11,3,64,32,2,65,16,107,33,2,32,2,41,3,0,32,2,41,3,128,192,82,133,32,2,41,3,8,32,2,41,3,136,192,82,133,132,32,2,41,3,128,160,41,32,2,41,3,128,224,123,133,32,2,41,3,136,160,41,32,2,41,3,136,224,123,133,132,132,80,13,0,11,32,2,65,16,106,32,1,107,33,4,32,3,65,128,128,165,1,106,33,5,32,5,32,1,65,2,118,54,2,0,32,5,32,4,65,2,118,54,2,4,32,5,65,8,106,33,5,32,5,32,1,65,128,192,210,0,106,32,4,252,10,0,0,32,5,32,4,106,32,1,65,128,224,251,0,106,32,4,252,10,0,0,32,3,65,8,106,32,4,65,1,116,106,33,3,11,32,0,65,128,160,41,73,13,0,11,32,3,65,2,118,11]))
    instance=new WebAssembly.Instance(spanModule).exports
  }catch{return}
  const buf=instance.memory.buffer
  if(buf.byteLength!==scanBytes)return
  const base={rgba:new Uint32Array(buf,0,count),depth:new Uint32Array(buf,count*4,count)}
  base.rgba.set(rgba)
  base.depth.set(depth)
  const input=new Uint32Array(buf,count*8,2*count),output=new Uint32Array(buf,count*16)
  base.pack=limit=>{
    input.set(rgba)
    input.set(depth,count)
    const words=instance.scan()
    // The scanner emits at most one run per row. Reserve 192 bytes per
    // view (including its index) in addition to every byte of the backing
    // store. The private run array never aliases a live actor or a host.
    const bytes=words*4+layout.height*2*192
    if(bytes>limit)return
    const packed=output.slice(0,words),runs=[]
    for(let p=0;p<words;){
      const first=packed[p++],n=packed[p++]
      runs.push(first,new Uint32Array(packed.buffer,p*4,n),new Uint32Array(packed.buffer,(p+n)*4,n))
      p+=2*n
    }
    return {runs,bytes}
  }
  return base
}

function difference(base,rgba,depth,limit){
  const spans=new Uint32Array(layout.height*2)
  let size=0,n=0
  for(let i=0;i<count;i+=layout.width){
    let start=i,end=i+layout.width
    while(start<end&&rgba[start]===base.rgba[start]&&depth[start]===base.depth[start])start++
    if(start===end)continue
    while(rgba[end-1]===base.rgba[end-1]&&depth[end-1]===base.depth[end-1])end--
    spans[n++]=start
    spans[n++]=end
    size+=end-start
  }
  const bytes=spans.byteLength+size*8
  if(bytes>limit)return
  const data=new Uint32Array(size*2)
  for(let i=0,p=0;i<n;i+=2){
    for(let k=spans[i];k<spans[i+1];k++){
      data[p++]=rgba[k]
      data[p++]=depth[k]
    }
  }
  return {spans,data,n,bytes}
}

function restore(base,{spans,data,n,runs},rgba,depth){
  rgba.set(base.rgba)
  depth.set(base.depth)
  if(runs){
    for(let j=0;j<runs.length;j+=3){
      rgba.set(runs[j+1],runs[j])
      depth.set(runs[j+2],runs[j])
    }
    return
  }
  for(let i=0,p=0;i<n;i+=2){
    for(let k=spans[i];k<spans[i+1];k++){
      rgba[k]=data[p++]
      depth[k]=data[p++]
    }
  }
}

export function ropeCycle(limit){
  if(!Number.isSafeInteger(limit)||limit<0||limit>budget)throw RangeError('Gym cycle budget')
  let state,bytes=0,hits=0,misses=0,peak=0,blocked=false
  function clear(){
    state=null
    bytes=0
  }
  function stop(){
    clear()
    blocked=true
  }
  function get(actor,view,row,rope,pose){
    if(blocked)return
    if(state&&(state.actor!==actor||state.base&&!state.pixels.byteLength||
      !Object.is(state.yaw,view.yaw)||!sameValues(state.matrix,view.matrix)))clear()
    if(state?.base&&!state.base.rgba.byteLength)return stop()
    const entry=state?.rows?.get(row)
    if(!entry||!Object.is(entry.rope,rope)||!sameValues(entry.pose,pose)){
      misses++
      return
    }
    state.pose.set(pose)
    restore(state.base,entry,state.rgba,state.depth)
    hits++
    return state.pixels
  }
  function save(actor,view,row,rope,pose,pixels){
    if(blocked)return
    // Avoid allocating or scanning a frame on a continuously changing view.
    if(!state){
      state={actor,yaw:view.yaw,matrix:Array.from(view.matrix)}
      return
    }
    if(state.rows?.has(row))return
    if(actor.descriptor.abi!==1||pixels.byteOffset!==layout.rgba||
      pixels.buffer.byteLength!==layout.heap||pixels.byteLength!==count*4||
      state.pixels&&state.pixels!==pixels)return stop()
    try{
      const slot=pose.byteLength+256
      if(!state.base){
        if(8*count+slot>limit)return stop()
        const depth=new Uint32Array(pixels.buffer,layout.depth,count)
        const rgba=new Uint32Array(pixels.buffer,layout.rgba,count)
        const input=new Float32Array(pixels.buffer,layout.pose,336)
        // Preserve cache capacity for applications with a smaller budget.
        const pending=state
        const accelerated=limit===budget?makeSpanBase(rgba,depth,limit-slot):null
        // Host wrappers may deliver a pressure or clear callback synchronously.
        if(state!==pending)return
        const base=accelerated??{depth:depth.slice(),rgba:rgba.slice()}
        state={...state,pose:input,depth,rgba,pixels,rows:new Map(),base}
        bytes=base.pack?scanBytes:8*count
      }
      const room=limit-bytes-slot
      let delta
      if(!state.rows.size)delta={n:0,bytes:0}
      else if(state.base.pack){
        // Only the disposable scanner can fail here. The original actor has
        // already painted both surfaces, so keep them and retire this cache.
        const pending=state,used=bytes
        try{delta=pending.base.pack(room)}
        catch{if(state===pending)stop();return}
        if(state!==pending||bytes!==used)return
      }else delta=difference(state.base,state.rgba,state.depth,room)
      if(!delta)return stop()
      state.rows.set(row,{...delta,rope,pose:new Float32Array(pose)})
      bytes+=slot+delta.bytes
      peak=Math.max(bytes,peak)
    }catch(e){
      if(!(e instanceof RangeError||e?.name==='OutOfMemoryError'||e?.code==='ENOMEM'))throw e
      stop()
    }
  }
  return {get,save,clear,stop,stats:()=>({limit,bytes,hits,misses,peak,blocked,scanner:state?.base?.pack?'i64':state?.base?'scalar':null})}
}
