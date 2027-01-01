// A stage owns begin() and submits in input order. Cache one contiguous
// prefix *before* the suffix, outline and resolve. No layer can move across
// the boundary, even on an equal-depth tie or a zero-tone depth write.
function prefixPlanes(r,scale){
  const buffer=r.memory.buffer,n=480*352*scale*scale,head=r.scratch+4*n
  return {
    depth:new Uint32Array(buffer,r.scratch,n),
    color:scale===1?new Uint32Array(buffer,r.out,n):new Uint8Array(buffer,head,n),
    // begin_frame installs the palette and output address. Only the lit
    // count and the transparent-write flag change during draw at 1x.
    header:scale===1?new Uint32Array(buffer,head+4,2):null
  }
}

function prefixMatches(key,controls,poses,layers){
  if(!key||key.controls.length!==controls.length)return false
  for(let j=0;j<controls.length;j++)if(!Object.is(key.controls[j],controls[j]))return false
  for(let i=0,k=0;i<layers;i++){
    const pose=poses[i]
    if(pose)for(let j=0;j<336;j++)if(!Object.is(pose[j],key.rows[k++]))return false
  }
  return true
}

// A fresh native begin already zeroed the whole target. Keep one occupied
// span per row, including holes. Depth covers transparent samples too.
// Build views once, so restores do not allocate a pair of views per row.
function prefixSnapshot({depth,color,header},scale,room){
  const width=480*scale,height=352*scale
  let bytes=4*height+(header?.byteLength??0),size=0
  if(bytes>room)return null
  const bounds=new Uint16Array(2*height)
  for(let y=0,base=0;y<height;y++,base+=width){
    let lo=base,hi=base+width
    while(lo<hi&&!depth[lo])lo++
    if(lo===hi)continue
    while(!depth[hi-1])hi--
    // Charge a descriptor allowance as well as both array payloads.
    bytes+=256+(hi-lo)*(4+color.BYTES_PER_ELEMENT)
    if(bytes>room)return null
    size+=hi-lo
    bounds[2*y]=lo-base
    bounds[2*y+1]=hi-base
  }
  const spans=[],depths=new Uint32Array(size),colors=scale===1?new Uint32Array(size):new Uint8Array(size)
  const copied=depths.byteLength+colors.byteLength+(header?.byteLength??0)
  let pos=0
  for(let y=0;y<height;y++){
    if(!bounds[2*y+1])continue
    const at=y*width+bounds[2*y],end=y*width+bounds[2*y+1]
    const next=pos+end-at,z=depths.subarray(pos,next),ink=colors.subarray(pos,next)
    z.set(depth.subarray(at,end))
    ink.set(color.subarray(at,end))
    spans.push({at,z,ink})
    pos=next
  }
  return {spans,head:header?.slice(),bytes,copied}
}

export function meshPrefix(options,tracks,scale,owner,renderer){
  const {layers,maxBytes=4*1024*1024}=options??{}
  if(!Number.isSafeInteger(layers)||layers<1||layers>tracks.length||
     !Number.isSafeInteger(maxBytes)||maxBytes<0||
     Object.keys(options).some(k=>k!=='layers'&&k!=='maxBytes'))throw RangeError('Mesh prefix cache')
  let rowSize=0
  for(let i=0;i<layers;i++)if(tracks[i])rowSize+=336
  const minimum=256+8*13+4*rowSize+4*352*scale+(scale===1?8:0)
  let blocked=owner!==renderer&&typeof owner.meshPrefixKey!=='function'?'pass':null
  if(!blocked&&maxBytes<minimum)blocked='budget'
  let key,snapshot,repeats=0,save=false
  let bytes=0,peak=0,hits=0,saves=0,evictions=0,budgetSkips=blocked==='budget'?1:0,restoredBytes=0,savedBytes=0
  function clear(){
    if(snapshot)evictions++
    key=snapshot=null
    bytes=repeats=0
    save=false
  }
  function release(reason='released'){
    clear()
    blocked=reason
    owner=renderer=null
  }
  // Only optional allocations fail open. Never catch a draw, a sampler,
  // light validation or an invalidated renderer as a cache miss.
  function allocate(make){
    try{return make()}catch(error){
      if(!(error instanceof RangeError||error?.code==='ENOMEM'||error?.name==='OutOfMemoryError'))throw error
      release('allocation')
    }
  }
  return {
    layers,boundary:blocked?undefined:layers,
    projection(matrix){
      // Take the key and the actual projection from the same matrix values.
      if(blocked||matrix?.length!==12||typeof matrix[Symbol.iterator]!=='function'||
         matrix.buffer===renderer.memory.buffer)return matrix
      return Array.from(matrix)
    },
    restore(r,pass,matrix,focal,poses){
      save=false
      if(blocked||r!==renderer||owner!==pass||r.scale!==scale||
         !Array.isArray(matrix)||matrix.length!==12)return false
      const rig=pass===r?[]:pass.meshPrefixKey(r)
      if(!rig)return false
      if(!Number.isFinite(focal)||!matrix.every(Number.isFinite))return false
      const controls=[focal,...matrix].concat(rig)
      if(!prefixMatches(key,controls,poses,layers)){
        const previous=key?.rows
        clear()
        const cost=256+8*controls.length+4*rowSize
        if(cost>maxBytes){budgetSkips++;return false}
        const rows=previous??allocate(()=>new Float32Array(rowSize))
        if(!rows)return false
        for(let i=0,k=0;i<layers;i++)if(poses[i]){
          rows.set(poses[i],k)
          k+=336
        }
        key={controls,rows}
        bytes=cost
        peak=Math.max(peak,bytes)
        return false
      }
      // Three consecutive exact keys before reading the planes. Rotating
      // views and short holds pay no screen scan or snapshot allocation.
      if(!snapshot){save=++repeats===2;return false}
      const {depth,color,header}=prefixPlanes(r,scale)
      // Restored spans bypass draw()'s row tracking, including zero-tone depth writes.
      r.known=false
      if(header)header.set(snapshot.head)
      for(const {at,z,ink} of snapshot.spans){
        depth.set(z,at)
        color.set(ink,at)
      }
      hits++
      restoredBytes+=snapshot.copied
      return true
    },
    save(r){
      if(!save||blocked)return
      const planes=prefixPlanes(r,scale)
      const next=allocate(()=>prefixSnapshot(planes,scale,maxBytes-bytes))
      if(!next){if(!blocked)budgetSkips++;return}
      snapshot=next
      bytes+=snapshot.bytes
      peak=Math.max(peak,bytes)
      saves++
      savedBytes+=snapshot.copied
    },
    stats:()=>({layers,maxBytes,bytes,peak,hits,saves,evictions,budgetSkips,blocked,restoredBytes,savedBytes}),
    release
  }
}
