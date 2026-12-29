// One borrowed Mono3D arena. Only draw() may write it. The owner of the
// render pass starts, resolves and uploads the frame, even for one mesh.
import {Mono3D} from './mono3d.js'
import {inspectCharacter,misaSlots} from './character.js'

// Source groups, never ABI 1 pixels. Retain the original winding, tone,
// normal and rig slot of each vertex. Eye-v3 contains two-sided sheets.
export function characterMesh(groups){
  const {vertices,idx}=inspectCharacter(groups)
  const points=new Float32Array(vertices.length*4),slots=new Uint8Array(vertices.length)
  const normals=new Float32Array(vertices.length*3)
  vertices.forEach(({p,tone,bone},i)=>{
    points.set([p[0],p[1],p[2],tone],4*i)
    normals.set(p.slice(3),3*i)
    slots[i]=misaSlots[bone]
  })
  return {vertices:points,slots,normals,indices:new Uint16Array(idx)}
}

function meshFields(data,allow){
  if(!data||typeof data!=='object'||Object.keys(data).some(key=>!allow.includes(key)))
    throw TypeError('Unexpected mesh input')
}

function meshSnapshot(mesh,material,buffer,capacity){
  meshFields(mesh,['vertices','indices','slots','solid','normals'])
  const {vertices,indices,slots,normals,solid=0}=mesh
  if(!(vertices instanceof Float32Array)||!vertices.length||vertices.length%4||vertices.length>65536*4||
     !(indices instanceof Uint16Array)||!indices.length||indices.length%3||
     !Number.isInteger(solid)||solid<0||solid>indices.length||solid%3||
     vertices.byteLength+indices.byteLength>capacity||
     [vertices,indices,slots,normals,material].some(a=>a&&a.buffer===buffer))throw RangeError('Mesh format or arena')
  const count=vertices.length/4
  if(slots!=null&&(!(slots instanceof Uint8Array)||slots.length!==count||slots.some(i=>i>=28))||
     normals!=null&&(!slots||!(normals instanceof Float32Array)||normals.length!==count*3||
       !normals.every(Number.isFinite))||
     material!=null&&(!(material instanceof Uint8Array)||material.length!==256||material[0]))
    throw RangeError('Mesh rig or material')
  const points=new Float32Array(vertices),faces=new Uint16Array(indices)
  let bound=0
  if(!points.every(Number.isFinite)||faces.some(i=>i>=count))throw RangeError('Mesh position or index')
  for(let i=3;i<points.length;i+=4){
    bound=Math.max(bound,Math.abs(points[i-3]),Math.abs(points[i-2]),Math.abs(points[i-1]))
    const tone=points[i]
    if(!(tone>=0&&tone<=255)||material&&!Number.isInteger(tone))throw RangeError('Mesh tone')
    if(material)points[i]=material[tone]
  }
  return {points,faces,count,solid,bound,slots:slots&&new Uint8Array(slots),
    normals:normals&&new Float32Array(normals)}
}

// The live character's diffuse, rim and highlight response in world space.
// Both submission modes round the SAME posed vertex to f32 before projection.
// No camera or per-object matrix is ever factored into the source positions.
function meshLight(tone,x,y,z){
  if(!tone)return 0
  const diffuse=Math.max(0,-.47*x+.52*y+.70*z),rim=Math.max(0,1-Math.abs(z))
  const r2=rim*rim,spec=Math.max(0,.66*diffuse+.42*z),s2=spec*spec,s4=s2*s2,s8=s4*s4
  return Math.min(255,Math.max(3,tone*(.49+.58*diffuse)+(tone<26?6:61)*r2*r2+
    (tone<26?11:tone<90?43:15)*s8*s8))
}

