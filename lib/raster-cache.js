// Only complete, independently cleared rasters are reusable. The owner must
// version every input outside the planes. Neither row ids nor hashes are proof
// of equality. Object.is also distinguishes -0 from +0 in camera parameters.
function validToken(value){
  return value!=null&&(typeof value!=='number'||Number.isFinite(value))
}

function renderState(s){
  if(!s)throw RangeError('Raster state')
  const {rgba,depth,width,camera}=s
  if(!(rgba instanceof Uint32Array)||!(depth instanceof Uint32Array)||
     !Number.isSafeInteger(width)||width<=0||!rgba.length||rgba.length!==depth.length||
     (rgba.buffer===depth.buffer&&Math.abs(rgba.byteOffset-depth.byteOffset)<rgba.byteLength)||
     rgba.length%width||!(Array.isArray(camera)||ArrayBuffer.isView(camera))||
     !camera.length||camera.length>64||!validToken(s.geometry)||!validToken(s.material)||
     !validToken(s.lighting)||!validToken(s.depthState)||!validToken(s.generation))
    throw RangeError('Raster state')
  for(let i=0;i<camera.length;i++)if(!Number.isFinite(camera[i]))throw RangeError('Raster camera')
}

function snapshot(s){
  const {rgba,depth,width,geometry,material,lighting,depthState,generation}=s
  return {rgba,depth,width,length:rgba.length,geometry,material,lighting,depthState,generation,
    camera:Array.from(s.camera)}
}

function samePlane(a,b,length){
  return a.buffer===b.buffer&&a.byteOffset===b.byteOffset&&b.length===length
}

function matches(a,b){
  if(!a||a.width!==b.width||!samePlane(a.rgba,b.rgba,a.length)||!samePlane(a.depth,b.depth,a.length)||
     !Object.is(a.geometry,b.geometry)||!Object.is(a.material,b.material)||
     !Object.is(a.lighting,b.lighting)||!Object.is(a.depthState,b.depthState)||
     !Object.is(a.generation,b.generation)||a.camera.length!==b.camera.length)return false
  for(let i=0;i<a.camera.length;i++)if(!Object.is(a.camera[i],b.camera[i]))return false
  return true
}

// A word at a time, including unaligned views, followed by the trailing bytes.
// The index only narrows a search. Every candidate still needs a byte comparison.
function rasterHash(view){
  let hash=2166136261,i=0
  for(;i+4<=view.byteLength;i+=4)hash=Math.imul(hash^view.getUint32(i,true),16777619)
  for(;i<view.byteLength;i++)hash=Math.imul(hash^view.getUint8(i),16777619)
  return hash
}

function sameBytes(a,b){
  if(a.byteLength!==b.byteLength)return false
  let i=0
  for(;i+4<=a.byteLength;i+=4)if(a.getUint32(i,true)!==b.getUint32(i,true))return false
  for(;i<a.byteLength;i++)if(a.getUint8(i)!==b.getUint8(i))return false
  return true
}

// Bounds must cover all nonzero pixels in BOTH planes. Unsigned depth views
// preserve the exact bit patterns. Full-frame hits need no subarray views.
function copyRect(entry,s,restore,prior){
  const {x,y,w,h}=entry,{width}=s
  const source=restore?entry:s,target=restore?s:entry
  let cleared=0
  if(entry.rgba.length===s.rgba.length){
    target.rgba.set(source.rgba)
    target.depth.set(source.depth)
    return 0
  }
  if(restore){
    // Only an exclusive owner may rely on zeroes outside the previous box.
    // Covered pixels are about to be overwritten in both planes.
    if(!prior){target.rgba.fill(0);target.depth.fill(0);cleared=8*target.rgba.length}
    else if(prior.x<x||prior.y<y||prior.x+prior.w>x+w||prior.y+prior.h>y+h){
      const begin=prior.y*width+prior.x,end=begin+(prior.h-1)*width+prior.w
      target.rgba.fill(0,begin,end)
      target.depth.fill(0,begin,end)
      cleared=8*(end-begin)
    }
  }
  const start=y*width+x,stepIn=restore?w:width,stepOut=restore?width:w
  const a=source.rgba,b=source.depth,c=target.rgba,d=target.depth
  // Copy raw words, including any NaN payloads. A subarray per plane per
  // row would allocate hundreds of short-lived views on each eye hit.
  for(let i=0,src=restore?0:start,dst=restore?start:0;i<h;i++,src+=stepIn,dst+=stepOut){
    let j=0
    for(;j+7<w;j+=8){
      c[dst+j]=a[src+j];d[dst+j]=b[src+j]
      c[dst+j+1]=a[src+j+1];d[dst+j+1]=b[src+j+1]
      c[dst+j+2]=a[src+j+2];d[dst+j+2]=b[src+j+2]
      c[dst+j+3]=a[src+j+3];d[dst+j+3]=b[src+j+3]
      c[dst+j+4]=a[src+j+4];d[dst+j+4]=b[src+j+4]
      c[dst+j+5]=a[src+j+5];d[dst+j+5]=b[src+j+5]
      c[dst+j+6]=a[src+j+6];d[dst+j+6]=b[src+j+6]
      c[dst+j+7]=a[src+j+7];d[dst+j+7]=b[src+j+7]
    }
    for(;j<w;j++){
      c[dst+j]=a[src+j]
      d[dst+j]=b[src+j]
    }
  }
  return cleared
}

