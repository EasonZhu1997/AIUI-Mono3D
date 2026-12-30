// Construct the host closure outside the owner/host scope. The gate is
// private to the slot. Once empty even an archived wake has no path back
// to a hidden page that the host destroys without calling unload.
function loopWake(gate){
  function wake(){
    if(gate.job!==wake)return
    if(!gate.ready){gate.early=true;return}
    // Snapshot before reentry. The host can overwrite wake.at but not
    // the private deadline, payload or generation.
    const {fn,at,token}=gate
    gate.job=gate.fn=null
    gate.at=gate.token=gate.id=undefined
    gate.ready=false
    if(token===undefined)fn()
    else fn(at,token)
  }
  return wake
}

// Shared by timer-driven, display-driven and mixed loops. Cancellation can
// synchronously replace a loop, even before the retiring handle is returned.
export function createLoopJobs(host,owner,display=null){
  function slot(request,drop,pair){
    let active
    // Some hosts retain callbacks separately from object handles or add
    // annotations of their own. Keep readiness and the handle in the slot.
    const gate={job:null,fn:null,at:undefined,token:undefined,id:undefined,ready:false,early:false}
    function retire(id,prior){
      // A hot cancel hook owns the same request, never a different queue.
      const now=pair?.()
      if(!gate.ready||gate.id!==id&&!Object.is(gate.id,id)){
        try{
          if(prior)(now?.request===prior.request?now:prior).stop.call(host,id)
          else host[drop](id)
        }catch{}
      }
    }
    function cancel(){
      const {ready,id}=gate,prior=active
      active=null
      gate.job=gate.fn=null
      gate.at=gate.token=gate.id=undefined
      gate.ready=gate.early=false
      if(ready)retire(id,prior)
    }
    function queue(fn,delay,at,token=undefined){
      if(gate.job)return
      const wake=gate.job=loopWake(gate)
      gate.fn=fn
      gate.at=at
      gate.token=token
      try{
        const ops=pair?.()
        if(gate.job!==wake)return
        if(pair&&!ops){cancel();return}
        active=ops
        const id=ops?ops.request.call(host,wake):delay===undefined?host[request](wake):host[request](wake,delay)
        if(gate.job!==wake){retire(id,ops);return}
        gate.id=id
        gate.ready=true
        if(gate.early)throw Error('Synchronous '+request+' delivery')
      }catch(error){
        if(gate.job!==wake)return
        cancel()
        throw error
      }
    }
    return {queue,cancel,get job(){return gate.job},get at(){return gate.at}}
  }
  const timer=slot('setTimeout','clearTimeout')
  const raf=slot('requestAnimationFrame','cancelAnimationFrame',display)
  return {timer,raf,cancel(token){
    timer.cancel()
    if(token!==owner())return false
    raf.cancel()
    return token===owner()
  }}
}

// Record before invoking the host. Once a fatal event commits it belongs to
// the old owner even if cleanup synchronously starts a new one. A nonfatal
// observer may itself encounter a fatal. Never recurse on observer errors.
export function createLoopFaults(onError,stop){
  let reporting=false,notifyingFatal=false
  const state={
    errors:0,lastError:null,lastErrorPhase:null,failures:0,stoppedByError:false,
    restart(){state.stoppedByError=false;state.failures=0},
    dispose(){onError=null},
    report(error,phase,frame,foreground=false,fatal=false){
      const consecutive=foreground?++state.failures:0
      fatal=fatal||consecutive>=3
      const notify=onError
      state.errors++
      state.lastError=error
      state.lastErrorPhase=phase
      if(fatal){
        state.stoppedByError=true
        stop()
      }
      if(!notify||reporting&&(!fatal||notifyingFatal))return
      const nested=reporting
      reporting=true
      notifyingFatal=fatal
      try{notify(error,{phase,frame,consecutive,fatal})}catch{}finally{
        reporting=nested
        notifyingFatal=false
      }
    }
  }
  return state
}

// Reading time never calls a reset hook. The loop consumes a rollback at
// the next safe transition. A clock may re-enter the host before returning.
export function createLoopClock(host,owner){
  let last=null,correction=0
  function now(){
    const token=owner(),raw=host.now()
    if(token!==owner())return (last??raw)+correction
    if(!Number.isFinite(raw))throw RangeError('Invalid playback clock')
    if(last!=null&&raw<last){
      correction+=last-raw
      now.rolledBack=true
    }
    last=raw
    return raw+correction
  }
  now.rolledBack=false
  now.last=()=>(last??0)+correction
  return now
}

// Diagnostics are optional even on a failing host. A malformed observer
// must never turn a successful upload into a retry or take over the loop.
export function loopTrace(observer){
  if(!observer)return null
  return {
    now(){try{return observer.now()}catch{return NaN}},
    span(name,start,end){try{observer.span(name,start,end)}catch{}},
    submit(at,key,hit){try{observer.submit(at,key,hit)}catch{}},
    dispose(){observer=null}
  }
}

// Optional cost-based submission limit. It keeps the share of time spent
// producing frames (draw plus submit plus page callback) at or below `limit`
// by spacing frame starts at least cost/limit apart. At 0.8 a 19 ms frame
// starts no more often than every 23.75 ms. It never touches motion time;
// the owner still samples the clip clock, so slowing only skips poses.
// Default off: a long wait can leave an RG in a persistent ~30 Hz regime.
// Fast attack, slow decay: a rise is charged at once, a drop over ~4 frames.
export function createDutyLimit(limit){
  if(limit==null||limit===false)return null
  if(typeof limit!=='number'||!(limit>=.2&&limit<=1))throw RangeError('dutyLimit must be between 0.2 and 1')
  let smooth=0,held=0
  return {
    limit,
    observe(cost){
      if(!Number.isFinite(cost)||cost<0)return
      smooth=cost>=smooth?cost:smooth*.75+cost*.25
    },
    // Minimum spacing between frame starts, in ms.
    spacing(){return smooth/limit},
    // Count a frame whose start was pushed back by the limit.
    hold(){held++},
    reset(){smooth=0},
    stats(){return {limit,costMs:smooth,spacingMs:smooth/limit,held}}
  }
}
