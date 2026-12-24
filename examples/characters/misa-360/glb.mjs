// One skinned draw call, 27 articulated joints. All rigid weights and all
// keyframes come from exactly the same data as the full orbit Wasm model.
import {createRequire} from 'node:module'
import * as original from './model.mjs'
import {motions} from '../misa-4062/render.mjs'
const {Matrix3,Matrix4,Vector3,Quaternion}=createRequire(new URL('../../../tools/glb/package.json',import.meta.url))('three')
const names=['Eye.R','Eye.L','Head','Index.R','Middle.R','Ring.R','Little.R','Palm.R','Forearm.R','UpperArm.R',
  'Index.L','Middle.L','Ring.L','Little.L','Palm.L','Forearm.L','UpperArm.L','Thumb.R','Spine',
  'Foot.R','Shin.R','Thigh.R','Foot.L','Shin.L','Thigh.L','Hips','Thumb.L']
const parents=[2,2,18,7,7,7,7,8,9,18,14,14,14,14,15,16,18,7,25,20,21,25,23,24,25,-1,14]
function key(clips,frame,sample){
  const world=names.map((_,j)=>{
    const row=sample?sample(clips,frame,j):Array.from({length:12},(_,k)=>clips.readInt16LE(frame*648+j*24+2*k)/(k%4===3?10000:30000))
    return new Matrix4().set(...row,0,0,0,1)
  })
  return world.map((m,j)=>{
    const parent=parents[j],t=new Vector3(),q=new Quaternion(),s=new Vector3()
    const local=parent<0?m:m.clone().premultiply(world[parent].clone().invert())
    local.decompose(t,q,s)
    return {translation:t.toArray(),rotation:q.normalize().toArray(),scale:[1,j<2?s.y:1,1]}
  })
}
export function glb(clips,{vertices,idx}=original,{name='Misa 360',doubleSided=false,sample,timeline=motions,rate=60,credit}={}){
  const doc={
    asset:{version:'2.0',generator:'AIUI Mono3D • '+name,copyright:credit??'2026 AIUI Mono3D contributors, MIT'},
    scene:0,scenes:[{name,nodes:[0,26]}],
    materials:[{name:'Rokid Green',pbrMetallicRoughness:{roughnessFactor:.82,metallicFactor:0}}],
    accessors:[],bufferViews:[],buffers:[],animations:[]
  }
  if(doubleSided)doc.materials[0].doubleSided=true
  const chunks=[]
  let offset=0
  const add=b=>{chunks.push(b);offset+=b.length}
  function accessor(type,array,range=false,target=0){
    const size={SCALAR:1,VEC3:3,VEC4:4,MAT4:16}[type]
    const view={buffer:0,byteOffset:offset,byteLength:array.byteLength}
    if(target)view.target=target
    const componentType=array instanceof Float32Array?5126:array instanceof Uint16Array?5123:5121
    const acc={type,componentType,count:array.length/size,bufferView:doc.bufferViews.push(view)-1}
    if(range){
      acc.min=Array(size).fill(Infinity);acc.max=Array(size).fill(-Infinity)
      array.forEach((v,i)=>{acc.min[i%size]=Math.min(v,acc.min[i%size]);acc.max[i%size]=Math.max(v,acc.max[i%size])})
    }
    add(Buffer.from(array.buffer,array.byteOffset,array.byteLength))
    if(offset%4)add(Buffer.alloc(4-offset%4))
    return doc.accessors.push(acc)-1
  }
  const neutral=key(clips,0,sample),bind=[]
  function matrix(i){
    if(bind[i])return bind[i]
    const n=neutral[i],m=new Matrix4().compose(new Vector3(...n.translation),new Quaternion(...n.rotation),new Vector3(...n.scale))
    if(parents[i]>=0)m.premultiply(matrix(parents[i]))
    return bind[i]=m
  }
  const positions=[],normals=[],colors=[],joints=[],weights=[]
  for(const {p,bone,tone} of vertices){
    const m=matrix(bone),intensity=(tone/255)**1.8
    positions.push(...new Vector3(...p.slice(0,3)).applyMatrix4(m).toArray())
    normals.push(...new Vector3(...p.slice(3)).applyNormalMatrix(new Matrix3().getNormalMatrix(m)).toArray())
    colors.push(.025*intensity,intensity,.105*intensity)
    joints.push(bone,0,0,0)
    weights.push(1,0,0,0)
  }
  const attributes={
    POSITION:accessor('VEC3',Float32Array.from(positions),true,34962),
    NORMAL:accessor('VEC3',Float32Array.from(normals),false,34962),
    COLOR_0:accessor('VEC3',Float32Array.from(colors),false,34962),
    JOINTS_0:accessor('VEC4',Uint8Array.from(joints),false,34962),
    WEIGHTS_0:accessor('VEC4',Float32Array.from(weights),false,34962)
  }
  doc.meshes=[{name:'Misa 1000',primitives:[{attributes,material:0,indices:accessor('SCALAR',Uint16Array.from(idx),false,34963)}]}]
  doc.nodes=[{name:'Misa',mesh:0,skin:0},...neutral.map((t,i)=>({name:names[i],...t}))]
  parents.forEach((j,i)=>{if(j>=0)(doc.nodes[j+1].children??=[]).push(i+1)})
  const inv=names.flatMap((_,i)=>matrix(i).clone().invert().toArray())
  doc.skins=[{name:'Misa skeleton',skeleton:26,joints:names.map((_,i)=>i+1),
     inverseBindMatrices:accessor('MAT4',Float32Array.from(inv))}]
  let base=0
  for(const [name,count] of timeline){
    const channels=[],samplers=[]
    const poses=Array.from({length:count},(_,i)=>key(clips,base+i,sample))
    const input=accessor('SCALAR',Float32Array.from({length:count+1},(_,i)=>i/rate),true)
    for(let j=0;j<names.length;j++)for(const path of ['translation','rotation','scale']){
      const frames=poses.map(a=>a[j][path]).concat([poses[0][j][path]])
      if(path==='rotation'){
        for(let i=1;i<frames.length;i++)
          if(frames[i].reduce((s,x,k)=>s+x*frames[i-1][k],0)<0)frames[i]=frames[i].map(x=>-x)
      }
      if(frames.every(f=>f.every((x,k)=>Math.abs(x-neutral[j][path][k])<1e-6)))continue
      const output=accessor(path==='rotation'?'VEC4':'VEC3',Float32Array.from(frames.flat()))
      channels.push({sampler:samplers.length,target:{node:j+1,path}})
      samplers.push({input,output,interpolation:'LINEAR'})
    }
    doc.animations.push({name,channels,samplers})
    base+=count
  }
  doc.buffers.push({byteLength:offset})
  const json=Buffer.from(JSON.stringify(doc))
  const J=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)])
  const header=(...ns)=>{const b=Buffer.alloc(ns.length*4);ns.forEach((x,i)=>b.writeUInt32LE(x,i*4));return b}
  return Buffer.concat([header(0x46546c67,2,28+J.length+offset,J.length,0x4e4f534a),J,
    header(offset,0x004e4942),...chunks])
}
