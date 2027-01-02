// Misa source slots are 28 row-major world matrices. The compact Live
// raster has 27 joints: the unused slot 17 is replaced by thumb R.
export const misaSlots=Object.freeze(Array.from({length:27},(_,i)=>i===17?26:i===26?27:i))
const maxGroups=512,maxVerts=4062,maxFaces=4110
export const characterABI=1
// Byte offsets in the standalone Gym kernel. Its 28 world-space slots
// differ from the compact 27-joint orbit track, even at the same resolution.
export const characterLayout=Object.freeze({
  camera:5400,metadata:5760,pose:6000,mesh:8192,vertices:153600,lines:269336,lineCount:380,
  width:480,height:352,depth:280000,rgba:960000,rgba2x:3000000,pages:25,pages2x:88
})

// every() skips holes and a finite double can overflow a Wasm f32.
function characterFloats(values,count){
  if(values?.length!==count)return false
  for(let i=0;i<count;i++){
    const v=values[i]
    if(!Number.isFinite(v)||!Number.isFinite(Math.fround(v)))return false
  }
  return true
}

// Build-time validation is usable without a compiler or Wasm runtime.
export function inspectCharacter(groups){
  if(!Array.isArray(groups)||!groups.length||groups.length>maxGroups)throw RangeError('Group capacity')
  const vertices=[],idx=[],slots=new Set()
  for(const group of groups){
    if(!Array.isArray(group)||group.length!==4)throw TypeError('Mesh group')
    const [slot,tone,values,triangles]=group,bone=misaSlots.indexOf(slot)
    if(bone<0||!Number.isInteger(tone)||tone<1||tone>255)throw RangeError('Joint or tone')
    const n=vertices.length
    if(!Array.isArray(values)||!values.length||values.length%6||n+values.length/6>maxVerts||
       !Array.isArray(triangles)||!triangles.length||triangles.length%3||idx.length+triangles.length>maxFaces*3)
      throw RangeError('Mesh capacity')
    slots.add(slot)
    for(let i=0;i<values.length;i+=6){
      const v=values.slice(i,i+6)
      if(Array.from(v).some(x=>!Number.isInteger(x)||x< -32768||x>32767))throw RangeError('Vertex')
      const [x,u,y,vn,z,w]=v
      vertices.push({p:[x/16000,y/16000,z/16000,u/16384,vn/16384,w/16384],tone,bone})
    }
    for(const index of triangles){
      if(!Number.isInteger(index)||index<0||index>=values.length/6)throw RangeError('Group index')
      idx.push(n+index)
    }
  }
  return {vertices,idx,slots:[...slots].sort((a,b)=>a-b)}
}

// Fast accidental mismatch check for trusted bundled assets. The build and
// release manifests record independent SHA-256 digests for provenance.
export function characterTag(bytes){
  let h=2166136261
  for(let i=0;i<bytes.length;i++)h=Math.imul(h^bytes[i],16777619)
  return h>>>0
}

function validate(d){
  if(!d||typeof d.id!=='string'||!/^[-a-z0-9]+$/.test(d.id)||d.abi!==characterABI||
    (d.scale!==1&&d.scale!==2)||d.rig!=='misa28'||!Array.isArray(d.slots)||!d.slots.length||
    d.slots.some((s,i)=>!misaSlots.includes(s)||i>0&&s<=d.slots[i-1]))throw TypeError('Character rig')
  for(const [x,limit] of [[d.groups,maxGroups],[d.vertices,maxVerts],[d.faces,maxFaces],[d.bytes,262144]])
    if(!Number.isSafeInteger(x)||x<1||x>limit)throw RangeError('Character capacity')
  if(!Number.isInteger(d.tag)||!Number.isInteger(d.meshTag))throw TypeError('Character tags')
  const size=((16+28*d.vertices+6*d.faces+3)&~3)+1248
  if(size!==d.meshBytes||characterLayout.mesh+size>characterLayout.vertices)throw RangeError('Character table')
}

// Do not let a numeric length, an array-like host reply or an unbounded
// iterator choose the size of the allocation before checking the descriptor.
function characterBytes(source,size){
  if(source instanceof Uint8Array)return source
  if(source instanceof ArrayBuffer)return new Uint8Array(source)
  if(source&&typeof source==='object'){
    if((Array.isArray(source)||ArrayBuffer.isView(source))&&source.length!==size)
      throw Error('Character module mismatch')
    if(source[Symbol.iterator]!=null){
      const bytes=new Uint8Array(size)
      let at=0
      for(const value of source){
        if(at===size)throw Error('Character module mismatch')
        bytes[at++]=value
      }
      if(at===size)return bytes
    }else if(source.length===size){
      const bytes=new Uint8Array(size)
      for(let i=0;i<size;i++)bytes[i]=source[i]
      return bytes
    }else if(source.byteLength===size){
      // A foreign ArrayBuffer need not pass instanceof. Check its native
      // brand before accepting it as a zero-copy buffer.
      return new Uint8Array(new DataView(source).buffer)
    }
  }
  throw Error('Character module mismatch')
}

