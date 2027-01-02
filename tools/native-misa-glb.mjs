// Offline GLB 2.0 export. The native model component owns playback, looping
// and scene lights. Only the root's rotation differs between camera presets.
import {createHash} from 'node:crypto'
import {product} from '../lib/matrix.js'
import {inspectCharacter,misaSlots} from '../lib/character.js'
import {motions} from '../examples/characters/misa-4062/render.mjs'
import * as orbit from '../examples/characters/misa-360/model.mjs'
import * as eye from '../examples/characters/misa-eye-v3/model.mjs'
import * as silk from '../examples/characters/misa-taichi/source.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'

const wardrobe=['original','songfeng','boxing']

// Same compact joint order and hierarchy as Misa 360, including both thumbs.
const names=['Eye.R','Eye.L','Head','Index.R','Middle.R','Ring.R','Little.R','Palm.R','Forearm.R','UpperArm.R',
  'Index.L','Middle.L','Ring.L','Little.L','Palm.L','Forearm.L','UpperArm.L','Thumb.R','Spine',
  'Foot.R','Shin.R','Thigh.R','Foot.L','Shin.L','Thigh.L','Hips','Thumb.L']
const parents=[2,2,18,7,7,7,7,8,9,18,14,14,14,14,15,16,18,7,25,20,21,25,23,24,25,-1,14]
const yaw=degrees=>[0,Math.sin(degrees*Math.PI/360),0,Math.cos(degrees*Math.PI/360)]
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3]
const unit=a=>{
  const n=Math.hypot(...a)
  if(!Number.isFinite(n)||n===0)throw RangeError('Invalid Misa axis')
  return a.map(x=>x/n)
}

// Source matrices are row-major affine transforms. glTF MAT4 is column-major.
function inverse([a,b,c,x,d,e,f,y,g,h,i,z]){
  const r=[e*i-f*h,c*h-b*i,b*f-c*e,0,f*g-d*i,a*i-c*g,c*d-a*f,0,d*h-e*g,b*g-a*h,a*e-b*d,0]
  const det=a*r[0]+b*r[4]+c*r[8]
  for(let k=0;k<12;k+=4)r[k+3]=-x*r[k]-y*r[k+1]-z*r[k+2]
  return r.map(v=>v/det)
}
function localPose(m,j){
  const [a,d,g]=unit([m[0],m[4],m[8]]),[b,e,h]=unit([m[1],m[5],m[9]]),[c,f,i]=unit([m[2],m[6],m[10]])
  const q=a+e+i>0?[h-f,c-g,d-b,1+a+e+i]:
    a>e&&a>i?[1+a-e-i,b+d,c+g,h-f]:e>i?[b+d,1+e-a-i,f+h,c-g]:[c+g,f+h,1+i-a-e,d-b]
  const pose={translation:[m[3],m[7],m[11]],rotation:unit(q)}
  if(j<2)pose.scale=[1,Math.hypot(m[1],m[5],m[9]),1]
  return pose
}
function pose(world){
  const inv=world.map(inverse)
  return world.map((m,j)=>localPose(parents[j]<0?m:product(inv[parents[j]],m),j))
}

// Recompose the neutral TRS before binding. Source matrices contain tiny
// quantization errors, and the skin and node transforms must cancel exactly.
function bindMatrices(neutral){
  const world=[]
  function matrix(j){
    if(world[j])return world[j]
    const {translation:[a,b,c],rotation:[x,y,z,w],scale}=neutral[j],s=scale?.[1]??1
    const m=[1-2*(y*y+z*z),2*s*(x*y-z*w),2*(x*z+y*w),a,
      2*(x*y+z*w),s*(1-2*(x*x+z*z)),2*(y*z-x*w),b,
      2*(x*z-y*w),2*s*(y*z+x*w),1-2*(x*x+y*y),c]
    return world[j]=parents[j]<0?m:product(matrix(parents[j]),m)
  }
  return names.map((_,j)=>matrix(j))
}

