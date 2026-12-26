// Offline level-of-detail builder for indexed, single-material triangle patches.
// Only collapse edges onto existing endpoints, never weld unrelated vertices.
// Split by bone, rigid part and material before calling this function.
import {selectLod,validateLodTiers} from './lod-selection.js'
export {selectLod}

// A vertex's best outgoing edge depends only on its own incident triangles.
// Keep just those minima in the heap. Face order breaks equal-cost ties in
// the same direction as a scan of the original triangle list.
function earlier(a,b){
  return a.cost<b.cost||a.cost===b.cost&&a.order<b.order
}
function push(heap,edge){
  let i=heap.length
  while(i){
    const parent=(i-1)>>1
    if(!earlier(edge,heap[parent]))break
    heap[i]=heap[parent]
    i=parent
  }
  heap[i]=edge
}
function pop(heap){
  const first=heap[0],end=heap.pop()
  if(heap.length){
    let i=0
    while(2*i+1<heap.length){
      let child=2*i+1
      if(child+1<heap.length&&earlier(heap[child+1],heap[child]))child++
      if(!earlier(heap[child],end))break
      heap[i]=heap[child]
      i=child
    }
    heap[i]=end
  }
  return first
}

export function reducePatch(xyz, indices, target, {locked=[], edgeWeight=6,maxPlaneError=Infinity}={}) {
  const count=xyz.length/3
  if(!Number.isInteger(count)||count<3||indices.length%3||!indices.length||
     !Number.isInteger(target)||target<1||!Number.isFinite(edgeWeight)||edgeWeight<0||
     typeof maxPlaneError!=='number'||!(maxPlaneError>=0))
    throw new RangeError('invalid geometry or target')
  for(const x of xyz)if(!Number.isFinite(x))throw new RangeError('position')
  const pins=new Set(locked)
  for(const group of [indices,pins])for(const i of group)
    if(!Number.isInteger(i)||i<0||i>=count)throw new RangeError('index')
  const root=Uint32Array.from({length:count},(_,i)=>i)
  const vec=(a,b)=>[xyz[3*b]-xyz[3*a],xyz[3*b+1]-xyz[3*a+1],xyz[3*b+2]-xyz[3*a+2]]
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
  const cross=(x,y)=>[x[1]*y[2]-x[2]*y[1],x[2]*y[0]-x[0]*y[2],x[0]*y[1]-x[1]*y[0]]
  const normal=(a,b,c)=>cross(vec(a,b),vec(a,c))

  const adjacent=Array.from({length:count},()=>new Set()),faces=[]
  let size=indices.length/3
  function update(tri){
    const [a,b,c]=tri.vertices
    tri.n=normal(a,b,c)
    tri.len=Math.hypot(...tri.n)
  }
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2]
    if(size>target&&(a===b||b===c||a===c)){size--;continue}
    const tri={vertices:[a,b,c],index:i}
    update(tri)
    faces.push(tri)
    for(const vertex of tri.vertices)adjacent[vertex].add(tri)
  }

  const heap=[],best=new Array(count)
  function refresh(u){
    best[u]=null
    if(pins.has(u)||!adjacent[u].size)return
    const edges=new Map()
    function countEdge(to,order){
      const edge=edges.get(to)
      if(edge){edge.used++;edge.order=Math.min(edge.order,order)}
      else edges.set(to,{from:u,to,order,used:1,cost:0})
    }
    for(const {vertices,index} of adjacent[u]){
      const j=vertices.indexOf(u),prev=(j+2)%3
      countEdge(vertices[(j+1)%3],2*(index+j))
      countEdge(vertices[prev],2*(index+prev)+1)
    }
    const border=[]
    for(const edge of edges.values())if(edge.used===1)border.push(edge.to)
    let choice=null
    candidates:for(const edge of edges.values()){
      const {to:v,used}=edge
      if(used>2||size-used<target||border.length&&used!==1)continue
      const d=vec(u,v)
      let cost=dot(d,d)*.04
      if(choice&&cost>choice.cost)continue
      for(const w of border)if(w!==v){
        const e=vec(u,w),q=cross(d,e)
        cost+=edgeWeight*dot(q,q)/Math.max(dot(e,e),1e-15)
      }
      for(const {vertices:[a,b,c],n,len} of adjacent[u]){
        if(!len)continue
        const err=dot(n,d)/len
        // Reject a single large departure from an incident face even if
        // every other face is nearly coplanar. This is per collapse, in
        // the mesh's own units, not a bound on accumulated screen error.
        if(Math.abs(err)>maxPlaneError)continue candidates
        cost+=err*err
        if(choice&&cost>choice.cost)continue candidates
        if(a!==v&&b!==v&&c!==v){
          const next=normal(a===u?v:a,b===u?v:b,c===u?v:c)
          if(dot(n,next)<=0)continue candidates
        }
      }
      edge.cost=cost
      if(Number.isFinite(cost)&&(!choice||earlier(edge,choice)))choice=edge
    }
    if(choice){
      best[u]=choice
      push(heap,choice)
    }
  }

  if(size>target)for(let i=0;i<count;i++)refresh(i)
  while(size>target&&heap.length){
    const edge=pop(heap),{from,to,used}=edge
    if(best[from]!==edge)continue // superseded by a local update
    // If only one face remains to remove, reconsider cheaper interior
    // collapses as boundary-only candidates instead of crossing the target.
    if(size-used<target){refresh(from);continue}
    root[from]=to
    const changed=new Set([to])
    for(const tri of adjacent[from]){
      const v=tri.vertices
      for(const i of v)changed.add(i)
      if(v.includes(to)){
        for(const i of v)adjacent[i].delete(tri)
        tri.removed=true
        size--
      }else{
        v[v.indexOf(from)]=to
        adjacent[to].add(tri)
        update(tri)
      }
    }
    adjacent[from].clear()
    if(size>target)for(const i of changed)refresh(i)
  }
  // Collapse parent chains once, with path halving. Every exported root
  // directly identifies its final source vertex, including locked vertices.
  for(let i=0;i<count;i++){
    let v=i
    while(root[v]!==v){
      root[v]=root[root[v]]
      v=root[v]
    }
    root[i]=v
  }
  const trimmed=[]
  for(const tri of faces)if(!tri.removed)trimmed.push(...tri.vertices)
  const sources=Array.from(new Set(trimmed))
  const remap=new Map(sources.map((v,i)=>[v,i]))
  return {root,sources,indices:trimmed.map(i=>remap.get(i))}
}

// Build once, per material and rigid joint. Indices are local to each
// patch. Source indices preserve the original normals and skin attributes.
// Each lower tier enters on a smaller projected area than it exits.
export function buildLodLevels(patches,tiers){
  if(!Array.isArray(patches)||!patches.length||!Array.isArray(tiers))throw RangeError('LOD patches or tiers')
  validateLodTiers(tiers)
  function build(ratio,enter,exit,maxPlaneError){
    let faces=0
    const meshes=patches.map(({xyz,indices,locked})=>{
      const target=Math.ceil(indices.length/3*ratio)
      const {sources,indices:triangles}=reducePatch(xyz,indices,target,{locked,maxPlaneError})
      faces+=triangles.length/3
      return {sources,indices:triangles}
    })
    return {ratio,enter,exit,faces,meshes}
  }
  const levels=[build(1,0,0)]
  for(const {ratio,enter,exit,maxPlaneError} of tiers)levels.push(build(ratio,enter,exit,maxPlaneError))
  return levels
}
