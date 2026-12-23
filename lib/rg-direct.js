// The RG host can present a single Canvas directly from the paint task.
// One queued job at a time. A new interaction cancels a stale pending view.
// Keep animation time on the monotonic clock, not the number of presents.
export function createDirectShowcase(screen,paint,{host,onSubmit}={}){
  const api=host??{
    now:()=>performance.now(),
    requestAnimationFrame:typeof requestAnimationFrame==='function'?fn=>requestAnimationFrame(fn):null,
    cancelAnimationFrame:typeof cancelAnimationFrame==='function'?id=>cancelAnimationFrame(id):null,
    setTimeout:(fn,ms)=>setTimeout(fn,ms),clearTimeout:id=>clearTimeout(id)
  }
  const sync=!!(api.requestAnimationFrame&&api.cancelAnimationFrame)
  let alive=true,visible=false,paused=false,epoch=0,job=null,raf=null
  let last=0,elapsed=0,sequence=0,deadline=0,delay=0,quick=0,hot=0
  function cancel(){
    quick=hot=0
    ++epoch
    if(job!=null)api.clearTimeout(job)
    if(raf!=null)api.cancelAnimationFrame(raf)
    job=raf=null
  }
  function run(token){
    if(token!==epoch||!visible||!alive)return
    job=null
    const time=api.now()
    if(!paused)elapsed+=Math.max(0,time-last)*.001
    last=time
    paint(screen,elapsed)
    if(token!==epoch||!visible||!alive)return
    screen.flush()
    const end=api.now()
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
    onSubmit?.(end,++sequence)
    if(!sync&&!paused&&visible&&alive&&token===epoch)
      job=api.setTimeout(()=>run(token),Math.max(0,Math.round(deadline-end)))
  }
  function pulse(token){
    if(token!==epoch||paused||!visible||!alive)return
    raf=api.requestAnimationFrame(()=>pulse(token))
    if(hot&&api.now()+2<hot)return
    if(job==null)job=api.setTimeout(()=>run(token),delay)
  }
  function restart(){
    cancel()
    if(!alive||!visible)return
    last=deadline=api.now()
    delay=0
    const token=epoch
    if(!paused&&sync)pulse(token)
    else run(token)
  }
  return {
    show(){if(alive&&!visible){visible=true;restart()}},
    hide(){visible=false;cancel()},
    dispose(){alive=visible=false;cancel();screen=paint=onSubmit=null},
    invalidate(){
      if(!alive||!visible)return
      cancel()
      const token=epoch
      deadline=api.now()
      run(token)
      if(token===epoch&&sync&&!paused)pulse(token)
    },
    setPaused(value){
      if(alive&&paused!==value){paused=value;restart()}
    },
    stats(){return {elapsed,detail:{mode:'direct',blit:'putImageData',discarded:0}}}
  }
}