function skinMesh(target,at,{points,slots,normals},pose){
  if(!slots){target.set(points,at);return}
  for(let i=0,j=0,n=0;i<points.length;i+=4,at+=4,n+=3){
    const k=slots[j++]*12,x=points[i],y=points[i+1],z=points[i+2]
    const a=pose[k],b=pose[k+1],c=pose[k+2],d=pose[k+4],e=pose[k+5],f=pose[k+6]
    const g=pose[k+8],h=pose[k+9],l=pose[k+10]
    target[at]=a*x+b*y+c*z+pose[k+3]
    target[at+1]=d*x+e*y+f*z+pose[k+7]
    target[at+2]=g*x+h*y+l*z+pose[k+11]
    if(!Number.isFinite(target[at]+target[at+1]+target[at+2]))throw RangeError('Posed position')
    if(normals){
      const u=normals[n],v=normals[n+1],w=normals[n+2]
      target[at+3]=meshLight(points[i+3],a*u+b*v+c*w,d*u+e*v+f*w,g*u+h*v+l*w)
    }else target[at+3]=points[i+3]
  }
}

function splitReason(group,part,limit){
  if(group.material!==part.material)return 'material'
  if(group.matrix||part.matrix)return 'matrix'
  if(group.solid<group.length&&part.asset.solid)return 'solid'
  if(group.count+part.asset.count>65536)return 'indices'
  if(group.count+part.asset.count>limit)return 'vertices'
}

function planBatches(parts,buffer,start,merge,budget,limit,capacity,boundary){
  let group,workBytes=0,indexBytes=0,mergedWork=0
  const runs=[],splits={}
  for(const part of parts){
    let reason=merge&&group&&(part.index===boundary?'prefix':splitReason(group,part,limit))
    if(merge&&group&&!reason){
      // The arena is reused, but all rebased indices live for the full
      // plan. Bound their sum, including non-adjacent compatible runs.
      const indices=indexBytes+part.asset.faces.byteLength+(group.parts.length===1?group.length*2:0)
      const work=Math.max(mergedWork,(group.count+part.asset.count)*16+
        group.length*2+part.asset.faces.byteLength)
      if(work>capacity||indices+work>budget)reason='budget'
      else{indexBytes=indices;mergedWork=work}
    }
    if(reason)splits[reason]=(splits[reason]??0)+1
    if(!merge||!group||reason){
      group={material:part.material,matrix:part.matrix,parts:[],count:0,length:0,solid:0}
      runs.push(group)
    }
    group.parts.push(part)
    group.count+=part.asset.count
    group.length+=part.asset.faces.length
    group.solid+=part.asset.solid
  }
  for(const run of runs){
    const {parts,count,solid,length}=run
    const indices=start+count*16
    run.mesh={vertices:start,indices,count,solid,length}
    run.points=new Float32Array(buffer,start,count*4)
    run.indices=new Uint16Array(buffer,indices,length)
    if(parts.length===1)run.faces=parts[0].asset.faces
    else{
      run.faces=new Uint16Array(length)
      let base=0,k=0
      for(const {asset} of parts){
        for(const i of asset.faces)run.faces[k++]=base+i
        base+=asset.count
      }
    }
    workBytes=Math.max(workBytes,count*16+length*2)
  }
  return {runs,splits,workBytes,indexBytes}
}

// The native outcode can skip an entire mesh before casting screen bounds
// to i32. A merged visible neighbour can remove that early exit. Split
// conservatively for extreme coordinates, including unprojected near-plane
// vertices. Use a margin below INT_MAX for f32 arithmetic and pixel offsets.
function unsafeProjection(matrix,focal,scale,bound){
  let m=0
  for(let i=0;i<12;i++)m=Math.max(m,Math.abs(matrix[i]))
  const extent=(bound*3+1)*m
  return extent>=1e9||extent*scale*focal/.14>=1e9
}

// A material is a shared 256-entry tone lookup. Map it once per original
// mesh and material. Different maps, model-view matrices, uint16 banks and
// new solid prefixes break a run without changing submission order.
export function createMeshBatch(renderer,entries,options={}){
  return meshStageBatch(renderer,entries,options)
}

