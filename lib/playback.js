// A visible running player owns one deadline and at most one rescue pulse.
// Hidden and paused players hold their clock. A paused cut/invalidation may
// paint once. Disposed is terminal. After three consecutive foreground
// failures both handles stop until an explicit play. A replacement, hide or
// disposal during a callback supersedes that callback and any later error.
// onError(error,{phase,frame,consecutive,fatal}) is optional. Reset/end/input
// are notifications, warm is speculative (disabled until reset on failure).
// A failed draw retries on the next tick. A failed submission observer cannot
// undo an already painted frame. An end notification never restarts the loop.
// Dispose fences callbacks before the final reset (the cache release hook).
import {samePose} from './playback-metrics.js'
import {createLoadBudget,createPerformanceBudget} from './playback-power.js'
import {FramePacer} from './pacing.js'

function nonnegative(ms){
  if(!Number.isFinite(ms)||ms<0)throw RangeError('Invalid playback time')
  return ms
}

function sampleClip(clip,timeMs,ended=false){
  const {count,fps,loop=true}=clip
  // Match Misa360.sample at floating point frame boundaries.
  const pos=timeMs*fps/1000
  // A one-shot ending exactly at a cycle boundary holds its final row.
  const step=ended?Math.max(0,Math.ceil(pos-1e-6)-1):Math.floor(pos+1e-6)
  const row=loop?step%count:Math.min(count-1,step)
  const phase=loop?pos/count%1:Math.min(1,pos/count)
  return {clip,timeMs,row,phase,poseKey:clip.poseKey?.(row),
    nextRowMs:!loop&&row===count-1?Infinity:(step+1-pos)*1000/fps}
}

// Time in a segment and time on its source track are separate. A short
// cycle may repeat several times inside one segment. Seeking is O(log n)
// even when multiple whole segments were missed.
export function createTimeline(source,{repeat,offsetMs=0,from=null,blendMs=0}={}){
  const clips=Array.isArray(source)?source.slice():[source]
  if(!clips.length)throw RangeError('Empty timeline')
  if(repeat!==undefined&&typeof repeat!=='boolean')throw RangeError('Invalid repeat')
  // Generic unkeyed clips can still blend using the previous clip and row.
  if(from!=null&&(typeof from!=='object'||!from.clip||!Number.isInteger(from.row)||
     from.row<0||!Number.isSafeInteger(from.clip.count)||from.row>=from.clip.count))
    throw RangeError('Invalid transition source')
  const ends=[]
  let durationMs=0
  nonnegative(offsetMs)
  nonnegative(blendMs)
  for(const clip of clips){
    if(!clip||!Number.isSafeInteger(clip.count)||clip.count<1||
       !Number.isFinite(clip.fps)||clip.fps<=0||clip.fps>1000||
       (clip.loop!==undefined&&typeof clip.loop!=='boolean')||
       (clip.poseKey!=null&&typeof clip.poseKey!=='function'))throw RangeError('Invalid clip')
    const span=clip.durationMs??clip.count*1000/clip.fps
    nonnegative(clip.offsetMs??0)
    if(!Number.isFinite(span)||span<=0||nonnegative(clip.blendMs??0)>span||
       !Number.isFinite(durationMs+span))throw RangeError('Invalid segment')
    durationMs+=span
    ends.push(durationMs)
  }
  if(blendMs>ends[0])throw RangeError('Transition longer than first segment')
  const cycles=repeat??(clips.length>1||clips[0].loop!==false)
  function sample(elapsedMs){
    nonnegative(elapsedMs)
    const ended=!cycles&&elapsedMs>=durationMs
    const local=cycles?elapsedMs%durationMs:Math.min(elapsedMs,durationMs)
    let lo=0,hi=clips.length-1
    while(lo<hi){
      const mid=(lo+hi)>>1
      if(local<ends[mid])hi=mid
      else lo=mid+1
    }
    const clip=clips[lo],segmentMs=local-(ends[lo-1]||0)
    const first=!lo&&elapsedMs<durationMs
    const frame=sampleClip(clip,(lo?0:offsetMs)+(clip.offsetMs??0)+segmentMs,ended)
    const fade=first?blendMs:clip.blendMs??0
    frame.elapsedMs=ended?durationMs:elapsedMs
    frame.segment=lo
    frame.serial=cycles?Math.floor(elapsedMs/durationMs)*clips.length+lo:lo
    frame.segmentMs=segmentMs
    frame.ended=ended
    frame.nextSegmentMs=ends[lo]-local
    frame.weight=1
    frame.from=null
    if(segmentMs<fade&&!ended){
      if(first&&from)frame.from=from
      else if(!first){
        const prev=(lo||clips.length)-1
        const span=ends[prev]-(ends[prev-1]||0)
        frame.from=sampleClip(clips[prev],(prev?0:offsetMs)+(clips[prev].offsetMs??0)+span+segmentMs)
      }
      if(frame.from){
        const t=segmentMs/fade
        frame.weight=t*t*(3-2*t)
      }
    }
    return frame
  }
  return {durationMs,sample,repeat:cycles,boundaries:Object.freeze(ends)}
}

