// Both functions run inside the page. Keep them self-contained.
export function install(mode){
  if(window!==top)return
  const wall=performance.now.bind(performance),enabled=location.hash==='#mono3d-stats'
  const p=window.gymProbe={mode,wall,uploads:0}
  let warm,firstUploadMs
  p.ready=new Promise((resolve,reject)=>{
    const deadline=setTimeout(()=>reject(Error('No warm gym canvas after 10 s')),10000)
    const cancel=clearTimeout
    warm=()=>{
      cancel(deadline)
      resolve({enabled,firstUploadMs,warmupUploads:p.uploads,readyMs:wall()})
    }
  })
  const proto=CanvasRenderingContext2D.prototype,put=proto.putImageData
  proto.putImageData=function(...args){
    const result=put.apply(this,args)
    if(this.canvas.id==='stage'){
      if(++p.uploads===1){
        firstUploadMs=wall()
        if(mode==='replay')queueMicrotask(()=>{while(p.uploads<24)p.advance()})
      }
      if(p.uploads===24)queueMicrotask(warm)
    }
    return result
  }

  // Deterministic input to the stock scheduler. Only in replay, replace the
  // host clock and deliver the next due timer or a 60 Hz display pulse.
  if(mode==='replay'){
    let id=0,timer,raf
    const events=p.events={timers:0,pulses:0,timerCalls:0,rafCalls:0}
    p.time=0
    performance.now=()=>p.time
    window.setTimeout=(fn,ms)=>{
      if(timer)throw Error('Concurrent gym timers')
      events.timers++
      timer={fn,at:p.time+ms,id:++id}
      return id
    }
    window.requestAnimationFrame=fn=>{
      if(raf)throw Error('Concurrent animation callbacks')
      events.pulses++
      raf={fn,at:(Math.floor(p.time*60/1000+1e-6)+1)*1000/60,id:++id}
      return id
    }
    window.clearTimeout=key=>{if(timer?.id===key)timer=null}
    window.cancelAnimationFrame=key=>{if(raf?.id===key)raf=null}
    p.pending=()=>!!(timer||raf)
    p.advance=()=>{
      const start=p.uploads
      for(let n=0;n<20&&p.uploads===start;n++){
        if(!timer)throw Error('Missing playback timer')
        if(raf&&raf.at<=timer.at){
          const {at,fn}=raf
          raf=null
          events.rafCalls++
          p.time=at
          fn(at)
        }else{
          const {at,fn}=timer
          timer=null
          events.timerCalls++
          p.time=at
          fn()
        }
      }
      if(p.uploads!==start+1)throw Error('Missing or duplicate upload')
    }
  }
  p.checks=async()=>{
    const el=id=>document.getElementById(id),panel=el('stats'),stage=el('stage')
    const {sport,model,mode:view}=gym.status()
    const info={sport,model,view,size:[stage.width,stage.height],visible:!!panel.getClientRects().length,
      text:panel.textContent,errors:gym.stats().errors}
    if(mode==='live')return info

    // Count actual property assignments after measurement, keeping the
    // instrumented setters, controls and pixel readback out of the CPU sample.
    const dom=info.dom={}
    const restore=[]
    function observe(id,proto,key,node=el(id)){
      const property=Object.getOwnPropertyDescriptor(proto,key)
      const log=dom[id]??={writes:0,redundant:0}
      Object.defineProperty(node,key,{...property,set(value){
        const before=property.get.call(this)
        property.set.call(this,value)
        log.writes++
        if(before===property.get.call(this))log.redundant++
      }})
      restore.push(()=>{delete node[key]})
    }
    observe('timeline',HTMLInputElement.prototype,'value')
    observe('time',Node.prototype,'textContent')
    observe('stats',Node.prototype,'textContent')
    // Count either replacement (old viewer) or a retained text node update.
    if(panel.firstChild instanceof Text){
      const node=panel.firstChild,replace=node.replaceData
      observe('stats',CharacterData.prototype,'data',node)
      // Native replaceData bypasses the JavaScript .data setter. Count it
      // once and check the complete resulting reading as before.
      if(typeof replace==='function'){
        node.replaceData=function(...args){
          const before=this.data
          const result=replace.apply(this,args)
          dom.stats.writes++
          if(this.data===before)dom.stats.redundant++
          return result
        }
        restore.push(()=>{delete node.replaceData})
      }
    }
    const hidden=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'hidden')
    let hiddenWrites=0
    Object.defineProperty(panel,'hidden',{...hidden,set(value){hiddenWrites++;hidden.set.call(this,value)}})
    const track=catalog.tracks[sport]
    for(let i=0;i<90;i++){
      p.advance()
      const expected=Math.round(1000*gym.status().time/(track.frames/track.fps))
      if(Number(el('timeline').value)!==expected)throw Error('Stale progress slider')
    }
    info.hiddenWrites=hiddenWrites
    info.dom=structuredClone(dom)
    const pixels=info.pixels={}
    async function capture(key){
      const data=stage.getContext('2d').getImageData(0,0,stage.width,stage.height).data
      const hash=await crypto.subtle.digest('SHA-256',data)
      pixels[key]=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
    }
    const idle=state=>{
      if(p.pending()||gym.stats().state!==state)throw Error('Work left in '+state)
      p.time+=1000
    }
    await capture('fixed')
    el('play').click()
    idle('paused')
    info.pauseText=panel.textContent
    await capture('paused')
    el('simulate').click()
    // A second timed batch, including the dispatched roll input and its
    // synchronous 3DoF redraw. Do not include the setter instrumentation.
    for(const undo of restore)undo()
    delete panel.hidden
    const uploads=p.uploads,begin=wall(),roll=el('roll')
    for(let i=0;i<30;i++){
      roll.value=i%2?'9':'-9'
      roll.dispatchEvent(new Event('input'))
    }
    info.rollMs=wall()-begin
    info.rollUploads=p.uploads-uploads
    idle('paused')
    await capture('roll')
    el('fixed').click()
    idle('paused')
    await capture('restored')
    el('play').click()
    info.resumeText=panel.textContent
    p.advance()
    Object.defineProperty(document,'hidden',{configurable:true,value:true})
    document.dispatchEvent(new Event('visibilitychange'))
    idle('hidden')
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
    p.advance()
    await capture('shown')
    info.errors=gym.stats().errors
    info.finalState=gym.stats().state
    info.controlEvents={...p.events,uploads:p.uploads}
    return info
  }
}

export async function measure(count){
  const p=window.gymProbe,start=gym.stats(),uploads=p.uploads
  const result={}
  if(p.mode==='live'){
    const times=[],proto=PlaybackMetrics.prototype,submit=proto.submit
    try{
      await new Promise(resolve=>{
        proto.submit=function(at,key,options){
          const value=submit.call(this,at,key,options)
          times.push(options.costMs)
          if(times.length===count)queueMicrotask(resolve)
          return value
        }
      })
    }finally{proto.submit=submit}
    result.drawMs=times.reduce((a,b)=>a+b,0)
    result.p95DrawMs=times.sort((a,b)=>a-b)[Math.ceil(count*.95)-1]
  }else{
    const rows=[],before={...p.events},begin=p.wall()
    for(let i=0;i<count;i++){
      p.advance()
      rows.push(gym.status().frame)
    }
    result.callbackMs=p.wall()-begin
    result.events={rows,elapsedMs:p.time}
    for(const key of Object.keys(before))result.events[key]=p.events[key]-before[key]
  }
  const end=gym.stats()
  return {...result,submissions:end.submissions-start.submissions,draws:end.draws-start.draws,
    skipped:end.skipped-start.skipped,uploads:p.uploads-uploads,errors:end.errors}
}
