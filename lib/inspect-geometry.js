// Offline narrow phase. +Y up, +Z toward the front camera. The view never
// participates in the 3D test. All tolerances and distances use model units.
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const mix=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t)
const orient=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
const norm=v=>Math.hypot(v[0],v[1],v[2])

export function orbit([x,y,z],yaw){
  const a=yaw*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
  return [c*x+s*z,y,c*z-s*x]
}

export function worldParts(parts,pose){
  return parts.map(part=>{
    const j=part.slot*12
    const points=part.points.map(([x,y,z])=>[
      pose[j]*x+pose[j+1]*y+pose[j+2]*z+pose[j+3],
      pose[j+4]*x+pose[j+5]*y+pose[j+6]*z+pose[j+7],
      pose[j+8]*x+pose[j+9]*y+pose[j+10]*z+pose[j+11]
    ])
    return {...part,points}
  })
}

export function box(points){
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
  for(const p of points)for(let i=0;i<3;i++){
    lo[i]=Math.min(lo[i],p[i])
    hi[i]=Math.max(hi[i],p[i])
  }
  return [lo,hi]
}
function overlap([a,b],[c,d],e,dimensions=3){
  for(let k=0;k<dimensions;k++)if(b[k]+e<c[k]||d[k]+e<a[k])return false
  return true
}

function faces({indices,points}){
  const out=[]
  for(let i=0;i<indices.length;i+=3){
    const ids=[indices[i],indices[i+1],indices[i+2]],p=ids.map(j=>points[j])
    const f={index:i/3,ids,p,box:box(p)}
    const n=cross(sub(p[1],p[0]),sub(p[2],p[0])),length=norm(n)
    if(length>0&&Number.isFinite(length))f.normal=n.map(x=>x/length)
    out.push(f)
  }
  return out
}

// Clip the first triangle to the three inward half-planes of the second.
// Used for coplanar triangles and for actual projected overlap, never boxes.
function clip(a,b){
  const sign=Math.sign(orient(...b))
  let poly=a
  for(let i=0;i<3&&poly.length;i++){
    const u=b[i],v=b[(i+1)%3],next=[]
    let p=poly.at(-1),d=sign*orient(u,v,p)
    for(const q of poly){
      const t=sign*orient(u,v,q)
      if((t<0)!==(d<0))next.push(mix(p,q,d/(d-t)))
      if(t>=0)next.push(q)
      p=q;d=t
    }
    poly=next
  }
  return poly
}
function area(poly){
  let twice=0
  for(let i=2;i<poly.length;i++)twice+=orient(poly[0],poly[i-1],poly[i])
  return Math.abs(twice)/2
}
const side=(p,f)=>dot(sub(p,f.p[0]),f.normal)

// A section of a triangle by a plane is a single point or an interval.
// Keep the 3D endpoints so the resulting witness can be reprojected.
function section(p,direction,distances){
  const points=[]
  for(let i=0;i<3;i++){
    const j=(i+1)%3,a=distances[i],b=distances[j]
    if(a===0)points.push(p[i])
    if(a*b<0)points.push(mix(p[i],p[j],a/(a-b)))
  }
  const ts=points.map(v=>dot(v,direction))
  return {lo:Math.min(...ts),hi:Math.max(...ts),p:points[0],t:ts[0]}
}
function test(a,b,epsilon,minLength){
  const snap=d=>Math.abs(d)<=epsilon?0:d
  const da=a.p.map(p=>snap(side(p,b))),db=b.p.map(p=>snap(side(p,a)))
  const outside=d=>Math.min(...d)>0||Math.max(...d)<0
  if(outside(da)||outside(db))return
  if(da.every(d=>!d)||db.every(d=>!d)){
    const n=a.normal.map(Math.abs),axis=n.indexOf(Math.max(...n))
    const flatten=p=>p.map(v=>[v[(axis+1)%3],v[(axis+2)%3]])
    const poly=clip(flatten(a.p),flatten(b.p))
    if(!poly.length)return
    // Coplanar area can be an intentional overlay. Never certify a crossing.
    const span=norm(sub(a.box[1],a.box[0]))
    return area(poly)>epsilon*span?{kind:'suspect',reason:'coplanar'}:{kind:'touch'}
  }
  const axis=cross(a.normal,b.normal),size=norm(axis)
  if(!size)return
  const dir=axis.map(x=>x/size),u=section(a.p,dir,da),v=section(b.p,dir,db)
  const lo=Math.max(u.lo,v.lo),hi=Math.min(u.hi,v.hi)
  if(hi<lo-epsilon)return
  const cuts=d=>Math.min(...d)<0&&Math.max(...d)>0
  if(!cuts(da)||!cuts(db)||hi-lo<=epsilon)return {kind:'touch'}
  const segment=[lo,hi].map(t=>dir.map((x,i)=>u.p[i]+(t-u.t)*x))
  const length=hi-lo
  return length>minLength?{kind:'intersection',length,segment}:
    {kind:'suspect',reason:'short',length,segment}
}

