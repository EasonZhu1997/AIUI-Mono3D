// Current clip only. Keep native 8-bit palette indices, never RGBA snapshots.
// The fixed render surfaces and the palette do not count towards this budget.
const allocatePose=n=>new Uint8Array(n)
export class PoseCache {
  constructor({limit=8*1024*1024, allocate=allocatePose}={}){
    if(!Number.isSafeInteger(limit)||limit<0||typeof allocate!=='function')throw RangeError('cache budget')
    this.limit=limit;this.allocate=allocate;this.blocked=this.disposed=false
    this.peak=this.epoch=0;this.lastError=null
    this.reset()
  }
  reset(){
    this.epoch++
    this.frames=[]; this.filled=this.cursor=this.bytes=this.count=this.size=0
    this.pools=null;this.reserved=0
    this.active=false
  }
  start(count,size){
    if(!Number.isSafeInteger(count)||!Number.isSafeInteger(size)||count<1||size<1)throw RangeError('clip')
    this.reset()
    if(this.blocked||count>Math.floor(this.limit/size))return false
    this.count=count;this.size=size;this.active=true
    return true
  }
  pressure(){
    this.reset()
    // Avoid immediately rebuilding after allocation failure or a host signal.
    this.blocked=true
  }
  resume(){
    if(this.disposed||!this.blocked)return false
    this.blocked=false
    return true
  }
  dispose(){
    this.pressure()
    this.disposed=true
    this.allocate=null
  }
  stats(){
    const {bytes,peak,blocked,lastError,disposed}=this
    return {bytes,peak,blocked,lastError,disposed}
  }
  get ready(){return this.active&&this.filled===this.count}
  // Borrowed read-only by convention. Never mutate or retain across clips.
  get(index){
    return Number.isInteger(index)&&index>=0&&index<this.count?this.frames[index]:undefined
  }
  next(){
    if(!this.active)return -1
    while(this.cursor<this.count&&this.frames[this.cursor])this.cursor++
    return this.cursor<this.count?this.cursor:-1
  }
  // Custom allocators may pool disjoint views. Charge the backing storage
  // once and reject overlaps before overwriting a previously saved frame.
  reserve(slot){
    if(!this.pools)this.pools=new Map()
    const {buffer,byteOffset:start,byteLength:size}=slot
    let spans=this.pools.get(buffer)
    if(!spans){
      this.reserved+=buffer.byteLength
      if(this.reserved>this.limit)throw RangeError('pool budget')
      spans=[]
      this.pools.set(buffer,spans)
    }
    for(const prior of spans){
      if(start<prior.byteOffset+prior.byteLength&&prior.byteOffset<start+size)
        throw RangeError('overlapping poses')
    }
    spans.push(slot)
  }
  put(index,bytes){
    if(!this.active||this.get(index))return false
    if(!Number.isInteger(index)||index<0||index>=this.count||!(bytes instanceof Uint8Array)||bytes.byteLength>this.size)throw RangeError('pose')
    const token=this.epoch
    try{
      const slot=this.allocate(bytes.byteLength)
      if(token!==this.epoch)return false
      if(!(slot instanceof Uint8Array)||slot.byteLength!==bytes.byteLength||slot.buffer===bytes.buffer)
        throw RangeError('allocation')
      if(this.allocate!==allocatePose)this.reserve(slot)
      slot.set(bytes)
      this.frames[index]=slot;this.filled++;this.bytes+=slot.byteLength
      this.peak=Math.max(this.peak,this.bytes)
      return true
    }catch(e){
      if(token===this.epoch){this.lastError=e;this.pressure()}
      return false
    }
  }
}
