import {bindFrame} from './host-submit.js'
import {createLoopJobs,createLoopClock,createLoopFaults,loopTrace,createDutyLimit} from './playback-jobs.js'
import {probeTiming} from './host-capabilities.js'

// The RG host can present a single Canvas directly from the paint task.
// One queued job at a time. A new interaction cancels a stale pending view.
// Keep animation time on the monotonic clock, not the number of presents.
export function createDirectShowcase(screen,paint,{host,onSubmit,onError,trace:observer,dutyLimit,
                                                    turnHz,turnMisses=6,turning}={}){
  const duty=createDutyLimit(dutyLimit)
  // Optional turn cap (default off): after `turnMisses` paints in a row report
  // hit:false, or while turning() is true, start frames at most turnHz apart.
  if(turnHz!=null&&!(turnHz>=10&&turnHz<=48)||!(Number.isInteger(turnMisses)&&turnMisses>0)||
     turning!=null&&typeof turning!=='function')throw RangeError('Invalid turn cap')
  const api=probeTiming(host??globalThis,false)
  let sync=typeof api.requestAnimationFrame==='function'&&typeof api.cancelAnimationFrame==='function'
  let alive=true,visible=false,paused=false,epoch=0
  let {submit}=bindFrame(screen,host,{},t=>t===epoch)
  let last=0,elapsed=0,sequence=0,deadline=0,pace=null,quick=0,hot=0,hold=0,discarded=0,misses=0,turnDue=0,turnFrames=0
  const owner=()=>epoch
  const jobs=createLoopJobs(api,owner)
  const clock=createLoopClock(api,owner)
  const trace=loopTrace(observer)
  const faults=createLoopFaults(onError,()=>{
    visible=false
    cancel()
  })
  function cancel(){
    quick=hot=hold=misses=turnDue=0
    duty?.reset()
    return jobs.cancel(++epoch)
  }
  function fault(token,error,phase,fatal=false){
    if(token===epoch&&alive)
      faults.report(error,phase,elapsed,phase!=='requestAnimationFrame',fatal)
  }
  function fire(_,token){run(token)}
  function tracedTimer(token,start,ms){
    // Preserve evaluation of the observer timestamp at delivery.
    jobs.timer.queue(()=>run(token,start+ms),ms)
  }
  function queue(token,ms){
    if(token!==epoch||paused||jobs.timer.job)return
    const start=trace?.now()
    if(token!==epoch)return
    try{
      if(trace)tracedTimer(token,start,ms)
      else jobs.timer.queue(fire,ms,undefined,token)
      trace?.span('schedule',start)
    }
    catch(e){fault(token,e,'setTimeout',true)}
  }
  function run(token,due){
    if(token!==epoch||!visible||!alive)return
    let phase='clock'
    try{
      const time=clock()
      if(token!==epoch)return
      if(due!=null&&time>=due)trace?.span('wake',due,time)
      if(token!==epoch)return
      if(clock.rolledBack){
        clock.rolledBack=false
        deadline=time
        quick=hot=hold=0
        duty?.reset()
      }
      if(!paused)elapsed+=Math.max(0,time-last)*.001
      last=time
      phase='paint'
      const result=paint(screen,elapsed)
      if(token!==epoch)return
      const flushAt=trace?.now()
      trace?.span('draw',time,flushAt)
      if(token!==epoch)return
      // A native image operation can retire just the renderer (e.g.
      // pressure during allocation), leaving this loop alive. A boolean
      // false can also mean a successful cache hit on a stock renderer.
      const dropped=result?.discarded===true
      if(result?.hit===false)misses++
      else if(result?.hit===true)misses=0
      if(token!==epoch)return
      phase='flush'
      if(dropped)discarded++
      else submit?.(token)
      if(token!==epoch)return
      phase='clock'
      const end=clock()
      if(token!==epoch)return
      if(trace&&!dropped){
        trace.span('flush',flushAt,end)
        trace.submit(end,result?.poseKey,result?.hit)
        if(token!==epoch)return
      }
      if(!paused){
        const cost=end-time
        const orbit=cost>16&&cost<21
        // Keep the fractional timer phase (nearest ms), but never bank
        // early display pulses as time to sleep when RAF becomes unavailable.
        deadline=Math.max(time-3,Math.min(time+.5,deadline))+1000/(orbit?44:48)
        // Longer waits can put the RG into a persistent ~30 Hz regime.
        // No extra wait above 21 ms. The animation clock stays independent.
        // Only pace sustained cache hits. A slow paint immediately leaves this mode.
        quick=!dropped&&cost<3?quick+1:0
        if(quick>=12&&sync){
          hot=Math.max(time-17,hot)+1000/48
          deadline=hot
        }else hot=0
        pace=hot||cost>=21?null:deadline-(orbit?1.8:0)
      }
      if(!dropped){
        phase='onSubmit'
        onSubmit?.(end,++sequence)
        if(onSubmit)trace?.span('callback',end)
        if(token!==epoch)return
        faults.failures=0
        if((duty||turnHz)&&!paused){
          // Whole frame cost: paint, flush and the page callback.
          phase='clock'
          const spent=duty?clock()-time:0
          if(token!==epoch)return
          duty?.observe(spent)
          let gate=duty?time+duty.spacing():0
          if(gate>deadline)duty.hold()
          phase='turning'
          const turn=turnHz&&(turning?turning():misses>=turnMisses)
          if(token!==epoch)return
          if(turn){
            const tp=1000/turnHz
            turnDue=Math.max(time-tp*.45,turnDue)+tp
            gate=Math.max(gate,turnDue)
            turnFrames++
          }else turnDue=0
          if(gate>deadline){deadline=hold=gate}
          else hold=0
        }
      }
      if(!sync){
        phase='clock'
        const complete=onSubmit?clock():end
        queue(token,Math.max(0,Math.round(deadline-complete)))
      }
    }catch(e){
      if(token!==epoch)return
      fault(token,e,phase)
      // The next RAF owns sync retries. Never queue a second timer.
      if(!sync)queue(token,25)
    }
  }
  function display(requested,token){
    trace?.span('displayWait',requested)
    pulse(token)
  }
  function pulse(token,immediate=false){
    if(token!==epoch||paused||!visible||!alive)return
    const requested=trace?.now()
    if(token!==epoch)return
    try{jobs.raf.queue(display,undefined,requested,token)}
    catch(e){
      if(token!==epoch)return
      sync=false
      fault(token,e,'requestAnimationFrame')
    }
    // Invalidation already painted this turn. A successful display
    // request owns the next paint, just as it does after a timer fires.
    if(token!==epoch||jobs.timer.job||(sync&&immediate))return
    let delay=0
    try{
      // RAF delivery and synchronous observers can consume the entire
      // budget. Only wait for the part remaining on the playback clock.
      if(hot||hold||pace!==null||immediate){
        const now=clock()
        if(token!==epoch)return
        if(!clock.rolledBack){
          if(sync&&(hot||hold)&&now+2<Math.max(hot,hold))return
          if(!sync&&immediate)delay=Math.max(0,Math.round(deadline-now))
          else if(pace!==null)delay=Math.max(0,Math.min(3,Math.round(pace-now)))
        }
      }
    }
    catch(e){fault(token,e,'clock',true);return}
    queue(token,delay)
  }
  function restart(immediate=false){
    if(!cancel()||!alive||!visible)return
    const token=epoch
    let start
    try{start=clock()}catch(e){fault(token,e,'clock',true);return}
    if(token!==epoch)return
    deadline=start
    if(!immediate)last=deadline
    pace=null
    if(paused||!sync||immediate)run(token)
    if(token===epoch&&sync&&!paused)pulse(token,immediate)
  }
  return {
    show(){
      if(!alive||visible)return
      visible=true
      faults.restart()
      restart()
    },
    hide(){visible=false;cancel()},
    dispose(){alive=visible=false;cancel();trace?.dispose();faults.dispose();screen=paint=onSubmit=onError=submit=null},
    invalidate(){if(alive&&visible)restart(true)},
    setPaused(value){
      if(alive&&paused!==!!value){paused=!!value;restart()}
    },
    stats(){
      const {lastError,lastErrorPhase,stoppedByError,failures}=faults
      return {elapsed,visible,paused,lastError,lastErrorPhase,stoppedByError,
        consecutiveFailures:failures,detail:{mode:'direct',blit:'putImageData',discarded,...(duty&&{duty:duty.stats()}),
          ...(turnHz&&{turn:{hz:turnHz,frames:turnFrames,misses}})}}
    }
  }
}