// A renderer can lend its already packed RGBA output as private scratch.
// Copy depth rows within the same buffer without allocating per-row views,
// then put the packed output back. Neither full plane is ever overwritten.
function savePacked(entry,s,words,crop){
  const {x,y,w,h,rgba,depth}=entry,{width}=s
  rgba.set(crop)
  try{
    const start=(crop.byteOffset-words.byteOffset)/4
    for(let i=0,src=y*width+x,dst=start;i<h;i++,src+=width,dst+=w)
      words.copyWithin(dst,src,src+w)
    depth.set(crop)
  }finally{crop.set(rgba)}
}

// A RangeError from user code can just as easily mean invalid bounds.
// Treat it as pressure only at a checked allocation site or on a known signal.
function exhausted(error){
  try{
    return error?.code==='ENOMEM'||error?.name==='OutOfMemoryError'||
      /^(allocation( failed)?|array buffer allocation failed|out of memory|oom)$/i.test(error?.message)
  }catch{return false}
}

function checkFrame(frame,render){
  if(!Number.isSafeInteger(frame?.serial)||frame.serial<0)throw RangeError('Segment number')
  if(typeof render!=='function')throw TypeError('Raster callback')
}

export class RasterCache {
  constructor({limit=16*1024*1024,adaptive=false}={}){
    if(!Number.isSafeInteger(limit)||limit<0)throw RangeError('Raster cache budget')
    if(typeof adaptive!=='boolean')throw RangeError('Raster cache admission mode')
    this.limit=limit
    this.adaptive=adaptive
    this.queries=this.warmQueries=this.bypassed=this.warmSkips=this.backoffs=this.retries=0
    this.saves=this.savedBytes=this.keyBytes=this.stagedBytes=0
    this.restores=this.restoredBytes=this.clearedBytes=0
    this.peak=this.hits=this.misses=this.carried=this.warmed=this.warmHits=0
    this.nativeSaves=this.nativeSavedBytes=0
    this.warmFailures=this.skippedKeys=this.budgetSkips=this.scale2Clears=this.unchanged=0
    this.blocked=this.disposed=this.busy=false
    this.blockedReason=this.lastError=null
    this.tables=new Map()
    this.clear()
  }
  stats(){
    const {bytes,peak,limit,hits,misses,carried,warmed,warmHits,blocked,blockedReason,lastError,
      warmBlocked,warmFailures,skippedKeys,budgetSkips,scale2Clears,unchanged,disposed}=this
    return {bytes,peak,limit,hits,misses,carried,warmed,warmHits,blocked,blockedReason,lastError,
      adaptive:this.adaptive,queries:this.queries,warmQueries:this.warmQueries,
      requestHitRate:hits+misses?hits/(hits+misses):null,
      queryHitRate:this.queries?hits/this.queries:null,
      bypassed:this.bypassed,warmSkips:this.warmSkips,backoffs:this.backoffs,
      cooldown:this.cooldown,retries:this.retries,saves:this.saves,savedBytes:this.savedBytes,
      keyBytes:this.keyBytes,stagedBytes:this.stagedBytes,restores:this.restores,
      restoredBytes:this.restoredBytes,clearedBytes:this.clearedBytes,
      nativeSaves:this.nativeSaves,nativeSavedBytes:this.nativeSavedBytes,
      warmBlocked,warmFailures,skippedKeys,budgetSkips,scale2Clears,unchanged,disposed}
  }
  clear(reason){
    if(reason==='scale2')this.scale2Clears++
    this.cooldown=this.delay=this.trials=this.useful=this.rejected=0
    this.canProbe=false
    this.evict()
  }
  evict(){
    this.tables.clear()
    this.serial=this.state=this.front=this.views=null
    this.words=this.crop=null
    this.warmBlocked=false
    this.bytes=0
  }
  // An adapter may bypass draw() entirely and use its live uploader during
  // backoff. Count only eligible foreground opportunities toward a retry.
  bypass(eligible=true,recurring=false){
    if(eligible&&this.cooldown&&recurring&&this.canProbe){
      this.cooldown=0
      return false
    }
    this.bypassed++
    if(eligible&&this.cooldown)this.cooldown--
    return true
  }
  observe(serial,benefit){
    if(!this.trials){
      this.firstSerial=serial
      if(this.delay)this.retries++
    }
    this.trials++
    if(benefit)this.useful++
    this.rejected=this.front?0:this.rejected+1
    // Give a pair of cuts time to recur. A series of entries that cannot
    // fit need not wait for the cut. Speculation never counts as work saved.
    if(this.rejected<4&&this.trials<96&&(this.trials<48||serial<this.firstSerial+2))return
    if(this.rejected>=4||this.useful*10<this.trials){
      this.evict()
      this.backoffs++
      this.canProbe=this.rejected<4
      this.cooldown=this.delay=Math.min(384,this.delay?this.delay*2:96)
    }else this.delay=0
    this.trials=this.useful=this.rejected=0
  }
  restore(entry,state,prior){
    this.clearedBytes+=copyRect(entry,state,true,prior)
    this.restores++
    this.restoredBytes+=entry.rgba.byteLength*2
  }
  pressure(reason='pressure'){
    if(this.disposed)return
    this.clear()
    this.blocked=true
    this.blockedReason=reason
  }
  // Pressure is distinct from low utility. The owner signals recovery
  // explicitly. A failed speculative render only suspends warming
  // until reset, a new render domain, or resume().
  resume(){
    if(this.disposed||this.busy)return false
    this.blocked=this.warmBlocked=false
    this.blockedReason=null
    return true
  }
  dispose(){
    this.pressure('disposed')
    this.disposed=true
  }
  failure(error,phase,allocation=false){
    // Don't retain thrown objects, callbacks or their Wasm memory in stats.
    let message='Unknown raster error'
    try{message=String(error?.message??error).slice(0,160)}catch{}
    this.lastError=phase+': '+message
    if(allocation||exhausted(error))this.pressure('allocation')
  }
  key(row){
    if(typeof DataView!=='function'||!ArrayBuffer.isView(row)||!row.byteLength||row.byteLength+256+8>this.limit){
      this.skippedKeys++
      return null
    }
    try{
      if(!this.views&&typeof WeakMap==='function')this.views=new WeakMap()
      let view=this.views?.get(row)
      if(!view||view.byteLength!==row.byteLength||view.byteOffset!==row.byteOffset){
        view=new DataView(row.buffer,row.byteOffset,row.byteLength)
        this.views?.set(row,view)
      }
      return view
    }catch(error){
      if(!(error instanceof RangeError||exhausted(error)))throw error
      this.failure(error,'key view',true)
      return null
    }
  }
  drop(id){
    const table=this.tables.get(id)
    if(!table)return
    for(const bucket of table.values())for(const entry of bucket)this.bytes-=entry.bytes
    this.tables.delete(id)
  }
  insert(entry,serial){
    let table=this.tables.get(serial)
    if(!table)this.tables.set(serial,table=new Map())
    let bucket=table.get(entry.hash)
    if(!bucket)table.set(entry.hash,bucket=[])
    bucket.push(entry)
    entry.serial=serial
  }
  find(serial,hash,type,view){
    for(let i=0;i<=2;i++){
      const bucket=this.tables.get(serial-i)?.get(hash)
      if(bucket)for(let j=0;j<bucket.length;j++){
        const entry=bucket[j]
        if(entry.type===type&&sameBytes(entry.key,view))return entry
      }
    }
  }
  save(serial,hash,type,key,s,rect,warm,frame,view){
    const {x=0,y=0,w=s.width,h=s.rgba.length/s.width}=rect??{}
    if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||
       x<0||y<0||w<=0||h<=0||x+w>s.width||y+h>s.rgba.length/s.width)throw RangeError('Raster bounds')
    const bytes=8*w*h+key.byteLength+256
    // Never evict foreground data for speculation or oversized entries.
    if(!warm&&bytes<=this.limit){
      if(this.bytes+bytes>this.limit)this.drop(serial-2)
      if(this.bytes+bytes>this.limit)this.drop(serial-1)
      if(this.bytes+bytes>this.limit)this.drop(serial+1)
    }
    if(this.bytes+bytes>this.limit){this.budgetSkips++;return null}
    const offset=rect&&s.packedRect===rect?rect.packedOffset:null
    const buffer=s.rgba.buffer
    const packed=Number.isSafeInteger(offset)&&offset%4===0&&buffer===s.depth.buffer&&
      buffer instanceof ArrayBuffer&&typeof Uint32Array.prototype.copyWithin==='function'&&
      offset>=Math.max(s.rgba.byteOffset,s.depth.byteOffset)+s.rgba.byteLength&&offset+4*w*h<=buffer.byteLength
    // A context-local picture can itself own the color snapshot. Ask only
    // after admission, never on speculation. Host calls can invalidate the
    // owner, rebind memory or mutate the key, just like the render callback.
    let picture,storage
    if(packed&&!warm&&s.cropPicture){
      const state=this.state,poseKey=frame.poseKey
      picture=s.cropPicture(w,h)
      if(picture){
        const data=picture.data
        if(!ArrayBuffer.isView(data)||data.BYTES_PER_ELEMENT!==1||!(data.buffer instanceof ArrayBuffer)||
           data.byteLength!==4*w*h||data.buffer.byteLength!==data.byteLength||data.buffer===buffer)
          throw RangeError('Raster picture storage')
        storage=data.buffer
      }
      if(state!==this.state)return null
      if(!matches(state,s)||frame.serial!==serial||frame.poseKey!==poseKey||!sameBytes(key,view))
        throw Error('Raster inputs changed during allocation')
    }
    let rgba,depth,words,crop
    try{
      if(picture){
        rgba=new Uint32Array(storage)
        depth=new Uint32Array(w*h)
      }else{
        const data=new ArrayBuffer(8*w*h)
        rgba=new Uint32Array(data,0,w*h)
        depth=new Uint32Array(data,4*w*h,w*h)
      }
      if(packed){
        // Reuse only views on the current scratch memory. The row copier
        // indexes an explicit range, but set(crop) needs the exact length.
        const start=s.depth.byteOffset,count=w*h,need=(offset-start)/4+count
        words=this.words
        if(!words||words.buffer!==buffer||words.byteOffset!==start||words.length<need)
          words=this.words=new Uint32Array(buffer,start,need)
        crop=this.crop
        if(!crop||crop.buffer!==buffer||crop.byteOffset!==offset||crop.length!==count)
          crop=this.crop=new Uint32Array(buffer,offset,count)
      }
    }catch(error){
      if(!(error instanceof RangeError||exhausted(error)))throw error
      this.failure(error,'save',true)
      return null
    }
    const entry={serial,hash,type,key,x,y,w,h,warm,bytes,rgba,depth,picture}
    if(crop){
      savePacked(entry,s,words,crop)
      this.stagedBytes+=rgba.byteLength*2
    }else copyRect(entry,s,false)
    this.insert(entry,serial)
    this.saves++;this.savedBytes+=rgba.byteLength*2
    if(picture){this.nativeSaves++;this.nativeSavedBytes+=rgba.byteLength}
    this.bytes+=bytes
    this.peak=Math.max(this.peak,this.bytes)
    return entry
  }
  // Capture the key before acquiring scratch planes. Never commit data
  // after invalidation, a change of inputs, or a partial/async render.
  raster(frame,s,render,view,hash,warm){
    const state=this.state,{serial,poseKey}=frame
    let key
    try{
      key=new DataView(new Uint8Array(view.buffer,view.byteOffset,view.byteLength).slice().buffer)
      this.keyBytes+=key.byteLength
    }catch(error){
      if(!(error instanceof RangeError||exhausted(error)))throw error
      this.failure(error,'key',true)
      if(!warm&&render()?.then)throw TypeError('Synchronous raster required')
      return null
    }
    const rect=render()
    if(rect?.then)throw TypeError('Synchronous raster required')
    if(this.state!==state)return null
    if(!matches(state,s)||frame.serial!==serial||frame.poseKey!==poseKey||!sameBytes(key,view))
      throw Error('Raster inputs changed during render')
    return this.save(serial,hash,poseKey.constructor,key,s,rect,warm,frame,view)
  }
  // Retained planes are opt-in for a single exclusive owner. Publicly
  // mutable planes must be restored even on a consecutive identical hit.
  draw(frame,s,render,retained=false){
    if(this.disposed)throw Error('Disposed raster cache')
    if(this.busy)throw Error('Nested raster')
    this.busy=true
    try{
      checkFrame(frame,render)
      renderState(s)
      const {serial,poseKey}=frame
      if(this.cooldown){
        this.bypass()
        if(render()?.then)throw TypeError('Synchronous raster required')
        return {hit:false}
      }
      if(!this.blocked&&this.limit){
        if(!matches(this.state,s)||serial<this.serial||serial>this.serial+1){
          this.evict()
          this.state=snapshot(s)
        }
        if(serial!==this.serial)this.drop(serial-3)
        this.serial=serial
      }
      const view=!this.blocked&&this.limit?this.key(poseKey):null
      if(!view){
        this.front=null
        this.misses++
        if(render()?.then)throw TypeError('Synchronous raster required')
        if(this.adaptive&&this.state)this.observe(serial,false)
        return {hit:false}
      }
      const prior=this.front
      this.front=null
      const type=poseKey.constructor,hash=rasterHash(view)
      this.queries++
      const saved=this.find(serial,hash,type,view)
      if(!saved){
        this.misses++
        this.front=this.raster(frame,s,render,view,hash,false)
        if(this.adaptive&&this.state)this.observe(serial,false)
        return {hit:false}
      }
      const unchanged=retained===true&&prior===saved
      if(unchanged)this.unchanged++
      else this.restore(saved,s,retained===true?prior:null)
      this.front=saved
      this.hits++
      const distance=serial-saved.serial
      if(distance){
        // Move singleton buckets intact. Split only real hash collisions.
        const old=this.tables.get(saved.serial),bucket=old.get(hash)
        let table=this.tables.get(serial)
        if(bucket.length===1&&!table?.has(hash)){
          if(!table)this.tables.set(serial,table=new Map())
          old.delete(hash)
          table.set(hash,bucket)
          saved.serial=serial
        }else{
          bucket.splice(bucket.indexOf(saved),1)
          if(!bucket.length)old.delete(hash)
          this.insert(saved,serial)
        }
        this.carried++
      }
      const warmed=saved.warm
      if(warmed){saved.warm=false;this.warmHits++}
      if(this.adaptive)this.observe(serial,!warmed)
      return unchanged?{hit:true,distance,warmed,unchanged}:{hit:true,distance,warmed}
    }catch(error){
      this.front=null
      this.failure(error,'draw')
      throw error
    }finally{this.busy=false}
  }
  // A warm callback can write scratch planes but cannot submit them.
  // Restore the original views even if the caller replaces its state object.
  warm(frame,s,render,ownsPlanes=null){
    const front=this.front,state=this.state
    if(!front||this.busy||this.warmBlocked)return false
    if(this.adaptive&&(this.useful<2||this.useful*10<this.trials)){
      this.warmSkips++
      return false
    }
    let started=false
    this.busy=true
    try{
      checkFrame(frame,render)
      renderState(s)
      const {serial,poseKey}=frame
      if(!(serial===this.serial||serial===this.serial+1)||!matches(state,s))return false
      const view=this.key(poseKey)
      if(!view||this.bytes+front.bytes>this.limit)return false
      const hash=rasterHash(view)
      this.warmQueries++
      if(this.find(serial,hash,poseKey.constructor,view))return false
      started=true
      let entry
      try{entry=this.raster(frame,s,render,view,hash,true)}
      finally{
        // A synchronous replacement may have already painted a newer frame
        // into these same planes. Mere pressure or hiding still restores them.
        if(typeof ownsPlanes!=='function'||ownsPlanes()){
          if(state.rgba.length!==state.length||state.depth.length!==state.length){
            this.clear()
            throw Error('Raster planes detached')
          }
          this.restore(front,state)
        }
      }
      if(!entry)return false
      this.warmed++
      return true
    }catch(error){
      if(typeof ownsPlanes==='function'&&!ownsPlanes())return false
      this.warmFailures++
      if(started)this.warmBlocked=true
      this.failure(error,'warm')
      return false
    }finally{this.busy=false}
  }
}