export async function loadCharacter(descriptor,source){
  validate(descriptor)
  const d=Object.freeze({...descriptor,slots:Object.freeze(descriptor.slots.slice())})
  const bytes=characterBytes(source,d.bytes)
  if(bytes.byteLength!==d.bytes||bytes.length!==d.bytes||characterTag(bytes)!==d.tag)
    throw Error('Character module mismatch')
  const result=await WebAssembly.instantiate(bytes,{})
  let w=(result.instance||result).exports
  const layout=characterLayout,meshStart=layout.mesh
  if(w.abi?.()!==characterABI||typeof w.render!=='function'||typeof w.init!=='function'||
    w.memory?.buffer?.byteLength!==(d.scale===2?layout.pages2x:layout.pages)*65536)throw Error('Character ABI')
  const buffer=w.memory.buffer
  const mesh=new Uint8Array(buffer,meshStart,d.meshBytes)
  const meta=new Uint32Array(buffer,layout.metadata,2)
  const head=new Uint32Array(buffer,meshStart,4)
  const mask=d.slots.reduce((m,s)=>m|(1<<s),0)
  if(meta[0]!==d.groups||meta[1]!==mask||head[0]!==d.vertices||head[1]!==d.faces||
    characterTag(mesh)!==d.meshTag)throw Error('Character mesh mismatch')
  let bindings=0
  const packed=new Uint16Array(buffer,meshStart,d.meshBytes/2)
  for(let i=0;i<d.vertices;i++){
    const slot=misaSlots[packed[20+i*14]]
    if(slot==null)throw Error('Mesh slot')
    bindings|=1<<slot
  }
  if(bindings!==mask)throw Error('Mesh bindings')
  w.init()
  let light=d.light
  if(light!==undefined&&(!Number.isInteger(light)||light<0||light>4095||typeof w.setLightV1!=='function'))
    throw Error('Character lighting ABI')
  if(light!==undefined)w.setLightV1(light)
  const output=d.scale===2?layout.rgba2x:layout.rgba
  const size=layout.width*layout.height*4*d.scale*d.scale
  let pose,camera,lines,pixels,installed,drawing=false
  // Even grow(0) can detach the views of a fixed-size heap. Publish pixels
  // last so that a failed rebind is retried before any input is written.
  function bind(){
    const memory=w.memory.buffer
    if(memory.byteLength<output+size)throw RangeError('Character storage')
    pose=new Float32Array(memory,layout.pose,336)
    camera=new Float32Array(memory,layout.camera,12)
    lines=new Float32Array(memory,layout.lines,layout.lineCount*7)
    pixels=new Uint8ClampedArray(memory,output,size)
    installed=undefined
  }
  bind()
  return {
    descriptor:d,
    // Lines contain world-space [ax,ay,az,bx,by,bz,green] records. Reuse
    // the same immutable array for a static scene. Rope endpoints follow hands.
    frame(matrices,view,{scene,rope=-1,lighting=d.light}={}){
      if(!w)throw Error('Disposed character')
      if(drawing)throw Error('Nested character frame')
      drawing=true
      try{
        const matrix=view?.matrix,angle=view?.yaw
        if(!characterFloats(matrices,336)||!characterFloats(matrix,12)||!Number.isFinite(angle)||
           !Number.isFinite(rope)||!Number.isFinite(Math.fround(rope)))throw RangeError('Character pose')
        const yaw=angle*Math.PI/180
        if(!Number.isFinite(yaw))throw RangeError('Character pose')
        if(pixels.buffer!==w.memory.buffer||pixels.byteLength!==size)bind()
        if(scene!==installed){
          if(scene&&(!Number.isSafeInteger(scene.length)||scene.length<0||scene.length%7||
             scene.length>lines.length||!characterFloats(scene,scene.length)))throw RangeError('Scene capacity')
          if(scene)lines.set(scene)
          installed=scene
        }
        if(lighting!==light){
          if(d.light===undefined||!Number.isInteger(lighting)||lighting<0||lighting>4095)
            throw RangeError('Character lighting')
          w.setLightV1(lighting)
          light=lighting
        }
        pose.set(matrices)
        camera.set(matrix)
        if(w.render(Math.cos(yaw),Math.sin(yaw),scene?scene.length/7:0,rope)!==output)
          throw Error('Character output')
        if(!w)throw Error('Disposed character')
        if(pixels.buffer!==w.memory.buffer||pixels.byteLength!==size)bind()
        return pixels
      }finally{drawing=false}
    },
    dispose(){w=pose=camera=lines=pixels=installed=null}
  }
}