function adjacent(a,b,x,y){
  if(a===b)return x.ids.some(i=>y.ids.includes(i))
  // Distinct material groups are independent unless explicitly welded.
  return a.weld&&a.weld===b.weld&&a.slot===b.slot&&
    x.p.some(p=>y.p.some(q=>p.every((n,j)=>n===q[j])))
}
function bestView(segment,views){
  let view=views[0],max=-1
  for(const yaw of views){
    const [a,b]=segment.map(p=>orbit(p,yaw)),span=Math.hypot(a[0]-b[0],a[1]-b[1])
    if(span>max){view=yaw;max=span}
  }
  return view
}

// Retain the longest witness of each kind per concrete part pair. Do not
// terminate after a shared edge: another face pair may cross on the same pose.
function contacts(a,b,{epsilon,minLength,views},allowContact){
  if(!overlap(a.box,b.box,epsilon))return []
  const hits=new Map()
  for(const x of a.faces)for(const y of b.faces){
    if((a===b&&y.index<=x.index)||!overlap(x.box,y.box,epsilon))continue
    const hit=test(x,y,epsilon,minLength)
    if(!hit)continue
    if(hit.kind==='touch'){
      if(adjacent(a,b,x,y))hit.kind='adjacent'
      else if(allowContact)hit.kind='allowed'
    }
    const old=hits.get(hit.kind)
    if(old&&(old.length||0)>=(hit.length||0)){old.count++;continue}
    const view=hit.segment?bestView(hit.segment,views):views[0]
    hits.set(hit.kind,{...hit,view,parts:[a.name,b.name],faces:[x.index,y.index],count:(old?.count||0)+1})
  }
  return [...hits.values()]
}

function projected(part,view){
  if(!part.projections.has(view)){
    const points=part.points.map(p=>orbit(p,view))
    part.projections.set(view,{points,box:box(points)})
  }
  return part.projections.get(view)
}
function projectedFaces(part,{points}){
  return part.faces.map(({index,ids})=>{
    const p=ids.map(i=>points[i])
    return {index,p,box:box(p)}
  })
}
// A shell can have several faces under a sample. Compare the two frontmost
// surfaces there, independent of index order. This is a pairwise witness,
// not a visibility guarantee against the rest of the model.
function nearest(triangles,p){
  let depth=-Infinity,index
  for(const f of triangles){
    const [a,b,c]=f.p,area=orient(a,b,c)
    if(!area)continue
    const u=orient(b,c,p)/area,v=orient(c,a,p)/area
    if(u<0||v<0||u+v>1)continue
    const z=u*a[2]+v*b[2]+(1-u-v)*c[2]
    if(z>depth){depth=z;index=f.index}
  }
  return {index,depth}
}
function occlusion(a,b,view,epsilon){
  const u=projected(a,view),v=projected(b,view)
  if(!overlap(u.box,v.box,0,2))return
  u.faces??=projectedFaces(a,u)
  v.faces??=projectedFaces(b,v)
  for(const x of u.faces)for(const y of v.faces){
    if(!overlap(x.box,y.box,0,2)||!orient(...x.p)||!orient(...y.p))continue
    const poly=clip(x.p,y.p)
    if(area(poly)<=epsilon*norm(sub(x.box[1],x.box[0])))continue
    const sample=[0,1].map(k=>poly.reduce((sum,p)=>sum+p[k],0)/poly.length)
    const first=nearest(u.faces,sample),second=nearest(v.faces,sample)
    const gap=first.depth-second.depth
    if(Number.isFinite(gap)&&Math.abs(gap)>epsilon)return {kind:'occlusion',view,parts:[a.name,b.name],faces:[first.index,second.index],
      front:gap>0?a.name:b.name,gap:Math.abs(gap),sample}
  }
}

// Keep inspecting the valid faces even when a neighbouring face collapses.
export function preparePart(part,checkFaces){
  part.box=box(part.points)
  if(!checkFaces)return []
  part.projections=new Map()
  const all=faces(part)
  part.faces=all.filter(f=>f.normal)
  return all.filter(f=>!f.normal).map(f=>f.index)
}
export function inspectRule(rule,parts,options){
  const hits=[],pairs=rule.pairs.map(([i,j])=>[parts[i],parts[j]]).filter(([a,b])=>a.faces.length&&b.faces.length)
  for(const [a,b] of pairs)hits.push(...contacts(a,b,options,rule.allowContact))
  if(!hits.length&&options.occlusion)for(const view of options.views){
    // One witness per rule and yaw is enough to establish projected overlap.
    for(const [a,b] of pairs){
      if(a===b)continue
      const hit=occlusion(a,b,view,options.epsilon)
      if(hit){hits.push(hit);break}
    }
  }
  return hits
}