function source(scene,model,actions,local){
  const catalog=new Map()
  let mesh
  if(scene==='eye'||scene==='360'){
    mesh=scene==='eye'?eye:orbit
    const data=scene==='eye'?eye.clips():orbit.tracks()
    let base=0
    for(const [id,count] of motions){
      const start=base
      catalog.set(id,{count,fps:60,sample:i=>names.map((_,j)=>Array.from({length:12},(_,k)=>
        data.readInt16LE((start+i)*648+j*24+2*k)/(k%4===3?10000:30000)))})
      base+=count
    }
  }else{
    mesh=model==='all'?{}:silk
    let frames
    // A Gym project can ship three independent outfits with the same
    // choreography. Budget more keys for the standalone Tai Chi project.
    const tai=(start,count)=>({count,fps:silk.fps,smooth:scene==='gym' ? .0022 : .00055,sample:i=>{
      frames??=silk.motion()
      return names.map((_,j)=>silk.row(frames,start+i,j))
    }})
    catalog.set('taichi',tai(0,silk.count))
    if(scene==='taichi'){
      for(const c of silk.clips)catalog.set(c.id,tai(c.start*c.fps,c.frames-1))
      actions??=['taichi']
    }else{
      // The existing Gym source supplies the verified outfit and raw pose
      // chunks. Use its packer hook to avoid building a second renderer.
      const {meta,pack}=gymAssets(local,1,(id,groups)=>{
        if(model==='all'&&wardrobe.includes(id))mesh[id]=inspectCharacter(groups)
        else if(id===model)mesh=inspectCharacter(groups)
        return {descriptor:{id},bytes:Buffer.alloc(0)}
      })
      for(const {id,frames:count,fps} of meta.tracks.slice(1)){
        const asset=pack.manifest.assets.find(a=>a.id===id)
        const data=Buffer.concat(asset.chunks.map(p=>pack.chunks.get(p.sha256)))
        catalog.set(id,{count,fps,sample:i=>misaSlots.map(s=>{
          const off=i*1344+s*48
          return Array.from({length:12},(_,k)=>data.readFloatLE(off+4*k))
        })})
      }
    }
  }
  actions??=[...catalog.keys()]
  if(Array.from(actions).some(id=>!catalog.has(id)))throw RangeError('Invalid Misa actions')
  return {mesh,tracks:actions.map(id=>({id,...catalog.get(id)}))}
}

function writer(doc){
  const chunks=[],seen=new Map()
  let offset=0
  function add(type,array,target,range=false){
    const width={SCALAR:1,VEC3:3,VEC4:4,MAT4:16}[type]
    const bytes=Buffer.from(array.buffer,array.byteOffset,array.byteLength)
    const componentType=array instanceof Float32Array?5126:array instanceof Uint16Array?5123:5121
    const key=[type,componentType,target,range,createHash('sha256').update(bytes).digest('hex')].join('/')
    if(seen.has(key))return seen.get(key)
    const view={buffer:0,byteOffset:offset,byteLength:bytes.length,target}
    const a={type,componentType,count:array.length/width,bufferView:doc.bufferViews.push(view)-1}
    if(range){
      a.min=Array(width).fill(Infinity)
      a.max=Array(width).fill(-Infinity)
      array.forEach((x,i)=>{
        const k=i%width
        a.min[k]=Math.min(a.min[k],x)
        a.max[k]=Math.max(a.max[k],x)
      })
    }
    chunks.push(bytes)
    offset+=bytes.length
    if(offset%4){chunks.push(Buffer.alloc(4-offset%4));offset+=4-offset%4}
    const index=doc.accessors.push(a)-1
    seen.set(key,index)
    return index
  }
  function finish(){
    doc.buffers=[{byteLength:offset}]
    const raw=Buffer.from(JSON.stringify(doc))
    const json=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)])
    const words=(...a)=>{const b=Buffer.alloc(a.length*4);a.forEach((n,i)=>b.writeUInt32LE(n,4*i));return b}
    return Buffer.concat([words(0x46546c67,2,28+json.length+offset,json.length,0x4e4f534a),
      json,words(offset,0x004e4942),...chunks])
  }
  return {add,finish}
}