// A target inside a source cell tolerates timer jitter around its edge.
// At 40 Hz a 30/32 Hz source needs one additional display opportunity
// every 3/4 cells. A static camera still submits each distinct pose once.
function sourceDeadline(frame,hz,phaseMs,moving,repeat,clocked){
  const fps=frame.clip.fps
  if(frame.from)return
  if(phaseMs&&hz===40&&(fps===30||fps===32)&&(moving||clocked)){
    const cell=1000/fps
    const index=Math.floor(frame.timeMs/cell+1e-6)
    const half=(index+.5)*cell+phaseMs-frame.timeMs
    if(index%(fps===30?3:4)===0&&half>0)return half
    return frame.nextRowMs+phaseMs
  }
  if(phaseMs&&hz===fps&&(hz===30||hz===40))return frame.nextRowMs+phaseMs
  if(!moving&&(fps<=hz||(repeat&&!clocked)))return frame.nextRowMs+
    (hz===40&&(fps===30||fps===32)?phaseMs:0)
}

function playbackHost(){
  return {now:()=>performance.now(),
    setTimeout:(fn,ms)=>setTimeout(fn,ms),clearTimeout:id=>clearTimeout(id),
    requestAnimationFrame:typeof requestAnimationFrame==='function'?fn=>requestAnimationFrame(fn):null,
    cancelAnimationFrame:typeof cancelAnimationFrame==='function'?id=>cancelAnimationFrame(id):null}
}

