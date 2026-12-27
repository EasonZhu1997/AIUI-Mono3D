// Embedded ONLY in the separate, instrumented diagnostic build. The regular
// viewer and the paired panel benchmark must never install this recorder.
export function gymProbe(metrics,now,capacity=100000){
  const events=[],origin=now()
  let overflow=false,stopped=false,drawing=false
  const us=ms=>Math.round((ms-origin)*1000)
  const clock=()=>us(now())
  function record(kind,atUs,fields){
    if(stopped)return
    if(events.length===capacity){overflow=true;return}
    events.push({kind,atUs,...fields})
  }
  function time(kind,invoke){
    if(stopped)return invoke()
    const start=clock()
    let ok=false
    try{
      const result=invoke()
      ok=true
      return result
    }finally{
      record(kind,start,{durationUs:clock()-start,ok})
    }
  }

  // Take the decision from the existing metrics instance. Neither compare
  // poses a second time nor retain a single pose key in the exported data.
  const submit=metrics.submit,input=metrics.input,present=metrics.present
  metrics.input=function(at){
    record('input',clock())
    return input.call(this,at)
  }
  metrics.submit=function(at,key,info){
    const previous=this.changed,known=key!=null&&(this.n===0||this.prev!=null)
    const result=submit.call(this,at,key,info)
    record('submit',us(at),{changed:known?previous!==this.changed:null,
      hit:typeof info.hit==='boolean'?info.hit:null,workUs:Math.round(info.costMs*1000)})
    return result
  }
  metrics.present=function(at){
    const before=this.presented
    const result=present.call(this,at)
    if(this.presented>before)record('layer',us(at))
    return result
  }
  return {
    time,
    select(at){record('selection',us(at))},
    // Only a published selection completes a load. A seek also calls
    // metrics.input, but cannot create a load measurement.
    loaded(at){record('load',us(at),{durationUs:clock()-us(at)})},
    character(hit){record('character',clock(),{hit})},
    reuse(pixels){record('reuse',clock());return pixels},
    sample(nowMs,due,hz,invoke){
      if(stopped)return invoke()
      const start=clock()
      let ok=false
      try{
        const frame=invoke()
        ok=true
        return frame
      }finally{
        record('sample',us(nowMs),{durationUs:clock()-start,ok,hz,
          lateUs:due==null?null:Math.max(0,Math.round((nowMs-due)*1000))})
      }
    },
    draw(fn,frame){
      drawing=true
      try{
        const result=time('draw',()=>fn(frame))
        if(result?.unchanged===true)record('unchanged',clock())
        return result
      }finally{drawing=false}
    },
    raster(invoke){return time(drawing?'raster':'prepare',invoke)},
    // Time the destination's actual set, after the source expression ran.
    // A shared view with no such call has no copy sample.
    surface(ctx){
      const create=ctx.createImageData,put=ctx.putImageData,flush=ctx.flush
      ctx.createImageData=function(...args){
        const picture=create.apply(this,args),set=picture.data.set
        picture.data.set=function(...items){return time('copy',()=>set.apply(this,items))}
        return picture
      }
      ctx.putImageData=function(...args){return time('write',()=>put.apply(this,args))}
      // The stock browser surface supplies an empty hook. Its cost says
      // nothing about compositor work or the time a display changed.
      if(typeof flush==='function')ctx.flush=function(...args){return time('hook',()=>flush.apply(this,args))}
      return ctx
    },
    error(){record('error',clock())},
    stop(runtime){
      if(stopped)throw Error('Capture already stopped')
      stopped=true
      const end=now()
      const {submit,pose,layer,spanMs,p95DrawMs,overflow:truncated}=metrics.report(end)
      // End at the first excluded microsecond even on a coarse browser clock.
      return {schema:'mono3d-gym/1',durationUs:us(end)+1,overflow,events,
        playback:{submit,pose,layer,spanMs,p95DrawMs,overflow:truncated},
        targetHz:runtime.profile.hz,
        counts:{draws:runtime.draws,submissions:runtime.submissions,errors:runtime.errors,
          skipped:runtime.skipped,unchanged:runtime.unchanged}}
    }
  }
}