function skin(doc,add,{vertices,idx},initial){
  const neutral=pose(initial),bind=bindMatrices(neutral)
  const inv=bind.map(inverse),positions=[],normals=[],colors=[],joints=[],weights=[]
  for(const {bone,tone,p:[x,y,z,u,v,w]} of vertices){
    const m=bind[bone],n=inv[bone],g=(tone/255)**1.8
    for(const k of [0,4,8])positions.push(m[k]*x+m[k+1]*y+m[k+2]*z+m[k+3])
    normals.push(...unit([0,1,2].map(k=>n[k]*u+n[k+4]*v+n[k+8]*w)))
    colors.push(.025*g,g,.105*g)
    joints.push(bone,0,0,0)
    weights.push(1,0,0,0)
  }
  const attributes={
    POSITION:add('VEC3',Float32Array.from(positions),34962,true),
    NORMAL:add('VEC3',Float32Array.from(normals),34962),
    COLOR_0:add('VEC3',Float32Array.from(colors),34962),
    JOINTS_0:add('VEC4',Uint8Array.from(joints),34962),
    WEIGHTS_0:add('VEC4',Float32Array.from(weights),34962)
  }
  doc.meshes=[{name:'Misa',primitives:[{attributes,material:0,indices:add('SCALAR',Uint16Array.from(idx),34963)}]}]
  doc.nodes=[{name:'Misa',mesh:0,skin:0},...neutral.map((t,j)=>({name:names[j],...t}))]
  parents.forEach((p,j)=>{if(p>=0)(doc.nodes[p+1].children??=[]).push(j+1)})
  const matrices=inv.flatMap(m=>[m[0],m[4],m[8],0,m[1],m[5],m[9],0,m[2],m[6],m[10],0,m[3],m[7],m[11],1])
  doc.skins=[{skeleton:26,joints:names.map((_,j)=>j+1),inverseBindMatrices:add('MAT4',Float32Array.from(matrices))}]
}

// Keep source timestamps. Only the long, continuous Tai Chi track is
// simplified, measuring glTF LINEAR (SLERP for rotations) at every source
// row. Split when the local translation or quaternion error exceeds budget.
function simplify(values,rotation,tolerance){
  const end=values.length-1,keys=[0],pending=[[0,end]]
  const limit=rotation?tolerance:.00035
  while(pending.length){
    const [lo,hi]=pending.pop()
    const a=values[lo],b=values[hi]
    let worst=limit*limit,split=0
    const cos=rotation?dot(a,b):1
    if(cos<0&&hi-lo>1)split=(lo+hi)>>1
    else{
      const arc=cos<.999999?Math.acos(cos):0,s=Math.sin(arc)
      for(let i=lo+1;i<hi;i++){
        const t=(i-lo)/(hi-lo),u=arc?Math.sin((1-t)*arc)/s:1-t,v=arc?Math.sin(t*arc)/s:t
        let e=0
        for(let k=0;k<a.length;k++)e+=(a[k]*u+b[k]*v-values[i][k])**2
        if(e>worst){worst=e;split=i}
      }
    }
    if(split)pending.push([split,hi],[lo,split])
    else keys.push(hi)
  }
  return keys
}

// Gym uses symmetric palms. A thin tube follows the same 52-segment cord
// profile, with an animated grip centre, span, radius of swing and phase.
function cordMesh(doc,add,parent){
  const positions=[],normals=[],indices=[]
  for(let i=0;i<=52;i++){
    const t=i/52,a=Math.PI*t,x=2*t-1-.52*Math.sin(2*a),y=-Math.sin(a)
    const [nx,ny]=unit([Math.PI*Math.cos(a),2-1.04*Math.PI*Math.cos(2*a)])
    for(let k=0;k<4;k++){
      const c=Math.cos(k*Math.PI/2),s=Math.sin(k*Math.PI/2),j=i*4+k,next=i*4+(k+1)%4
      normals.push(nx*c,ny*c,s)
      positions.push(x+.012*nx*c,y+.006*ny*c,.007*s)
      if(i<52)indices.push(j,next,j+4,next,next+4,j+4)
    }
  }
  const attributes={POSITION:add('VEC3',Float32Array.from(positions),34962,true),NORMAL:add('VEC3',Float32Array.from(normals),34962)}
  doc.materials.push({doubleSided:true,pbrMetallicRoughness:{baseColorFactor:[.04,.7,.12,1],metallicFactor:0}})
  doc.meshes.push({primitives:[{attributes,material:1,indices:add('SCALAR',Uint16Array.from(indices),34963)}]})
  const node=doc.nodes.push({name:'Rope',mesh:1,scale:[0,0,0]})-1
  doc.nodes[parent].children.push(node)
  return node
}
function cordPose(world,t){
  const grip=j=>[0,4,8].map(k=>world[j][k+3]-.063*world[j][k+1])
  const a=grip(7),b=grip(14),angle=t*Math.PI
  return {translation:a.map((x,k)=>(x+b[k])/2),rotation:[Math.sin(angle),0,0,Math.cos(angle)],
    scale:[(b[0]-a[0])/2,1.21-.18*Math.cos(2*angle),1]}
}

