import { focalFor, reproject } from './mono3d.js'
import { bindDisplay, boundSubmit, openTile, tryPattern } from './host-capabilities.js'

const centred=[1,0,0,0,0,1,0,0,0,0,1,0]

// One active crop and at most one prepared crop. No per-angle allocations.
// Only rotations about the same eye preserve the rays in this image.
export function createSpatialLayer(ctx,{x,y,width,height},{
  view, focal=focalFor(), surface=(w,h)=>new Canvas(w,h), snapshot=true,
  lookahead=width*height>36000, onMode, host, limitBytes=width*height*8
}){
  if(![x,y,width,height].every(Number.isSafeInteger)||width<1||height<1||
     !Number.isSafeInteger(limitBytes)||limitBytes<0||
     x<0||y<0||x+width>480||y+height>352||!Number.isFinite(focal)||focal<=0||
     typeof view!=='function'||typeof surface!=='function')throw RangeError('spatial layer')
  // A second upload alone regressed the RG benchmark. Keep the spare only
  // while this host can share one snapshot across the projection tiles.
  const tileBytes=width*height*4
  const requested=!!snapshot&&limitBytes>=tileBytes
  let screen=bindDisplay(ctx,host,{createPattern:requested,setTransform:requested,
    fillRect:requested,putImageData:false,imageDataView:false,beginPath:false})
  let submit=boundSubmit(screen)
  const snapshots=!!(requested&&screen.capabilities?.createPattern!==false&&screen.canSnapshot)
  const prepareAhead=!!(lookahead&&snapshots&&limitBytes>=2*tileBytes)
  let canSnapshot=snapshots,fallback=null,epoch=0
  function report(mode,reason){
    if(reason===fallback)return
    fallback=reason
    onMode?.(mode,reason)
  }
  if(snapshot&&!requested)report('direct','snapshot-budget')
  else if(snapshot&&!snapshots)report('direct','pattern-unavailable')
  else if(lookahead&&snapshots&&!prepareAhead)report('direct','lookahead-budget')
  lookahead=prepareAhead
  function slot(token){
    const tile=surface(width,height)
    if(token!==epoch)return
    const buffer=openTile(tile,lookahead&&screen.allowDesynchronized!==false,report)
    if(token!==epoch)return
    if(!buffer)throw Error('Spatial context unavailable')
    const methods=bindDisplay(buffer,host,{createPattern:false,setTransform:false,
      fillRect:false,drawImage:false,beginPath:false,imageDataView:false,desynchronized:false})
    if(methods.capabilities?.putImageData===false)throw Error('Spatial upload unavailable')
    return {tile,buffer,submit:boundSubmit(methods)}
  }
  let active=slot(epoch),spare=null,pending=-1
  const wide=width*height>36000
  const src={surface:active.tile,width,height,cx:240-x,cy:176-y,l:focal,pattern:null}
  const last=centred.slice()
  let ready=false,dirty=false,disposed=false,blocked=false,lastError=null,peak=0
  // Estimated optional RGBA storage. The active tile is required even in
  // direct mode and native context overhead is host-specific.
  const optionalBytes=()=>((spare?1:0)+(src.pattern?1:0))*tileBytes
  function pressure(){
    epoch++
    canSnapshot=lookahead=false
    src.pattern=spare=null
    pending=-1
    blocked=true
  }
  return {
    pressure,
    stats(){return {bytes:optionalBytes(),peak,limit:limitBytes,blocked,disposed,lastError,fallback,
      prefetchBytes:spare?tileBytes:0,snapshotBytes:src.pattern?tileBytes:0,pending:pending>=0}},
    resume(){
      if(disposed)return false
      canSnapshot=snapshots
      lookahead=prepareAhead
      blocked=false
      return true
    },
    dispose(){
      if(disposed)return
      pressure()
      disposed=true
      ready=dirty=false
      active=src.surface=surface=view=ctx=screen=submit=onMode=host=null
    },
    get canPrepare(){return lookahead},
    prepare(image,i){
      if(!lookahead)return
      // Invalidate the previous index before invoking a host that may try
      // to consume it synchronously during overwrite.
      const token=++epoch
      pending=-1
      try{
        if(!spare){
          const next=slot(token)
          if(token!==epoch)return
          if(next.tile===active.tile||next.buffer===active.buffer||!next.submit)
            throw Error('no second surface')
          spare=next
          peak=Math.max(peak,optionalBytes())
        }
        if(!spare.submit)throw Error('no second surface')
        spare.buffer.putImageData(image,0,0)
        if(token!==epoch)return
        spare.submit()
        if(token===epoch)pending=i
      }catch(error){
        if(token!==epoch)return
        lastError=error?.message||'Spatial preparation failed'
        blocked=true
        lookahead=false;spare=null;pending=-1
        report('direct','lookahead-unavailable')
      }
    },
    use(i){
      if(!spare||pending!==i||pending<0)return false
      epoch++
      const old=active;active=spare;spare=old;pending=-1
      src.surface=active.tile;src.pattern=null
      ready=dirty=true
      return true
    },
    upload(image){
      if(disposed)return
      epoch++
      pending=-1;src.pattern=null
      active.buffer.putImageData(image,0,0)
      if(wide&&!disposed)active.submit?.()
      if(!disposed)ready=dirty=true
    },
    compose(){
      if(!ready)return
      // Keep the last registered direction across a short sensor dropout.
      // Copy the matrix because hosts may reuse their matrix scratch storage.
      const m=view()
      if(disposed)return
      if(m){
        for(let i=0;i<12;i++)if(last[i]!==m[i]){last[i]=m[i];dirty=true}
      }
      if(!dirty)return
      // Reprojection needs a direct fallback, including a straight view.
      // Never erase the existing frame before checking the host's veto.
      if(screen.allowDrawImage===false||screen.capabilities?.drawImage===false){
        lastError='Spatial drawing unavailable'
        throw Error(lastError)
      }
      ctx.clearRect(0,0,480,352)
      if(disposed)return
      // The pinhole denominator hardly changes near the centre or for
      // pure roll. Use one patch there and preserve detail during turns.
      const flat=Math.abs(last[8])*width+Math.abs(last[9])*height<.003*focal
      src.tileWidth=flat?width:wide?100:52
      src.tileHeight=flat?height:wide?128:88
      if(!flat&&canSnapshot&&!src.pattern&&last[10]>.24){
        const token=epoch
        const pattern=tryPattern(ctx,active.tile)
        if(disposed)return
        if(token===epoch){
          src.pattern=pattern
          if(!src.pattern){
            lastError='Spatial snapshot unavailable'
            pressure()
            report('direct','pattern-unavailable')
          }else peak=Math.max(peak,optionalBytes())
        }
      }
      if(disposed)return
      try{reproject(ctx,src,last,focal)}catch(error){
        if(!src.pattern)throw error
        // Some hosts accept a snapshot and fail only on the first fill.
        // Discard partial tiles before drawing the same pose directly.
        lastError=error?.message||'Spatial snapshot failed'
        pressure()
        report('direct','pattern-failed')
        if(disposed)return
        ctx.clearRect(0,0,480,352)
        reproject(ctx,src,last,focal)
      }
      submit?.()
      dirty=false
    }
  }
}