// Only createMeshStage owns a freshly cleared pass. A standalone batch may
// follow other meshes, segments or tubes and must never replace their depth.
export function meshStageBatch(renderer,entries,{start,end,batch=false,maxBatchBytes=2*(end-start),
                                                 maxBatchVertices=65536}={},prefix){
  if(!(renderer instanceof Mono3D)||!Array.isArray(entries)||!entries.length||
     !Number.isSafeInteger(end)||end<=start||end>renderer.scratch||!renderer.meshSpan(start,end,4)||
     typeof batch!=='boolean'||!Number.isSafeInteger(maxBatchBytes)||maxBatchBytes<0||
     !Number.isSafeInteger(maxBatchVertices)||maxBatchVertices<0)
    throw RangeError('Mesh batch arena')
  let buffer=renderer.memory.buffer,sourceBytes=0,shared=0,draws=0,submissions=0,busy=false
  const materials=new Map()
  let parts=Array.from(entries,(entry,index)=>{
    meshFields(entry,['mesh','material','matrix'])
    const {mesh,material=null,matrix}=entry
    if(matrix!=null&&(matrix.length!==12||!Array.from(matrix).every(x=>Number.isFinite(x)&&Number.isFinite(Math.fround(x)))))
      throw RangeError('Model-view matrix')
    if(!materials.has(material))materials.set(material,new Map())
    const bank=materials.get(material)
    let asset=bank.get(mesh)
    if(asset)shared++
    else{
      asset=meshSnapshot(mesh,material,buffer,end-start)
      sourceBytes+=asset.points.byteLength+asset.faces.byteLength+
        (asset.slots?.byteLength??0)+(asset.normals?.byteLength??0)
      bank.set(mesh,asset)
    }
    // Keep only the bank identity, releasing the original palette and mesh.
    return {index,asset,matrix:matrix?Array.from(matrix):null,material:bank}
  })
  const materialCount=materials.size
  for(const bank of materials.values())bank.clear()
  materials.clear()
  let plan=planBatches(parts,buffer,start,batch,maxBatchBytes,maxBatchVertices,end-start,prefix?.boundary)
  let drops=0,projectionFallbacks=0,separate
  function draw(matrix,focal,pass=renderer,poses){
    if(!plan||!renderer.scale||renderer.memory.buffer!==buffer||!renderer.meshSpan(start,end,4))
      throw Error('Mesh batch requires its original live pass')
    if(busy)throw Error('Nested mesh batch')
    busy=true
    try{
      let bound=0
      for(const {index,asset} of parts){
        if(!asset.slots){bound=Math.max(bound,asset.bound);continue}
        const pose=poses?.[index]
        if(!(pose instanceof Float32Array)||pose.length!==336||pose.buffer===buffer)throw RangeError('Mesh pose')
        let size=0
        for(let i=0;i<336;i++)size=Math.max(size,Math.abs(pose[i]))
        if(!Number.isFinite(size))throw RangeError('Mesh pose')
        bound=Math.max(bound,size*(3*asset.bound+1))
      }
      const owner=plan
      let selected=owner
      if(owner.runs.length<parts.length&&unsafeProjection(matrix,focal,renderer.scale,bound)){
        separate??=planBatches(parts,buffer,start,false,0)
        selected=separate
        projectionFallbacks++
      }
      const skip=prefix?.restore(renderer,pass,matrix,focal,poses)
      for(const run of selected.runs){
        if(skip&&run.parts[0].index<prefix.layers)continue
        let at=0
        for(const {index,asset} of run.parts){
          skinMesh(run.points,at,asset,poses?.[index])
          at+=asset.points.length
        }
        run.indices.set(run.faces)
        pass.draw(run.mesh,run.matrix??matrix,focal)
        draws++
        if(plan!==owner)throw Error('Released mesh batch')
        if(prefix&&!skip&&run.parts[run.parts.length-1].index+1===prefix.layers)prefix.save(renderer)
      }
      submissions++
    }finally{busy=false}
  }
  return {draw,
    pressure(){
      if(!plan||plan.runs.length===parts.length)return false
      plan=separate??planBatches(parts,buffer,start,false,0)
      drops++
      return true
    },
    stats:()=>({meshes:parts?.length??0,materials:materialCount,shared,draws,submissions,drops,projectionFallbacks,
      maxBatchBytes,maxBatchVertices,
      drawsPerFrame:plan?.runs.length??0,sourceBytes:plan?sourceBytes:0,
      workBytes:plan?.workBytes??0,indexBytes:plan?.indexBytes??0,splits:{...plan?.splits},
      disposed:!plan}),
    dispose(){separate=plan=parts=renderer=buffer=null}
  }
}
