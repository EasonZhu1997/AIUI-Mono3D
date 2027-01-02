import {createRequire} from 'node:module'
import {parseGlb} from './glb-audit.mjs'
import {loadModel} from './glb/scene.mjs'
const {AnimationMixer,LoopOnce,Vector3}=createRequire(new URL('./glb/package.json',import.meta.url))('three')

// Append only. Retain the original geometry, inverse binds and animation tracks.
function writer(doc,bin){
  const chunks=[bin]
  let offset=chunks[0].length
  function add(type,values,target){
    const size=type==='SCALAR'?1:3,index=target===34963
    const data=index?Uint16Array.from(values):Float32Array.from(values)
    const bufferView=doc.bufferViews.push({buffer:0,byteOffset:offset,byteLength:data.byteLength,target})-1
    const a={bufferView,type,count:data.length/size,componentType:index?5123:5126}
    if(type==='VEC3'&&target===34962){
      a.min=[Infinity,Infinity,Infinity];a.max=[-Infinity,-Infinity,-Infinity]
      data.forEach((v,i)=>{const j=i%3;a.min[j]=Math.min(a.min[j],v);a.max[j]=Math.max(a.max[j],v)})
    }
    if(size===1&&!index){a.min=[data[0]];a.max=[data[data.length-1]]}
    chunks.push(Buffer.from(data.buffer))
    offset+=data.byteLength
    return doc.accessors.push(a)-1
  }
  function finish(){
    doc.buffers[0].byteLength=offset
    const bytes=Buffer.from(JSON.stringify(doc)),json=Buffer.concat([bytes,Buffer.alloc(-bytes.length&3,32)])
    const words=(...v)=>Buffer.from(new Uint32Array(v).buffer)
    return Buffer.concat([words(0x46546c67,2,28+offset+json.length,json.length,0x4e4f534a),
      json,words(offset,0x004e4942),...chunks])
  }
  return {doc,add,finish}
}

// The fixed preview sees a horizontal plane edge-on. Face the lens,
// behind the shoes, and bake turns into the sampled world positions.
function disc(doc,add){
  const p=[0,0,0],c=[0,.039,0],n=[0,0,1],idx=[]
  for(let i=0;i<12;i++){
    const angle=i*Math.PI/6
    p.push(Math.cos(angle),Math.sin(angle),0)
    c.push(0,0,0)
    n.push(0,0,1)
    idx.push(0,1+i,1+(i+1)%12)
  }
  const attributes={POSITION:add('VEC3',p,34962),NORMAL:add('VEC3',n,34962),COLOR_0:add('VEC3',c,34962)}
  const material=doc.materials.push({doubleSided:true,pbrMetallicRoughness:{metallicFactor:0,roughnessFactor:1}})-1
  return doc.meshes.push({primitives:[{attributes,indices:add('SCALAR',idx,34963),material}]})-1
}

function sole(obj,ids,position,scale){
  const v=new Vector3()
  let x=0,z=0,xx=0,w=0,peak=0
  for(const i of ids){
    obj.getVertexPosition(i,v).applyMatrix4(obj.matrixWorld)
    const pressure=Math.min(1,(.047-v.y)/.027)
    if(pressure<=0)continue
    x+=v.x*pressure;z+=v.z*pressure;xx+=v.x*v.x*pressure
    w+=pressure;peak=Math.max(peak,pressure)
  }
  if(peak<=.1){
    position.push(0,0,0)
    scale.push(.00001,.00001,1)
    return
  }
  x/=w;z/=w
  const radius=v=>Math.min(.19,.055+Math.sqrt(Math.max(0,2*v)))*Math.sqrt(peak)
  position.push(x,-.008,z-.55)
  scale.push(radius(xx/w-x*x),.014*Math.sqrt(peak),1)
}


