// Offline level-of-detail builder for indexed, single-material triangle patches.
// Only collapse edges onto existing endpoints, never weld unrelated vertices.
// Split by bone, rigid part and material before calling this function.
export function reducePatch(xyz, indices, target, {locked=[], edgeWeight=6}={}) {
  const count=xyz.length/3;
  if(!Number.isInteger(count)||count<3||indices.length%3||!indices.length||
     !Number.isInteger(target)||target<1||!Number.isFinite(edgeWeight)||edgeWeight<0)
    throw new RangeError('invalid geometry or target');
  for(const x of xyz)if(!Number.isFinite(x))throw new RangeError('position');
  const faces=Array.from(indices);
  const pins=new Set(locked);
  for(const i of [...faces,...pins])if(!Number.isInteger(i)||i<0||i>=count)throw new RangeError('index');
  const root=Uint32Array.from({length:count},(_,i)=>i);
  const vec=(a,b)=>[xyz[3*b]-xyz[3*a],xyz[3*b+1]-xyz[3*a+1],xyz[3*b+2]-xyz[3*a+2]];
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross=(x,y)=>[x[1]*y[2]-x[2]*y[1],x[2]*y[0]-x[0]*y[2],x[0]*y[1]-x[1]*y[0]];
  const normal=(a,b,c)=>cross(vec(a,b),vec(a,c));
  let size=faces.length;
  // Intended for small procedural parts at build time. Rebuild adjacency
  // after each collapse to avoid dangling candidates on very thin surfaces.
  while(size>target*3){
    const adjacent=Array.from({length:count},()=>[]), edges=new Map();
    const border=Array.from({length:count},()=>[]);
    for(let i=0;i<size;i+=3){
      const a=faces[i],b=faces[i+1],c=faces[i+2],n=normal(a,b,c);
      const tri={a,b,c,n,len:Math.hypot(...n)};
      for(let j=0;j<3;j++){
        const x=faces[i+j],y=faces[i+(j+1)%3];
        adjacent[x].push(tri);
        const key=Math.min(x,y)*count+Math.max(x,y);
        const e=edges.get(key);
        if(e)e.used++;
        else edges.set(key,{x,y,used:1});
      }
    }
    for(const {x,y,used} of edges.values())if(used===1){
      border[x].push(y);border[y].push(x);
    }
    let best=Infinity,from=-1,to=-1;
    function assess(u,v,used){
      if(u===v||pins.has(u)||size<=used*3||used>2)return;
      if(border[u].length&&used!==1)return;
      const d=vec(u,v),dd=dot(d,d);
      let cost=dd*.04;
      if(cost>=best)return;
      for(const w of border[u])if(w!==v){
        const e=vec(u,w),q=cross(d,e);
        cost+=edgeWeight*dot(q,q)/Math.max(dot(e,e),1e-15);
      }
      for(const {a,b,c,n,len} of adjacent[u]){
        if(!len)continue;
        const err=dot(n,d)/len;
        cost+=err*err;
        if(cost>=best)return;
        if(a!==v&&b!==v&&c!==v){
          const next=normal(a===u?v:a,b===u?v:b,c===u?v:c);
          if(dot(n,next)<=0)return;
        }
      }
      if(cost<best){best=cost;from=u;to=v}
    }
    for(const {x,y,used} of edges.values()){
      assess(x,y,used);assess(y,x,used);
    }
    if(from<0)break;
    for(let j=0;j<count;j++)if(root[j]===from)root[j]=to;
    let dest=0;
    for(let i=0;i<size;i+=3){
      const a=root[faces[i]],b=root[faces[i+1]],c=root[faces[i+2]];
      if(a===b||b===c||a===c)continue;
      faces[dest++]=a;faces[dest++]=b;faces[dest++]=c;
    }
    size=dest;
  }
  const trimmed=faces.slice(0,size);
  const sources=Array.from(new Set(trimmed));
  const remap=new Map(sources.map((v,i)=>[v,i]));
  return {root,sources,indices:trimmed.map(i=>remap.get(i))};
}