// A packaged reader may ignore cancellation indefinitely. Only its first
// microtask needs the rack, never the continuations of an abandoned read.
function pendingCharacter(d,input){
  const job={cancelled:false}
  job.ready=new Promise((resolve,reject)=>{
    job.cancel=()=>{job.cancelled=true;resolve(null)}
    input.then(bytes=>job.cancelled?null:loadCharacter(d,bytes)).then(actor=>{
      // Cancellation may also arrive during Wasm instantiation.
      if(job.cancelled)actor?.dispose()
      else resolve(actor)
    },reject)
  })
  return job
}

// One owner per rack. Cache by immutable registered identity, not course
// number or display label. An uncommitted load cannot change the front frame.
export class CharacterRack {
  constructor(descriptors,load,{capacity=2}={}){
    if(typeof load!=='function'||!Number.isInteger(capacity)||capacity<1)throw TypeError('Character rack')
    this.entries=new Map()
    for(const d of descriptors){
      validate(d)
      if(this.entries.has(d.id))throw Error('Duplicate character')
      this.entries.set(d.id,Object.freeze({...d,slots:Object.freeze(d.slots.slice())}))
    }
    this.capacity=capacity
    this.load=load
    this.cache=new Map()
    this.pending=new Map()
    this.current=null
    this.epoch=0
    this.disposed=false
  }
  async select(id,prepare=()=>{},commit=()=>{},handoff){
    if(this.disposed)throw Error('Disposed rack')
    const token=++this.epoch
    const d=this.entries.get(id)
    if(!d)throw RangeError('Unknown character')
    let actor=this.cache.get(id)
    if(!actor){
      let job=this.pending.get(id)
      if(!job){
        job=pendingCharacter(d,Promise.resolve().then(()=>job.cancelled?null:this.load(d)))
        this.pending.set(id,job)
      }
      job.token=token
      try{actor=await job.ready}catch(err){
        if(token!==this.epoch)return false
        throw err
      }finally{
        if(this.pending.get(id)===job)this.pending.delete(id)
      }
      // Only the latest waiter for this shared instance owns its release.
      if(!actor||token!==job.token)return false
      if(token!==this.epoch){actor.dispose();return false}
    }
    try{
      const prepared=prepare(actor)
      if(prepared?.then){
        // Report the contract violation synchronously, and observe a late
        // rejection without starting arbitrary work on a user thenable.
        try{Promise.prototype.then.call(prepared,undefined,()=>{})}catch{}
        throw TypeError('Prepare must be synchronous')
      }
    }catch(err){
      if(!this.cache.has(id))actor.dispose()
      throw err
    }
    if(token!==this.epoch){
      if(!this.cache.has(id))actor.dispose()
      return false
    }
    // A scheduler can defer publication until the previous callbacks have
    // been cancelled. A rejected cut must never evict the displayed actor,
    // even when the rack only holds a single model.
    let open=true,installed=false
    const publish=()=>{
      if(!open||installed||token!==this.epoch)return
      installed=true
      this.cache.delete(id)
      this.cache.set(id,actor)
      this.current=actor
      if(this.cache.size>this.capacity){
        const key=this.cache.keys().next().value
        this.cache.get(key).dispose()
        this.cache.delete(key)
      }
      commit(actor)
    }
    try{
      if(handoff)handoff(publish)
      else publish()
      return installed
    }finally{
      open=false
      if(!installed&&!this.cache.has(id))actor.dispose()
    }
  }
  cancel(){
    this.epoch++
    for(const job of this.pending.values())job.cancel()
    this.pending.clear()
  }
  pressure(){
    this.cancel()
    for(const [id,actor] of this.cache){
      if(actor===this.current)continue
      actor.dispose()
      this.cache.delete(id)
    }
  }
  dispose(){
    this.cancel()
    this.disposed=true
    for(const actor of this.cache.values())actor.dispose()
    this.cache.clear()
    this.entries.clear()
    this.current=this.load=null
  }
}