function channel(anim,add,node,path,values,fps,{smooth=false,step=false}={}){
  const rotation=path==='rotation'
  if(rotation)for(let i=1;i<values.length;i++)
    if(dot(values[i-1],values[i])<0)values[i]=values[i].map(x=>-x)
  const keys=smooth?simplify(values,rotation,smooth):values.map((_,i)=>i)
  const input=add('SCALAR',Float32Array.from(keys,i=>i/fps),undefined,true)
  const output=add(rotation?'VEC4':'VEC3',Float32Array.from(keys.flatMap(i=>values[i])))
  const sampler=anim.samplers.push({input,output,interpolation:step?'STEP':'LINEAR'})-1
  anim.channels.push({sampler,target:{node,path}})
}

function animation(doc,add,track,rope,loop){
  const {id,count,fps,sample,smooth}=track
  const anim={name:id,samplers:[],channels:[],extras:{fps,frames:count}}
  const poses=[],cord=[]
  for(let i=0;i<=count;i++){
    const row=i<count||smooth?i:loop?0:count-1
    const world=sample(row)
    poses.push(pose(world))
    if(id==='rope')cord.push(cordPose(world,row/count))
  }
  for(let j=0;j<names.length;j++)for(const path of Object.keys(poses[0][j])){
    const values=poses.map(p=>p[j][path]),neutral=doc.nodes[j+1][path]
    if(values.every(v=>v.every((x,k)=>Math.abs(x-neutral[k])<1e-6)))continue
    channel(anim,add,j+1,path,values,fps,{smooth,step:!smooth})
  }
  if(rope!==undefined){
    if(cord.length)for(const path of Object.keys(cord[0]))channel(anim,add,rope,path,cord.map(p=>p[path]),fps,{step:true})
    else channel(anim,add,rope,'scale',[[0,0,0],[0,0,0]],fps/count)
  }
  return anim
}

// Each outfit has its own rig under a visibility node. The animation
// accessor cache, neutral pose, Turn and rope are shared. A single mounted
// src avoids asynchronous resource swaps when crossing outfit boundaries.
function combineOutfits(doc,add,meshes,initial,parent){
  const root=doc.nodes[parent]
  const offsets=[0],switches=[]
  for(const [index,name] of wardrobe.entries()){
    if(index){
      const part={}
      skin(part,add,meshes[name],initial)
      const offset=doc.nodes.length
      offsets.push(offset)
      const [node,...bones]=part.nodes,rig=part.skins[0]
      node.mesh=doc.meshes.push(part.meshes[0])-1
      node.skin=doc.skins.push({...rig,skeleton:rig.skeleton+offset,joints:rig.joints.map(j=>j+offset)})-1
      for(const b of bones){
        b.name=name+'_'+b.name
        if(b.children)b.children=b.children.map(j=>j+offset)
      }
      doc.nodes.push({...node,name},...bones)
      doc.scenes[0].nodes.push(offset)
    }
    const visible=index?0:1
    switches.push(doc.nodes.push({name:name+'Group',children:[doc.skins[index].skeleton],
      scale:[visible,visible,visible]})-1)
  }
  root.children.splice(0,1,...switches)
  doc.animations=wardrobe.flatMap((name,index)=>doc.animations.map(anim=>{
    const a={...anim,name:name+'_'+anim.name,samplers:anim.samplers.slice(),
      channels:anim.channels.map(({sampler,target})=>({sampler,target:target.node<parent?
        {...target,node:target.node+offsets[index]}:target}))}
    for(const [i,node] of switches.entries()){
      const v=i===index?[1,1,1]:[0,0,0]
      channel(a,add,node,'scale',[v,v],a.extras.fps/a.extras.frames,{step:true})
    }
    return a
  }))
}