// Long LINEAR clips have different key times on each joint. Sample at
// source rate, keeping only changes above about a quarter preview pixel.
function sparseTrack(add,values,fps){
  const times=[],keys=[]
  let last
  for(let i=0;i<values.length;i+=3){
    const v=values.slice(i,i+3)
    if(last&&i+3<values.length&&v.every((x,j)=>Math.abs(x-last[j])<.002))continue
    times.push(i/(3*fps))
    keys.push(...v)
    last=v
  }
  return {input:add('SCALAR',times),output:add('VEC3',keys)}
}

// Build-time approximation for fixed-camera, black-background Misa only.
// Keep the original Wasm route for exact contact, free camera and outlines.
export async function bakeNativeAccents(glb,mode=2048){
  if(!Number.isInteger(mode)||mode<0||mode>4095||(mode&1024)&&!(mode&768))
    throw RangeError('Invalid Misa light mode')
  if(mode&255)throw RangeError('Use lit Gym or R2 for the depth outline')
  if(!(mode&2048))return glb
  const {json:doc,bin}=parseGlb(glb)
  const joints=doc.skins?.[0]?.joints
  if(!bin||doc.asset?.generator!=='AIUI Mono3D'||joints?.length!==27||
    doc.nodes[joints[19]].name!=='Foot.R'||doc.nodes[joints[22]].name!=='Foot.L'||
    !doc.animations?.length||doc.nodes.some(n=>n.name==='Contact.R'))
    throw Error('Expected an unmodified native Misa rig')
  const {scene,animations}=await loadModel(glb)
  const shoes=[]
  scene.traverse(obj=>{
    if(!obj.isSkinnedMesh)return
    const {skinIndex}=obj.geometry.attributes
    const feet=[19,22].map(j=>Array.from({length:skinIndex.count},(_,i)=>i).filter(i=>skinIndex.getX(i)===j))
    if(feet.some(a=>!a.length))throw Error('Missing Misa shoes')
    shoes.push({obj,feet})
  })
  if(shoes.length!==doc.skins.length)throw Error('Missing Misa skin')
  const {add,finish}=writer(doc,bin),mesh=disc(doc,add)
  // Keep rest bounds inside the actor. Extending them to y=0 reframes the model.
  const nodes=['Contact.R','Contact.L'].map(name=>doc.nodes.push({name,mesh,translation:[0,1,0],scale:[.00001,.00001,1]})-1)
  doc.scenes[doc.scene??0].nodes.push(...nodes)
  const mixer=new AnimationMixer(scene)
  for(const [i,clip] of animations.entries()){
    const a=doc.animations[i],{fps,frames}=a.extras??{}
    // Replays share every channel, including the two baked contact discs.
    if(a.name.endsWith('Replay')){
      const original=doc.animations.find(b=>b.name===a.name.slice(0,-6))
      if(!original)throw Error('Missing original motion')
      a.samplers=original.samplers
      a.channels=original.channels
      continue
    }
    if(!Number.isInteger(frames)||frames<1||!Number.isFinite(fps)||fps<=0||
      Math.fround(frames/fps)!==clip.duration)throw Error('Expected Misa frame metadata')
    const {obj,feet}=shoes[shoes.length===1?0:['original','songfeng','boxing'].indexOf(a.name.split('_')[0])]
    const grid=a.samplers.find(s=>doc.accessors[s.input].count===frames+1)
    const action=mixer.clipAction(clip).setLoop(LoopOnce,1).play()
    action.clampWhenFinished=true
    const tracks=feet.map(()=>({translation:[],scale:[]}))
    for(let k=0;k<=frames;k++){
      mixer.setTime(Math.fround(k/fps))
      scene.updateMatrixWorld(true)
      feet.forEach((ids,j)=>sole(obj,ids,tracks[j].translation,tracks[j].scale))
    }
    action.stop()
    for(const [j,track] of tracks.entries())for(const [path,values] of Object.entries(track)){
      const data=grid?{input:grid.input,output:add('VEC3',values)}:sparseTrack(add,values,fps)
      const sampler=a.samplers.push({...data,interpolation:'STEP'})-1
      a.channels.push({sampler,target:{node:nodes[j],path}})
    }
  }
  return finish()
}
