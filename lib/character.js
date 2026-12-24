// Misa source slots are 28 row-major world matrices. The compact Live
// raster has 27 joints: the unused slot 17 is replaced by thumb R.
export const misaSlots=Object.freeze(Array.from({length:27},(_,i)=>i===17?26:i===26?27:i))
const maxGroups=512,maxVerts=4062,maxFaces=4110
const meshStart=8192,poseStart=6000,cameraStart=5400,linesStart=269336
const frameBytes=480*352*4
export const characterABI=1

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
  if(size!==d.meshBytes||meshStart+size>153600)throw RangeError('Character table')
}

export async function loadCharacter(descriptor,source){
  validate(descriptor)
  const d=Object.freeze({...descriptor,slots:Object.freeze(descriptor.slots.slice())})
  const bytes=source instanceof Uint8Array?source:new Uint8Array(source)
  if(bytes.length!==d.bytes||characterTag(bytes)!==d.tag)throw Error('Character module mismatch')
  const result=await WebAssembly.instantiate(bytes,{})
  let w=(result.instance||result).exports
  if(w.abi?.()!==characterABI||typeof w.render!=='function'||typeof w.init!=='function'||
    w.memory?.buffer.byteLength!==(d.scale===2?88:25)*65536)throw Error('Character ABI')
  const buffer=w.memory.buffer
  const mesh=new Uint8Array(buffer,meshStart,d.meshBytes)
  const meta=new Uint32Array(buffer,5760,2)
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
  let pose=new Float32Array(buffer,poseStart,336)
  let camera=new Float32Array(buffer,cameraStart,12)
  let lines=new Float32Array(buffer,linesStart,380*7)
  const output=d.scale===2?3000000:960000
  let pixels=new Uint8ClampedArray(buffer,output,frameBytes*d.scale*d.scale)
  let installed
  return {
    descriptor:d,
    // Lines contain world-space [ax,ay,az,bx,by,bz,green] records. Reuse
    // the same immutable array for a static scene. Rope endpoints follow hands.
    frame(matrices,view,{scene,rope=-1}={}){
      if(!w)throw Error('Disposed character')
      if(matrices?.length!==336||!matrices.every(Number.isFinite)||
        view?.matrix?.length!==12||!view.matrix.every(Number.isFinite)||
        !Number.isFinite(view.yaw)||!Number.isFinite(rope))throw RangeError('Character pose')
      if(scene!==installed){
        if(scene&&(scene.length%7||scene.length>lines.length||!scene.every(Number.isFinite)))
          throw RangeError('Scene capacity')
        if(scene)lines.set(scene)
        installed=scene
      }
      pose.set(matrices)
      camera.set(view.matrix)
      const yaw=view.yaw*Math.PI/180
      if(w.render(Math.cos(yaw),Math.sin(yaw),scene?scene.length/7:0,rope)!==output)
        throw Error('Character output')
      return pixels
    },
    dispose(){w=pose=camera=lines=pixels=installed=null}
  }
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
  async select(id,prepare=()=>{},commit=()=>{}){
    if(this.disposed)throw Error('Disposed rack')
    const token=++this.epoch
    const d=this.entries.get(id)
    if(!d)throw RangeError('Unknown character')
    let actor=this.cache.get(id)
    if(!actor){
      let job=this.pending.get(id)
      if(!job){
        job={token}
        this.pending.set(id,job)
        job.ready=Promise.resolve().then(()=>this.load(d)).then(bytes=>loadCharacter(d,bytes))
          .finally(()=>{this.pending.delete(id)})
      }
      job.token=token
      try{actor=await job.ready}catch(err){
        if(token!==this.epoch)return false
        throw err
      }
      // Only the latest waiter for this shared instance owns its release.
      if(token!==job.token)return false
      if(token!==this.epoch){actor.dispose();return false}
    }
    try{
      if(prepare(actor)?.then)throw TypeError('Prepare must be synchronous')
    }catch(err){
      if(!this.cache.has(id))actor.dispose()
      throw err
    }
    if(token!==this.epoch){
      if(!this.cache.has(id))actor.dispose()
      return false
    }
    this.cache.delete(id)
    this.cache.set(id,actor)
    this.current=actor
    if(this.cache.size>this.capacity){
      const key=this.cache.keys().next().value
      this.cache.get(key).dispose()
      this.cache.delete(key)
    }
    commit(actor)
    return true
  }
  cancel(){this.epoch++}
  dispose(){
    this.cancel()
    this.disposed=true
    for(const actor of this.cache.values())actor.dispose()
    this.cache.clear()
    this.pending.clear()
    this.entries.clear()
    this.current=this.load=null
  }
}
