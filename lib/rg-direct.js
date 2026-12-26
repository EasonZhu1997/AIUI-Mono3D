import {submitContext} from './host-capabilities.js'

// The RG host can present a single Canvas directly from the paint task.
// One queued job at a time. A new interaction cancels a stale pending view.
// Keep animation time on the monotonic clock, not the number of presents.
export function createDirectShowcase(screen,paint,{host,onSubmit,onError}={}){
  const api=host??{
    now:()=>performance.now(),
    requestAnimationFrame:typeof requestAnimationFrame==='function'?fn=>requestAnimationFrame(fn):null,
    cancelAnimationFrame:typeof cancelAnimationFrame==='function'?id=>cancelAnimationFrame(id):null,
    setTimeout:(fn,ms)=>setTimeout(fn,ms),clearTimeout:id=>clearTimeout(id)
  }
  let sync=typeof api.requestAnimationFrame==='function'&&typeof api.cancelAnimationFrame==='function'
  let alive=true,visible=false,paused=false,epoch=0,job=null,raf=null
  let last=0,elapsed=0,sequence=0,deadline=0,delay=0,quick=0,hot=0
  let failures=0,lastError=null,lastErrorPhase=null,stoppedByError=false,reporting=false
  function retire(task,method){
    if(task&&'id' in task)try{api[method](task.id)}catch{}
  }
  function cancel(){
    quick=hot=0
    const owner=++epoch,queued=job
    job=null
    retire(queued,'clearTimeout')
    // If cancellation synchronously reopens the page, its restart owns the
    // remaining old RAF and all newly registered work.
    if(owner!==epoch)return false
    const pulse=raf
    raf=null
    retire(pulse,'cancelAnimationFrame')
    return owner===epoch
  }
  function fault(token,error,phase,fatal=false){
    if(token!==epoch||!alive)return
    lastError=error
    lastErrorPhase=phase
    const consecutive=phase==='requestAnimationFrame'?0:++failures
    if(fatal||consecutive>=3){
      stoppedByError=fatal=true
      visible=false
      if(!cancel())return
    }
    if(onError&&!reporting){
      reporting=true
      try{onError(error,{phase,frame:elapsed,consecutive,fatal})}catch{}finally{reporting=false}
    }
  }
  function queue(token,ms){
    if(token!==epoch||paused||job!=null)return
    function wake(){if(job===wake)run(token)}
    job=wake
    try{wake.id=api.setTimeout(wake,ms)}
    catch(e){
      if(job===wake){job=null;fault(token,e,'setTimeout',true)}
      return
    }
    if(job!==wake)retire(wake,'clearTimeout')
  }
  function run(token){
    if(token!==epoch||!visible||!alive)return
    job=null
    let phase='clock'
    try{
      const time=api.now()
      if(token!==epoch)return
      if(!paused)elapsed+=Math.max(0,time-last)*.001
      last=time
      phase='paint'
      paint(screen,elapsed)
      if(token!==epoch)return
      phase='flush'
      submitContext(screen)
      if(token!==epoch)return
      phase='clock'
      const end=api.now()
      if(token!==epoch)return
      if(!paused){
        const cost=end-time
        const orbit=cost>16&&cost<21
        deadline=Math.max(time-3,deadline)+1000/(orbit?44:48)
        // Longer waits can put the RG into a persistent ~30 Hz regime.
        // No extra wait above 21 ms. The animation clock stays independent.
        // Only pace sustained cache hits. A slow paint immediately leaves this mode.
        quick=end-time<3?quick+1:0
        if(quick>=12&&sync){
          hot=Math.max(time-17,hot)+1000/48
          deadline=hot
        }else hot=0
        delay=hot||cost>=21?0:Math.max(0,Math.min(3,Math.round(deadline-end-(orbit?1.8:0))))
      }
      phase='onSubmit'
      onSubmit?.(end,++sequence)
      if(token!==epoch)return
      failures=0
      if(!sync)queue(token,Math.max(0,Math.round(deadline-end)))
    }catch(e){
      if(token!==epoch)return
      fault(token,e,phase)
      // The next RAF owns sync retries. Never queue a second timer.
      if(!sync)queue(token,25)
    }
  }
  function pulse(token){
    if(token!==epoch||paused||!visible||!alive)return
    function observe(){
      if(raf!==observe)return
      raf=null
      pulse(token)
    }
    raf=observe
    try{observe.id=api.requestAnimationFrame(observe)}
    catch(e){
      if(raf!==observe)return
      sync=false
      raf=null
      fault(token,e,'requestAnimationFrame')
    }
    if(raf!==observe)retire(observe,'cancelAnimationFrame')
    if(token!==epoch)return
    try{if(sync&&hot&&api.now()+2<hot)return}
    catch(e){fault(token,e,'clock',true);return}
    queue(token,delay)
  }
  function restart(immediate=false){
    if(!cancel()||!alive||!visible)return
    const token=epoch
    let start
    try{start=api.now()}catch(e){fault(token,e,'clock',true);return}
    if(token!==epoch)return
    deadline=start
    if(!immediate)last=deadline
    delay=0
    if(paused||!sync||immediate)run(token)
    if(token===epoch&&sync&&!paused)pulse(token)
  }
  return {
    show(){
      if(!alive||visible)return
      visible=true
      stoppedByError=false
      failures=0
      restart()
    },
    hide(){visible=false;cancel()},
    dispose(){alive=visible=false;cancel();screen=paint=onSubmit=onError=null},
    invalidate(){if(alive&&visible)restart(true)},
    setPaused(value){
      if(alive&&paused!==!!value){paused=!!value;restart()}
    },
    stats(){return {elapsed,visible,paused,lastError,lastErrorPhase,stoppedByError,
      consecutiveFailures:failures,detail:{mode:'direct',blit:'putImageData',discarded:0}}}
  }
}
