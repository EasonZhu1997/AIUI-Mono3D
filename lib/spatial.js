import { focalFor, reproject } from './mono3d.js'

const centred=[1,0,0,0,0,1,0,0,0,0,1,0]

// One active crop and at most one prepared crop. No per-angle allocations.
// Only rotations about the same eye preserve the rays in this image.
export function createSpatialLayer(ctx,{x,y,width,height},{
  view, focal=focalFor(), surface=(w,h)=>new Canvas(w,h), snapshot=true,
  lookahead=width*height>36000
}){
  if(![x,y,width,height].every(Number.isSafeInteger)||width<1||height<1||
     x<0||y<0||x+width>480||y+height>352||!Number.isFinite(focal)||focal<=0||
     typeof view!=='function'||typeof surface!=='function')throw RangeError('spatial layer')
  // A second upload alone regressed the RG benchmark. Keep the spare only
  // while this host can share one snapshot across the projection tiles.
  let canSnapshot=snapshot&&['createPattern','setTransform','fillRect'].every(k=>typeof ctx[k]==='function')
  lookahead=!!(lookahead&&canSnapshot)
  function slot(){
    const tile=surface(width,height)
    let buffer
    if(lookahead)try{buffer=tile.getContext('2d',{desynchronized:true})}catch{}
    return {tile,buffer:buffer||tile.getContext('2d')}
  }
  let active=slot(),spare=null,pending=-1
  const wide=width*height>36000
  const src={surface:active.tile,width,height,cx:240-x,cy:176-y,l:focal,pattern:null}
  const last=centred.slice()
  let ready=false,dirty=false
  function pressure(){
    canSnapshot=lookahead=false
    src.pattern=spare=null
    pending=-1
  }
  return {
    pressure,
    get canPrepare(){return lookahead},
    prepare(image,i){
      if(!lookahead)return
      try{
        if(!spare)spare=slot()
        if(spare.buffer===active.buffer||!spare.buffer.flush)throw Error('no second surface')
        spare.buffer.putImageData(image,0,0)
        spare.buffer.flush()
        pending=i
      }catch{
        lookahead=false;spare=null;pending=-1
      }
    },
    use(i){
      if(!spare||pending!==i||pending<0)return false
      const old=active;active=spare;spare=old;pending=-1
      src.surface=active.tile;src.pattern=null
      ready=dirty=true
      return true
    },
    upload(image){
      pending=-1;src.pattern=null
      active.buffer.putImageData(image,0,0)
      if(wide&&active.buffer.flush)active.buffer.flush()
      ready=dirty=true
    },
    compose(){
      if(!ready)return
      // Keep the last registered direction across a short sensor dropout.
      // Copy the matrix because hosts may reuse their matrix scratch storage.
      const m=view()
      if(m){
        for(let i=0;i<12;i++)if(last[i]!==m[i]){last[i]=m[i];dirty=true}
      }
      if(!dirty)return
      ctx.clearRect(0,0,480,352)
      // The pinhole denominator hardly changes near the centre or for
      // pure roll. Use one patch there and preserve detail during turns.
      const flat=Math.abs(last[8])*width+Math.abs(last[9])*height<.003*focal
      src.tileWidth=flat?width:wide?100:52
      src.tileHeight=flat?height:wide?128:88
      if(!flat&&canSnapshot&&!src.pattern&&last[10]>.24){
        try{src.pattern=ctx.createPattern(active.tile,'no-repeat')}catch{}
        if(!src.pattern)pressure()
      }
      try{reproject(ctx,src,last,focal)}catch(error){
        if(!src.pattern)throw error
        // Some hosts accept a snapshot and fail only on the first fill.
        // Discard partial tiles before drawing the same pose directly.
        pressure()
        ctx.clearRect(0,0,480,352)
        reproject(ctx,src,last,focal)
      }
      if(ctx.flush)ctx.flush()
      dirty=false
    }
  }
}
