// No optional data is compiled or instantiated. Write verified key data
// only to the reserved motion area of the packaged, initialized kernel.
const motionBase=1664000,tableHeader=112

function decodeForm(bytes,start,end){
  if(bytes.length<tableHeader||bytes.length%16)throw Error('Tai Chi table length')
  const offsets=new Uint32Array(bytes.buffer,bytes.byteOffset,28)
  if(offsets[0]!==tableHeader||offsets[27]!==bytes.length)throw Error('Tai Chi table size')
  const keys=new Uint16Array(bytes.buffer,bytes.byteOffset,bytes.length/2)
  for(let joint=0;joint<27;joint++){
    const begin=offsets[joint],limit=offsets[joint+1]
    if(begin%16||limit%16||limit>bytes.length||begin+32>limit||keys[begin/2]!==start)
      throw Error('Tai Chi joint boundary')
    for(let at=begin/2+8;at<limit/2;at+=8){
      for(let k=0;k<8;k++)keys[at+k]+=keys[at+k-8]
      if(keys[at]<=keys[at-8]||keys[at]>end)throw Error('Tai Chi key order')
    }
    if(keys[limit/2-8]!==end)throw Error('Tai Chi endpoint')
  }
  return offsets
}

export function poseWriter(wasm,kind,clips){
  const forms=kind==='taichi'
  if(!forms&&kind!=='360'&&kind!=='eye')throw Error('Motion format')
  let current=0,activeBytes=0
  // The 112-byte directory is the only mutable part of the core form.
  const first=forms?new Uint32Array(wasm.memory.buffer,motionBase,28).slice():null
  const room=forms?first[27]:150*648
  if(forms&&(first[0]!==tableHeader||room<tableHeader||room%16))throw Error('Core form')
  function address(index){
    return motionBase+(forms?room:index*150*648)
  }
  function clear(){
    if(!current)return
    new Uint8Array(wasm.memory.buffer,address(current),activeBytes).fill(0)
    if(forms)new Uint32Array(wasm.memory.buffer,motionBase,28).set(first)
    activeBytes=current=0
  }
  return {
    get activeBytes(){return activeBytes},
    get current(){return current},
    clear,
    install(index,bytes){
      if(!Number.isInteger(index)||index<0||index>=clips.length)throw RangeError('Motion index')
      if(!index){clear();return}
      const {start,frames}=clips[index]
      const buffer=wasm.memory.buffer
      if(!(bytes instanceof Uint8Array)||bytes.buffer===buffer)throw Error('Expected private motion data')
      let offsets,body=bytes
      if(forms){
        if(!Number.isInteger(start)||!Number.isInteger(frames)||start<1||frames<1||start+frames>9450)
          throw RangeError('Form range')
        // Decode in the verified private assembly buffer. Neither the
        // cache nor the currently playing table is touched on failure.
        offsets=decodeForm(bytes,start,start+frames)
        for(let i=0;i<28;i++)offsets[i]+=room-tableHeader
        body=bytes.subarray(tableHeader)
      }else if(index>7||start!==index*150||frames!==(index===7?300:150)||
          body.length!==frames*648||wasm.pose(start)!==address(index)||
          wasm.pose(start+frames-1)+648!==address(index)+body.length){
        throw Error('Compact motion range')
      }
      // Validate capacity before releasing the last known good action.
      const dest=new Uint8Array(buffer,address(index),body.length)
      clear()
      dest.set(body)
      if(forms)new Uint32Array(buffer,motionBase,28).set(offsets)
      current=index
      activeBytes=body.length
    }
  }
}