export function buildNativeMisaGlb(options={}){
  const {scene='eye',model=scene==='taichi'?'songfeng':'original',actions,bench=false,
    turn=scene==='gym',loop=true,local}=options
  if(actions!==undefined&&(!Array.isArray(actions)||!actions.length||new Set(actions).size!==actions.length))
    throw RangeError('Invalid Misa actions')
  if(!['eye','360','gym','taichi'].includes(scene)||!(scene==='gym'?[...wardrobe,'all']:scene==='taichi'?['songfeng']:['original']).includes(model)||
    (options.light!==undefined&&options.light!=='original')||[bench,turn,loop].some(v=>typeof v!=='boolean')||
    (bench&&(scene!=='eye'||actions!==undefined||turn))||(local&&scene!=='gym'))
    throw RangeError('Invalid Misa options')
  const {mesh,tracks}=source(scene,model,bench?['Jog']:actions,local)
  const asset={version:'2.0',generator:'AIUI Mono3D'}
  if(model==='all'||model==='songfeng'||tracks.some(t=>t.smooth))asset.copyright='Songfeng V3 and T24 motion, Mono3D demo use. See misa-taichi/ASSETS.md.'
  const doc={asset,scene:0,accessors:[],bufferViews:[],animations:[],
    materials:[{name:'Rokid Green',doubleSided:true,pbrMetallicRoughness:{roughnessFactor:.82,metallicFactor:0}}]}
  const {add,finish}=writer(doc)
  const initial=tracks[0].sample(0)
  skin(doc,add,model==='all'?mesh.original:mesh,initial)
  const parent=doc.nodes.push({name:'Turn',children:[doc.skins[0].skeleton],rotation:yaw(bench?90:0)})-1
  doc.scenes=[{nodes:[0,parent]}]
  if(options.still){
    if(scene!=='eye'||turn||bench||actions?.length!==1)throw RangeError('Specify one Eye pose for a still')
    return {glb:finish(),clips:[]}
  }
  const rope=tracks.some(t=>t.id==='rope')?cordMesh(doc,add,parent):undefined
  const fixed=tracks.map(track=>animation(doc,add,track,rope,loop))
  // Leave headroom for the jump and explicitly restore unit scale on a
  // clip change. The cord and skeleton share this parent and the same clock.
  if(rope!==undefined)for(const a of fixed){
    const v=a.name==='rope'?[.88,.88,.88]:[1,1,1]
    channel(a,add,parent,'scale',[v,v],a.extras.fps/a.extras.frames,{step:true})
  }
  if(bench){
    // Ten exact Jog cycles and a 5 s hold on either side of the 15 s turn.
    const track=tracks[0]
    const run=animation(doc,add,{...track,id:'Bench',count:1500,sample:i=>track.sample(i%track.count)},rope,loop)
    const values=Array.from({length:1501},(_,i)=>yaw(90+24*Math.min(15,Math.max(0,i/60-5))))
    channel(run,add,parent,'rotation',values,60,{step:true})
    doc.animations.push(run)
  }
  doc.animations.push(...fixed)
  if(turn)for(const anim of fixed){
    const rotated={...anim,name:anim.name+'Turn',channels:anim.channels.slice(),samplers:anim.samplers.slice()}
    const {fps,frames}=anim.extras
    const duration=frames/fps
    // A full revolution every half second would make the rope hard to
    // follow. Use a small out-and-back arc on short exercise cycles.
    const angles=duration<2.5?[0,20*duration,0,-20*duration,0]:[0,90,180,270,360]
    channel(rotated,add,parent,'rotation',angles.map(yaw),4/duration)
    doc.animations.push(rotated)
  }
  if(bench||turn)for(const anim of fixed){
    const q=doc.nodes[parent].rotation
    channel(anim,add,parent,'rotation',[q,q],anim.extras.fps/anim.extras.frames)
  }
  if(model==='all')combineOutfits(doc,add,mesh,initial,parent)
  const clips=doc.animations.map(a=>a.name)
  // A named alias lets the Page replay a completed form without a timer,
  // a seek API or a new model. All samplers refer to the existing accessors.
  for(const a of doc.animations.slice())if(
    scene==='taichi'&&options.replayForms&&/^q/.test(a.name)||options.replayClips?.includes(a.name))
    doc.animations.push({...a,name:a.name+'Replay'})
  return {glb:finish(),clips}
}
