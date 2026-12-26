// Retain only complete, deterministic, independently cleared render planes.
// The owner supplies version tokens for inputs outside those planes. The
// camera and pose are compared by value, never by a row id or a short hash.
function renderState(s){
  const {rgba,depth,width,camera,geometry,material,lighting,depthState,generation}=s
  if(!(rgba instanceof Uint32Array)||!(depth instanceof Uint32Array)||
     !Number.isSafeInteger(width)||width<=0||!rgba.length||rgba.length!==depth.length||
     (rgba.buffer===depth.buffer&&Math.abs(rgba.byteOffset-depth.byteOffset)<rgba.byteLength)||
     rgba.length%width||!(Array.isArray(camera)||ArrayBuffer.isView(camera))||
     !camera.length||camera.length>64||!Array.from(camera).every(Number.isFinite)||
     [geometry,material,lighting,depthState,generation].some(x=>x==null))throw RangeError('Raster state')
  return [rgba.buffer,rgba.byteOffset,depth.buffer,depth.byteOffset,width,rgba.length,
    geometry,material,lighting,depthState,generation,...camera]
}

function poseBytes(row){
  if(!ArrayBuffer.isView(row)||!row.byteLength||row.byteLength>4096)return null
  const bytes=new Uint8Array(row.buffer,row.byteOffset,row.byteLength)
  return row.constructor.name+':'+String.fromCharCode.apply(null,bytes)
}

// Optional bounds cover every nonzero pixel in BOTH planes. The unsigned
// depth view preserves the exact bit pattern of floating-point depths.
function copyRect(entry,s,restore){
  const {x,y,w,h,data}=entry
  let index=0
  for(const plane of [s.rgba,s.depth]){
    if(w===s.width&&h===plane.length/w){
      if(restore)plane.set(data.subarray(index,index+plane.length))
      else data.set(plane,index)
      index+=plane.length
      continue
    }
    if(restore)plane.fill(0)
    for(let i=0,at=y*s.width+x;i<h;i++,at+=s.width,index+=w){
      if(restore)for(let j=0;j<w;j++)plane[at+j]=data[index+j]
      else for(let j=0;j<w;j++)data[index+j]=plane[at+j]
    }
  }
}

export class RasterCache {
  constructor({limit=16*1024*1024}={}){
    if(!Number.isSafeInteger(limit)||limit<0)throw RangeError('Raster cache budget')
    this.limit=limit
    this.peak=this.hits=this.misses=this.carried=this.warmed=this.warmHits=0
    this.blocked=false
    this.clear()
  }
  clear(){
    this.tables=new Map()
    this.serial=this.state=this.front=null
    this.bytes=0
  }
  pressure(){
    this.clear()
    this.blocked=true
  }
  drop(id){
    const table=this.tables.get(id)
    if(!table)return
    for(const entry of table.values())this.bytes-=entry.bytes
    this.tables.delete(id)
  }
  matches(state){
    return this.state?.length===state.length&&state.every((v,i)=>Object.is(v,this.state[i]))
  }
  find(serial,key){
    for(let i=0;i<=2;i++){
      const entry=this.tables.get(serial-i)?.get(key)
      if(entry)return entry
    }
  }
  save(serial,key,s,rect,warm){
    const {x=0,y=0,w=s.width,h=s.rgba.length/s.width}=rect??{}
    if(![x,y,w,h].every(Number.isSafeInteger)||x<0||y<0||w<=0||h<=0||
       x+w>s.width||y+h>s.rgba.length/s.width)throw RangeError('Raster bounds')
    const bytes=8*w*h+key.length*2+256
    // Never displace foreground data for speculative work. Give up older
    // tables first when a foreground entry fits only after eviction.
    if(bytes>this.limit)return null
    if(!warm)for(const id of [serial-2,serial-1,serial+1]){
      if(this.bytes+bytes<=this.limit)break
      this.drop(id)
    }
    if(this.bytes+bytes>this.limit)return null
    let data
    try{data=new Uint32Array(2*w*h)}catch{this.pressure();return null}
    const entry={serial,x,y,w,h,warm,bytes,data}
    copyRect(entry,s,false)
    if(!this.tables.has(serial))this.tables.set(serial,new Map())
    this.tables.get(serial).set(key,entry)
    this.bytes+=bytes
    this.peak=Math.max(this.peak,this.bytes)
    return entry
  }
  // serial increases at every segment boundary, including a playlist wrap.
  // Call clear() on an explicit restart, resource change or loss of context.
  draw({serial,poseKey},s,render){
    if(!Number.isSafeInteger(serial)||serial<0)throw RangeError('Segment number')
    const state=renderState(s)
    if(!this.matches(state)||serial<this.serial||serial>this.serial+1)this.clear()
    if(serial!==this.serial)this.drop(serial-3)
    this.serial=serial
    this.state=state
    this.front=null
    const key=!this.blocked&&this.limit?poseBytes(poseKey):null
    const saved=key&&this.find(serial,key)
    if(saved){
      copyRect(saved,s,true)
      this.front=saved
      this.hits++
      const distance=serial-saved.serial
      if(distance){
        // Transfer ownership. A pose actually used again in this segment
        // remains eligible for two more cuts, at no additional pixel cost.
        this.tables.get(saved.serial).delete(key)
        saved.serial=serial
        if(!this.tables.has(serial))this.tables.set(serial,new Map())
        this.tables.get(serial).set(key,saved)
        this.carried++
      }
      const warmed=saved.warm
      if(warmed){saved.warm=false;this.warmHits++}
      return {hit:true,distance,warmed}
    }
    this.misses++
    const rect=render()
    if(rect?.then)throw TypeError('Synchronous raster required')
    if(key)this.front=this.save(serial,key,s,rect,false)
    return {hit:false}
  }
  // Synchronous and atomic with respect to the visible canvas. A speculative
  // raster may overwrite scratch planes but must never submit them.
  warm({serial,poseKey},s,render){
    const front=this.front
    if(!front||!(serial===this.serial||serial===this.serial+1)||
       !this.matches(renderState(s)))return false
    const key=poseBytes(poseKey)
    if(!key||this.find(serial,key)||this.bytes+front.bytes>this.limit)return false
    try{
      const rect=render()
      if(rect?.then)throw TypeError('Synchronous raster required')
      if(!this.save(serial,key,s,rect,true))return false
      this.warmed++
      return true
    }catch{
      this.pressure()
      return false
    }finally{copyRect(front,s,true)}
  }
}