// A timer or a display pulse may advance playback. Neither owns motion time.
export function createPlayback({host=playbackHost(),profile={},adaptive=profile.adaptive??false,
                                hz=profile.hz??(adaptive?40:44),draw,metrics,onSubmit,onEnd,onHold,
                                continuous=false,phaseMs=profile.phaseMs??(adaptive?7:0),
                                warm,warmMs=profile.warmMs??4,onReset,onError,
                                onDemand=profile.onDemand??false,lowPowerHz=profile.lowPowerHz??Math.min(15,hz),
                                sustainedLoad=profile.sustainedLoad??false,
                                performance:policy=profile.performance??false}={}){
  if(!Number.isFinite(hz)||hz<1||hz>240||typeof draw!=='function'||
     (adaptive&&hz!==40&&hz!==30)||!Number.isFinite(phaseMs)||phaseMs<0||phaseMs>=12.5||
     !Number.isFinite(warmMs)||warmMs<0||
     typeof onDemand!=='boolean'||typeof profile!=='object'||Array.isArray(profile)||
     !Number.isFinite(lowPowerHz)||lowPowerHz<1||lowPowerHz>hz||
     [warm,onSubmit,onEnd,onHold,onReset,onError].some(fn=>fn!=null&&typeof fn!=='function')||
     !['now','setTimeout','clearTimeout'].every(k=>typeof host[k]==='function'))
    throw RangeError('Invalid playback host, draw or rate')
  const pacer=adaptive?new FramePacer({rates:hz===40?[40,30,15]:[30,15,10],recoveryMs:1800}):null
  const load=createLoadBudget(sustainedLoad,hz)
  const budget=createPerformanceBudget(policy,hz,lowPowerHz)
  const settings=Object.freeze({adaptive,hz,phaseMs,warmMs,onDemand,lowPowerHz,
    ...(budget&&{performance:budget.settings}),
    ...(load&&{sustainedLoad:load.settings})})
  const tracked=Object.isFrozen(profile)&&profile.width===480&&profile.height===352&&
    typeof profile.character==='string'
  let downs=0,powerDowns=0
  let watch=typeof host.requestAnimationFrame==='function'&&typeof host.cancelAnimationFrame==='function'
  let rate=hz,period=1000/hz,warmBlocked=false,previousTime=null,missMs=0
  let lastClock=null,correction=0,pendingReset=false,resetting=false
  let timeline=null,visible=true,paused=false,dead=false,finished=false,retry=false
  let pending=0,epoch=0,timer=null,raf=null,base=null,held=0,previous=null,lastDraw=null
  let lastError=null,lastErrorPhase=null,stoppedByError=false,failures=0,reporting=false
  let lowPower=false,powerHint=false,capped=false,limitedRate=lowPowerHz,idle=false,single=false,priorMs=0
  let lastStart=null,powerStart=0,powerTick=0,powerDue=-Infinity,dirty=false
  let lastCommit=null,returns=null,oldest=0
  let draws=0,submissions=0,unchanged=0,skipped=0,lookups=0,hits=0,warms=0,errors=0,lastDrawMs=null

  function clock(){
    const token=epoch,raw=host.now()
    // A synchronous host may select another timeline before returning an
    // older sample. Only its new owner may update the rollback correction.
    if(token!==epoch)return (lastClock??raw)+correction
    if(!Number.isFinite(raw))throw RangeError('Invalid playback clock')
    if(lastClock!=null&&raw<lastClock){
      // Reads and stale checks can observe rollback. Only a controlled
      // entry to play/run or a lifecycle transition may notify the host.
      correction+=lastClock-raw
      pendingReset=true
    }
    lastClock=raw
    return raw+correction
  }
  function elapsed(now){
    return base==null?held:Math.max(0,now-base)
  }
  function retire(job,method){
    // A handle can be zero, lost, or still inside registration.
    if(job&&'id' in job)try{host[method](job.id)}catch{}
  }
  function cancel(){
    const token=++epoch,t=timer
    timer=null
    retire(t,'clearTimeout')
    // A nested selection takes responsibility for the other old handle.
    // Never clear a new handle installed by that selection.
    if(token!==epoch)return false
    const r=raf
    raf=null
    retire(r,'cancelAnimationFrame')
    return token===epoch
  }
  function report(error,phase,frame,token,foreground=false,fatal=false){
    if(dead||token!==epoch)return
    budget?.interrupt()
    lastError=error
    lastErrorPhase=phase
    errors++
    const consecutive=foreground?++failures:0
    if(fatal||consecutive>=3){
      stoppedByError=fatal=true
      load?.interrupt()
      held=elapsed(lastClock+correction)
      base=null
      pending++
      if(!cancel())return
    }
    if(onError&&!reporting){
      reporting=true
      try{onError(error,{phase,frame,consecutive,fatal})}catch{}finally{reporting=false}
    }
  }
  function resetRate(){
    pacer?.reset()
    if(tracked&&capped&&limitedRate<rate){downs++;if(powerHint)powerDowns++}
    rate=capped?limitedRate:hz
    period=1000/rate
  }
  function charge(end){
    returns[oldest]=end
    oldest=(oldest+1)%returns.length
  }
  // An early return after an expensive draw can otherwise deliver 16
  // uploads in one rolling second even on a perfect 15 Hz start grid.
  // Keep the grid independent: a later completion may delay, never advance it.
  function powerDeadline(){
    return Math.max(powerDue,returns[oldest]+1000)
  }
  function powerChanged(){
    const hard=powerHint||!!load?.limited
    const ceiling=budget?.hz??hz
    const active=hard||ceiling<hz
    const target=hard?Math.min(rate,lowPowerHz):ceiling
    lowPower=hard||active&&target<=lowPowerHz
    if(capped===active&&(!active||limitedRate===target))return
    if(active)limitedRate=target
    capped=active
    resetRate()
    returns=capped?new Float64Array(Math.ceil(rate)).fill(-Infinity):null
    oldest=0
    if(capped&&lastCommit!=null)charge(lastCommit)
    if(capped&&lastStart!=null){
      powerStart=lastStart
      powerTick=1
      powerDue=powerStart+period
    }
  }
  function account(start,end,submitted,failed){
    const changed=load?.sample(start,end,submitted,powerHint)
    if(budget){
      if(changed||powerHint||load?.limited||failed||pendingReset)budget.interrupt()
      else if(budget.sample(start,end,rate)){
        powerChanged()
        return true
      }
    }
    if(changed)powerChanged()
    return changed
  }
  function interrupt(){
    load?.interrupt()
    budget?.interrupt()
  }
  function reset(interrupted=pendingReset){
    // play() can consume a clock rollback before the next run().
    if(interrupted)interrupt()
    resetRate()
    idle=warmBlocked=pendingReset=false
    missMs=0
    previousTime=null
    // Commit the new timeline and cancellation token before notifying.
    // A reset hook may synchronously hide, switch clips or dispose.
    const token=epoch
    if(onReset&&!resetting){
      resetting=true
      try{onReset()}catch(e){report(e,'onReset',null,token)}finally{resetting=false}
    }
    return token===epoch
  }
  function pulse(){
    if(!timer)return false
    const token=epoch
    try{
      const job=timer
      if((clock()<job.at&&!pendingReset)||job!==timer)return false
      timer=null
      host.clearTimeout(job.id)
      if(token!==epoch)return false
      run(false,job.at,true)
      return true
    }catch(e){report(e,'pulse',null,token,false,true);return false}
  }
  function observe(){
    if(!watch||!timer)return
    const token=epoch
    try{
      const now=clock()
      if(token!==epoch||!timer)return
      if(raf){
        if(now-raf.since<Math.max(100,period*2))return
        const previous=raf
        raf=null
        host.cancelAnimationFrame(previous.id)
        if(token!==epoch)return
      }
      const job=raf={since:now}
      job.id=host.requestAnimationFrame(()=>{
        if(raf!==job)return
        raf=null
        if(!pulse())observe()
      })
      if(raf!==job&&(!raf||raf.id!==job.id))retire(job,'cancelAnimationFrame')
    }catch(e){
      if(token!==epoch)return
      // Display pulses are optional. Keep the working timer.
      watch=false
      raf=null
      report(e,'requestAnimationFrame',null,token)
    }
  }
  function schedule(at){
    const job=timer={at},token=epoch
    try{
      const delay=Math.max(1,Math.ceil(at-clock()))
      if(timer!==job)return
      job.id=host.setTimeout(()=>{
        if(timer!==job)return
        timer=null
        try{
          // Some hosts truncate fractional delays.
          const now=clock()
          if(token!==epoch)return
          if(now<at&&!pendingReset){schedule(at);return}
          run(false,at)
        }catch(e){report(e,'timer',null,token,false,true)}
      },delay)
      if(timer!==job){
        if(!timer||timer.id!==job.id)retire(job,'clearTimeout')
        return
      }
    }catch(e){
      if(timer!==job)return
      timer=null
      report(e,'setTimeout',null,token,false,true)
      return
    }
    observe()
  }
  function run(force,due,rescued=false,restore=false){
    if(!timeline||dead||!visible||stoppedByError)return
    const token=epoch,now=clock()
    if(token!==epoch)return
    if(pendingReset||(previousTime!=null&&now-previousTime>=600)){
      if(!reset(true))return
      force=true
      due=now
    }
    // The budget belongs to the player, not to a particular clip or timer.
    // A cut before its slot replaces the pending frame, not the source clock.
    // An explicit repair of a lost surface and a paused manual repaint remain
    // synchronous. Neither may launch a second automatic drawing loop.
    if(capped){
      const available=powerDeadline()
      if(now<available&&!paused&&!finished&&!restore){
        if(force)dirty=true
        if(base==null)base=now-held
        schedule(available)
        return
      }
      // Integer timers round up by less than 1 ms. Keep the exact grid in
      // that case only. A late wake buys one sample, never a catch-up burst.
      if(now<powerDue||now>=powerDue+1){
        powerStart=now
        powerTick=0
      }
      powerDue=powerStart+(++powerTick)*1000/rate
    }
    if(dirty)force=true
    dirty=false
    lastStart=previousTime=now
    const submittedBefore=submissions,errorsBefore=errors
    let frame,moving,repeat,result,end=now,origin=due??now,phase='sample'
    try{
      frame=timeline.sample(elapsed(now))
      if(token!==epoch)return
      frame.hz=rate
      phase='continuous'
      moving=typeof continuous==='function'?continuous(frame):continuous
      if(token!==epoch)return
      // A cut may change the camera while retaining the same pose.
      repeat=!retry&&!frame.from&&!moving&&lastDraw?.segment===frame.segment&&
        samePose(previous,frame.poseKey)
      if(force||!repeat){
        phase='draw'
        draws++
        result=draw(frame)
        if(result?.then){
          Promise.resolve(result).catch(()=>{})
          throw TypeError('Prepare asynchronously before draw')
        }
        if(token!==epoch)return
        end=clock()
        if(token!==epoch)return
        lastDrawMs=end-now
        if(typeof result?.hit==='boolean'){lookups++;if(result.hit)hits++}
        if(result?.hit===false)missMs=end-now
        retry=result===false
        if(!retry){
          if(base==null&&!paused&&!finished){base=end-held;origin=end}
          previous=result?.poseKey??(frame.from?null:frame.poseKey)
          lastDraw=frame
          // unchanged confirms the correct pixels are already on screen.
          // It advances the clock without inventing a submission or present.
          if(result?.unchanged===true)unchanged++
          else{
            submissions++
            lastCommit=end
            if(capped)charge(end)
            phase='metrics.submit'
            metrics?.submit(end,previous,{hit:result?.hit,costMs:end-now})
            if(token!==epoch)return
            phase='onSubmit'
            onSubmit?.(frame,{at:end,hit:result?.hit,distance:result?.distance,poseKey:previous,costMs:end-now})
            if(token!==epoch)return
          }
          failures=0
        }
      }else{
        skipped++
        // A repeated source pose can carry new events. This notification
        // never runs for a draw (including unchanged), a retry or warm-up.
        if(onHold){
          try{
            const job=onHold(frame)
            if(job?.then){
              Promise.resolve(job).catch(()=>{})
              throw TypeError('Hold must be synchronous')
            }
          }catch(e){report(e,'onHold',frame,token)}
          if(token!==epoch)return
        }
      }
    }catch(e){
      if(token!==epoch)return
      const committed=phase==='metrics.submit'||phase==='onSubmit'
      retry=!committed
      report(e,phase,frame,token,true)
      if(token!==epoch)return
      if(!committed){
        if(!paused&&!finished){
          const retryAt=clock()+period
          if(token===epoch)schedule(retryAt)
        }
        return
      }
    }
    if(paused||finished)return
    const sleep=onDemand&&single&&timeline.repeat&&!retry&&!frame.from&&!moving&&frame.clip.count===1
    if((frame.ended&&!retry)||sleep){
      if(load||budget){
        const end=clock()
        if(token!==epoch)return
        account(now,end,submissions!==submittedBefore,errors!==errorsBefore)
      }
      // Only static, looping single-pose scenes can sleep until invalidated.
      if(sleep){
        interrupt()
        idle=true
        cancel()
        return
      }
      finished=true
      held=timeline.durationMs
      base=null
      if(cancel()){
        const finalToken=epoch
        try{onEnd?.(frame)}catch(e){report(e,'onEnd',frame,finalToken)}
      }
      // A synchronous play() from cancellation or onEnd is a cut, not
      // downtime. Only an actual stop ends the current load window.
      if(finished)interrupt()
      return
    }
    // Keep small jitter on the old grid. Rebase after a missed tick,
    // never schedule one catch-up callback per skipped row.
    // A display-only host can wake up to one refresh late. Clamping each
    // such pulse to a fraction of a tick repeatedly loses the original phase
    // (e.g. 44 Hz on a 60 Hz display degrades towards every second pulse).
    function deadline(){
      if(capped){
        const at=powerDeadline()
        // A performance ceiling must not speed up a slower, static source
        // after a cut. Keep the original explicit power-hint grid intact.
        if(budget&&!powerHint&&!load?.limited&&base!=null&&!retry&&!moving&&!frame.from&&frame.clip.fps<rate)
          return Math.max(at,base+frame.elapsedMs+Math.min(frame.nextRowMs,frame.nextSegmentMs))
        return at
      }
      let next=rescued&&now-origin<period*3?origin+period:Math.max(now-period*.45,origin)+period
      if(base!=null&&!retry){
        const start=base+frame.elapsedMs
        const wait=sourceDeadline(frame,rate,phaseMs,moving,repeat,!!pacer)
        if(wait!=null)next=start+wait
        // A single looping pose has no cut at each source period. Capping
        // here would turn a 40 Hz live view of a 60 Hz still into 60 Hz.
        const noCut=single&&timeline.repeat&&!frame.clip.blendMs&&onDemand&&frame.clip.count===1
        if(!noCut)next=Math.min(next,start+frame.nextSegmentMs)
      }
      return next
    }
    let next=deadline()
    if(!force&&!capped&&warm&&warmMs&&missMs<=warmMs&&!warmBlocked&&!moving&&!frame.from&&rate>=30&&
       result?.hit&&!result.distance&&!result.warmed&&end-now<10){
      const begin=clock()
      if(token!==epoch)return
      if(begin+warmMs+6<=next){
        let candidate
        try{
          candidate=timeline.sample(next-base)
          if(token!==epoch)return
          if(!candidate.from&&!candidate.ended){
            const stop=begin+warmMs
            warms++
            const job=warm(candidate,stop)
            if(job?.then){
              Promise.resolve(job).catch(()=>{})
              throw TypeError('Warm must be synchronous')
            }
            if(token!==epoch)return
            end=clock()
            if(token!==epoch)return
            if(end>stop)warmBlocked=true
          }
        }catch(e){
          if(token!==epoch)return
          warmBlocked=true
          report(e,'warm',candidate,token)
          if(token!==epoch)return
        }
      }
    }
    if(pacer&&!capped&&!retry&&(!force||pacer.last==null)){
      const {clip,row}=frame
      const still=frame.from||clip.count===1||(clip.loop===false&&row===clip.count-1)
      const spent=clock()-now
      if(token!==epoch)return
      const target=pacer.sample(now,spent,still?undefined:row,clip.fps,true,frame.serial)
      if(target!==rate){
        if(tracked&&target<rate)downs++
        rate=target
        period=1000/rate
        origin=now
        next=deadline()
      }
    }
    // A long foreground draw is real workload. Only idle time between
    // callbacks is a suspension, never charge it to the next sample.
    const complete=clock()
    if(token!==epoch)return
    previousTime=complete
    if((load||budget)&&account(now,previousTime,submissions!==submittedBefore,retry||errors!==errorsBefore)){
      origin=now
      next=deadline()
    }
    schedule(Math.max(previousTime+1,next))
  }
  function play(source,options={},commit,valid){
    if(dead)return
    const owner=epoch,now=clock(),inputAt=options.inputAt??now
    if(owner!==epoch)return
    if(!Number.isFinite(inputAt)||inputAt>now)throw RangeError('Invalid input time')
    // Cut from the actual last submission, including interrupted fades.
    const from=lastDraw&&{clip:lastDraw.clip,row:lastDraw.row,timeMs:lastDraw.timeMs,
      phase:lastDraw.phase,poseKey:previous,mixed:!!lastDraw.from}
    const resume=options.preserveTime&&timeline
    const settings={repeat:options.repeat??resume?.repeat,offsetMs:options.offsetMs,
      blendMs:options.blendMs,from}
    let next=createTimeline(source,settings)
    if(resume&&(resume.repeat!==next.repeat||resume.boundaries.length!==next.boundaries.length||
       resume.boundaries.some((end,i)=>end!==next.boundaries[i])))throw RangeError('Timeline boundaries changed')
    if(options.matchPhase&&timeline){
      const token=epoch,first=Array.isArray(source)?source[0]:source
      const last=timeline.sample(elapsed(now))
      if(token!==epoch)return
      settings.offsetMs=last.phase*first.count*1000/first.fps
      next=createTimeline(source,settings)
    }
    if(owner!==epoch)return
    const previousMs=elapsed(now),at=resume?previousMs:0
    pending++
    if(!cancel())return
    // Clearing a host timer can start another async selection without
    // replacing this timeline yet. Retain and rearm the old clock in that
    // case. Only the owner of both the request and the loop can publish.
    if(typeof valid==='function'){
      const token=epoch,accepted=valid()
      if(token!==epoch)return
      if(!accepted){run(false);return}
    }
    priorMs+=previousMs-at
    timeline=next
    single=next.boundaries.length===1
    previous=base=lastDraw=null
    held=at
    if(resume&&visible&&!paused)base=now-at
    finished=retry=stoppedByError=false
    failures=0
    // An adapter can publish selection-specific state only once cancellation
    // of the previous handles has completed, and before the first reset/draw.
    if(typeof commit==='function'){
      const token=epoch
      commit()
      if(token!==epoch)return
    }
    if(!reset())return
    const token=epoch
    try{metrics?.input(inputAt)}catch(e){report(e,'metrics.input',null,token)}
    if(token===epoch)run(true)
  }
  async function prepare(load,options={}){
    if(dead||!visible)return false
    const owner=pending,start=clock(),timeout=options.timeoutMs??Infinity
    if(owner!==pending)return false
    if(timeout!==Infinity)nonnegative(timeout)
    const ticket=++pending,inputAt=options.inputAt??start
    // Clock reads and option getters can synchronously replace the timeline.
    const stale=()=>ticket!==pending||options.signal?.aborted||clock()-start>=timeout||
      !!(options.preserveTime&&(finished||paused))||ticket!==pending
    if(stale())return false
    let clip
    try{clip=await load(stale)}catch(e){if(stale())return false;throw e}
    if(stale())return false
    const settings={...options,inputAt}
    if(ticket!==pending)return false
    let committed=false
    play(clip,settings,()=>{committed=true})
    return committed
  }
  function freeze(){
    interrupt()
    const token=epoch,now=clock()
    if(token!==epoch)return false
    held=elapsed(now)
    base=null
    return cancel()&&reset()
  }
  function restart(resuming=true,restore=false){
    // Sample before consuming the reset. A time origin may have changed
    // while hidden, or since the last tick before an invalidation.
    const token=epoch,now=clock()
    if(token!==epoch||!cancel()||!reset())return
    if(resuming&&!paused&&lastDraw&&!finished&&!stoppedByError)base=now-held
    run(true,undefined,false,restore)
  }
  function stats(){
    const elapsedMs=base==null?held:elapsed(clock())
    const state=dead?'disposed':stoppedByError?'error':!visible?'hidden':paused?'paused':
      finished?'ended':!timeline||idle?'idle':'running'
    const runtime=priorMs+elapsedMs
    const snapshot={state,visible,paused,idle:state==='idle',hz:rate,profile:settings,lowPower,
      ...(load&&{load:load.stats()}),
      ...(budget&&{performance:budget.stats()}),
      elapsedMs,runtimeMs:priorMs+elapsedMs,draws,submissions,unchanged,skipped,warms,
      hits,lookups,hitRate:lookups?hits/lookups:null,lastDrawMs,
      warmBlocked,errors,lastError,lastErrorPhase,stoppedByError,
      consecutiveFailures:failures}
    if(tracked)snapshot.quality={profile,targetHz:hz,currentHz:rate,downs,powerDowns,
      actualHz:runtime>0?Math.max(0,submissions-1)*1000/runtime:null,
      hitRate:snapshot.hitRate,warmAttempts:warms}
    return snapshot
  }
  return {
    play,prepare,pulse,stats,
    // A host power hint caps cadence and suppresses speculation. Leave the
    // current deadline and clip clock intact, including paused/hidden holds.
    setLowPower(value){
      if(dead||powerHint===!!value)return
      powerHint=!!value
      interrupt()
      powerChanged()
    },
    // Consumers that timestamp input and report metrics must share the
    // corrected time domain even after a host clock rollback.
    now:()=>dead?(lastClock??0)+correction:clock(),
    get hz(){return rate},
    get repeat(){return timeline?.repeat},
    get canWarm(){return !dead&&!capped&&!warmBlocked},
    get elapsedMs(){return base==null?held:elapsed(clock())},
    setPaused(value){
      if(dead||paused===!!value)return
      paused=!!value
      if(paused){
        // Commit the hold time so a camera cut cannot advance a paused pose.
        if(freeze()&&visible&&lastDraw&&!finished)run(true)
      }else if(visible)restart()
    },
    hide(){if(visible&&!dead){pending++;visible=false;freeze()}},
    show(){if(!visible&&!dead){visible=true;restart()}},
    invalidate(options){if(visible&&!dead)restart(false,options?.surfaceLost===true)},
    dispose(){
      if(dead)return
      dead=true
      visible=false
      pending++
      cancel()
      try{held=elapsed(clock())}catch{held=elapsed(lastClock+correction)}
      base=timeline=previous=lastDraw=returns=null
      if(!resetting)try{onReset?.()}catch{}
      draw=metrics=onSubmit=onEnd=onHold=warm=onReset=onError=continuous=null
    }
  }
}
