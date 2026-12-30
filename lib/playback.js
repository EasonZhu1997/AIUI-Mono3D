// Playback deadlines, ownership and failure rules are in docs/HOST-COMPATIBILITY.md.
import {samePose} from './playback-metrics.js'
import {createLoadBudget,createPerformanceBudget} from './playback-power.js'
import {FramePacer} from './pacing.js'
import {createLoopClock,createLoopFaults,loopTrace,createDutyLimit} from './playback-jobs.js'
import {createDeadlineJobs,sourceDeadline} from './playback-deadlines.js'

function nonnegative(ms){
  if(!Number.isFinite(ms)||ms<0)throw RangeError('Invalid playback time')
  return ms
}

function sampleClip(clip,timeMs,ended=false,elapsedMs,segment,serial,segmentMs,nextSegmentMs){
  const {count,fps,loop=true}=clip
  // Match Misa360.sample at floating point frame boundaries.
  const pos=timeMs*fps/1000
  // A one-shot ending exactly at a cycle boundary holds its final row.
  const step=ended?Math.max(0,Math.ceil(pos-1e-6)-1):Math.floor(pos+1e-6)
  const row=loop?step%count:Math.min(count-1,step)
  const phase=loop?pos/count%1:Math.min(1,pos/count)
  const poseKey=clip.poseKey?.(row)
  const nextRowMs=!loop&&row===count-1?Infinity:(step+1-pos)*1000/fps
  // One fresh, fully shaped frame. Callbacks may retain it indefinitely.
  // A transition source still exposes just its original six fields.
  if(elapsedMs===undefined)return {clip,timeMs,row,phase,poseKey,nextRowMs}
  return {clip,timeMs,row,phase,poseKey,nextRowMs,elapsedMs,segment,serial,
    segmentMs,ended,nextSegmentMs,weight:1,from:null}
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
    const frame=sampleClip(clip,(lo?0:offsetMs)+(clip.offsetMs??0)+segmentMs,ended,
      ended?durationMs:elapsedMs,lo,cycles?Math.floor(elapsedMs/durationMs)*clips.length+lo:lo,
      segmentMs,ends[lo]-local)
    const fade=first?blendMs:clip.blendMs??0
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

function playbackHost(){
  const lexical=fn=>typeof fn==='function'?arg=>fn(arg):null
  return {now:()=>performance.now(),
    setTimeout:(fn,ms)=>setTimeout(fn,ms),clearTimeout:id=>clearTimeout(id),
    get requestAnimationFrame(){return lexical(requestAnimationFrame)},
    get cancelAnimationFrame(){return lexical(cancelAnimationFrame)}}
}

// A timer or a display pulse may advance playback. Neither owns motion time.
export function createPlayback({host=playbackHost(),profile={},adaptive=profile.adaptive??false,
                                hz=profile.hz??(adaptive?40:44),draw,metrics,trace:observer,onSubmit,onEnd,onHold,
                                continuous=false,phaseMs=profile.phaseMs??(adaptive?7:0),
                                warm,warmMs=profile.warmMs??4,onReset,onError,
                                onDemand=profile.onDemand??false,lowPowerHz=profile.lowPowerHz??Math.min(15,hz),
                                sustainedLoad=profile.sustainedLoad??false,
                                performance:policy=profile.performance??false,
                                dutyLimit=profile.dutyLimit??null,turnHz=profile.turnHz??null}={}){
  if(!Number.isFinite(hz)||hz<1||hz>240||typeof draw!=='function'||
     (adaptive&&hz!==40&&hz!==30)||!Number.isFinite(phaseMs)||phaseMs<0||phaseMs>=12.5||
     !Number.isFinite(warmMs)||warmMs<0||
     typeof onDemand!=='boolean'||typeof profile!=='object'||Array.isArray(profile)||
     !Number.isFinite(lowPowerHz)||lowPowerHz<1||lowPowerHz>hz||
     [warm,onSubmit,onEnd,onHold,onReset,onError].some(fn=>fn!=null&&typeof fn!=='function')||
     turnHz!=null&&!(turnHz>=10&&turnHz<=hz)||
     !['now','setTimeout','clearTimeout'].every(k=>typeof host[k]==='function'))
    throw RangeError('Invalid playback host, draw or rate')
  const pacer=adaptive?new FramePacer({rates:hz===40?[40,30,15]:[30,15,10],recoveryMs:1800}):null
  const forecast=pacer&&warm&&warmMs?Object.create(FramePacer.prototype):null
  const duty=createDutyLimit(dutyLimit)
  const load=createLoadBudget(sustainedLoad,hz)
  const budget=createPerformanceBudget(policy,hz,lowPowerHz)
  const settings=Object.freeze({adaptive,hz,phaseMs,warmMs,onDemand,lowPowerHz,
    ...(budget&&{performance:budget.settings}),
    ...(duty&&{dutyLimit}),...(turnHz&&{turnHz}),
    ...(load&&{sustainedLoad:load.settings})})
  const tracked=Object.isFrozen(profile)&&profile.width===480&&profile.height===352&&
    typeof profile.character==='string'
  let downs=0,powerDowns=0
  let rate=hz,period=1000/hz,warmBlocked=false,lastEnd=null,missMs=0
  let resetting=false,redraw=false,sending
  let timeline=null,visible=true,paused=false,dead=false,finished=false,retry=false
  let pending=0,rev=0,base=null,held=0,previous=null,lastDraw=null
  let lowPower=false,powerHint=false,capped=false,limitedRate=lowPowerHz,idle=false,single=false,priorMs=0
  let lastStart=null,powerStart=0,powerTick=0,powerDue=-Infinity,dirty=false
  let lastCommit=null,returns=null,oldest=0
  let draws=0,submissions=0,unchanged=0,skipped=0,lookups=0,hits=0,warms=0,lastDrawMs=null,turnFrames=0

  // Each run captures its id before entering host code. A new revision
  // retires that run even when a host reuses the same numeric handle.
  const owner=()=>rev
  const clock=createLoopClock(host,owner)
  const trace=loopTrace(observer)
  const jobs=createDeadlineJobs(host,owner,clock,()=>period,run,report,trace)
  const {schedule,pulse}=jobs
  const faults=createLoopFaults(onError,()=>{
    load?.interrupt()
    held=elapsed(clock.last())
    base=null
    pending++
    cancel()
  })
  function elapsed(now){
    return base==null?held:Math.max(0,now-base)
  }
  function cancel(){return jobs.cancel(++rev)}
  function report(error,phase,frame,id,foreground=false,fatal=false){
    if(dead||id!==rev)return
    budget?.interrupt()
    faults.report(error,phase,frame,foreground,fatal)
  }
  function resetRate(){
    pacer?.reset()
    duty?.reset()
    if(tracked&&capped&&limitedRate<rate){downs++;if(powerHint)powerDowns++}
    rate=capped?limitedRate:hz
    period=1000/rate
  }
  function charge(end){
    returns[oldest]=end
    oldest=(oldest+1)%returns.length
  }
  function powerAt(){
    return Math.max(powerDue,returns[oldest]+1000)
  }
  function repaintAt(now){
    const step=Math.max(1000/(lastDraw?.hz||rate),duty?.spacing()||0)
    return Math.max(now,lastStart+step,capped?powerAt():0)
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
      if(changed||powerHint||load?.limited||failed||clock.rolledBack)budget.interrupt()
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
  function reset(interrupted=clock.rolledBack){
    // play() can consume a clock rollback before the next run().
    if(interrupted)interrupt()
    resetRate()
    idle=warmBlocked=clock.rolledBack=false
    missMs=0
    lastEnd=null
    // Commit the new timeline and cancellation token before notifying.
    // A reset hook may synchronously hide, switch clips or dispose.
    const id=rev
    if(onReset&&!resetting){
      resetting=true
      try{onReset()}catch(e){report(e,'onReset',null,id)}finally{resetting=false}
    }
    return id===rev
  }
  function finishFrame(frame,id,now,sent,errors,sleep){
    if(load||budget){
      const end=clock()
      if(id!==rev)return
      account(now,end,submissions!==sent,faults.errors!==errors)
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
      const endId=rev
      try{onEnd?.(frame)}catch(e){report(e,'onEnd',frame,endId)}
      // A deferred command in the terminal submission owns one repaint
      // of the frozen clock. A cut, hide or disposal from onEnd wins.
      if(redraw&&rev===endId)schedule(repaintAt(now))
    }
    // A synchronous play() from cancellation or onEnd is a cut, not
    // downtime. Only an actual stop ends the current load window.
    if(finished)interrupt()
    return
  }
  function keepsDeadline(frame,next,now,cost,position,fps,serial){
    // Only the read-only rate table is shared. The live pacer must still
    // sample once, after warming, with the actual cost of this tick.
    const target=Object.assign(forecast,pacer).sample(now,cost,position,fps,true,serial)
    return target===rate||target>=30&&sourceTarget(frame,target,false,false,now+1000/target)===next
  }
  function speculate(id,next,frame,result,near,now,position,fps,serial){
    try{
      if(near===undefined)near=!result.distance
      if(id!==rev||!near||result.warmed||id!==rev)return
    }catch(e){
      if(id===rev){
        warmBlocked=true
        report(e,'warm',frame,id)
      }
      return
    }
    const begin=clock()
    if(id!==rev)return
    if(begin+warmMs+6<=next){
      let candidate
      try{
        // A tier change may replace this deadline. Check both ends of the
        // warm budget: more work can trigger a drop or prevent recovery.
        if(forecast&&(!keepsDeadline(frame,next,now,begin-now+warmMs,position,fps,serial)||
           rate<hz&&!keepsDeadline(frame,next,now,begin-now,position,fps,serial)))return
        if(id!==rev||capped)return
        candidate=timeline.sample(next-base)
        if(id!==rev)return
        if(!candidate.from&&!candidate.ended){
          const stop=begin+warmMs
          warms++
          const job=warm(candidate,stop)
          if(job?.then){
            Promise.resolve(job).catch(()=>{})
            throw TypeError('Warm must be synchronous')
          }
          if(id!==rev)return
          const end=clock()
          if(id!==rev)return
          trace?.span('warm',begin,end)
          if(end>stop)warmBlocked=true
        }
      }catch(e){
        if(id!==rev)return
        warmBlocked=true
        trace?.span('warm',begin)
        report(e,'warm',candidate,id)
        if(id!==rev)return
      }
    }
  }
  function deadline(frame,now,origin,rescued,moving,repeat){
    if(capped){
      const at=powerAt()
      if(budget&&!powerHint&&!load?.limited&&base!=null&&!retry&&!moving&&!frame.from&&frame.clip.fps<rate)
        return Math.max(at,base+frame.elapsedMs+Math.min(frame.nextRowMs,frame.nextSegmentMs))
      return at
    }
    const next=rescued&&now-origin<period*3?origin+period:Math.max(now-period*.45,origin)+period
    return sourceTarget(frame,rate,moving,repeat,next)
  }
  function sourceTarget(frame,target,moving,repeat,next){
    if(base!=null&&!retry){
      const start=base+frame.elapsedMs
      const wait=sourceDeadline(frame,target,phaseMs,moving,repeat,!!pacer)
      if(wait!=null)next=start+wait
      const noCut=single&&timeline.repeat&&!frame.clip.blendMs&&onDemand&&frame.clip.count===1
      if(!noCut)next=Math.min(next,start+frame.nextSegmentMs)
    }
    return next
  }
  function run(force,due,rescued=false,restore=false){
    if(!timeline||dead||!visible||faults.stoppedByError)return
    const id=rev,now=clock()
    if(id!==rev)return
    if(due!=null&&now>=due)trace?.span('wake',due,now)
    if(id!==rev)return
    if(clock.rolledBack||(lastEnd!=null&&now-lastEnd>=600)){
      if(!reset(true))return
      force=true
      due=now
    }
    if(capped){
      const available=powerAt()
      if(now<available&&!paused&&!finished&&!restore){
        if(force)dirty=true
        if(base==null)base=now-held
        schedule(available)
        return
      }
      if(now<powerDue||now>=powerDue+1){
        powerStart=now
        powerTick=0
      }
      powerDue=powerStart+(++powerTick)*1000/rate
    }
    if(dirty)force=true
    dirty=false
    lastStart=lastEnd=now
    const sent=submissions,errors=faults.errors
    let frame,moving,repeat,result,hit,near,drawStart,end=now,origin=due??now,phase='sample'
    try{
      frame=timeline.sample(elapsed(now))
      if(id!==rev)return
      frame.hz=rate
      phase='continuous'
      moving=typeof continuous==='function'?continuous(frame):continuous
      if(id!==rev)return
      // Optional turn cap: a moving view (e.g. a yaw turn) runs at turnHz.
      if(turnHz&&moving&&!capped&&turnHz<rate)frame.hz=turnHz
      // A cut may change the camera while retaining the same pose.
      repeat=!redraw&&!retry&&!frame.from&&!moving&&lastDraw?.segment===frame.segment&&
        samePose(previous,frame.poseKey)
      if(force||!repeat){
        phase='draw'
        // Consume the request before calling out. A new one from draw,
        // metrics or onSubmit belongs to the next tick, even on a hold.
        redraw=false
        if(trace){
          drawStart=trace.now()
          trace.span('sample',now,drawStart)
          if(id!==rev)return
        }
        draws++
        result=draw(frame)
        const then=id===rev&&result?.then
        if(id!==rev){
          try{Promise.prototype.then.call(result,null,()=>{})}catch{}
          return
        }
        if(then){
          if(typeof then==='function'){
            // Binding the intrinsic avoids probing a callable proxy's length and name.
            const invoke=Function.prototype.call.bind(then,result)
            Promise.resolve({then:invoke}).catch(()=>{})
          }
          throw TypeError('Prepare asynchronously before draw')
        }
        end=clock()
        if(id!==rev)return
        trace?.span('draw',drawStart,end)
        if(id!==rev)return
        // Accessors can replace this run. Commit only a complete result.
        hit=result?.hit
        if(id!==rev)return
        if(result!==false){
          let key=result?.poseKey
          if(id!==rev)return
          if(key==null){
            key=frame.from?null:result===frame?key:frame.poseKey
            if(id!==rev)return
          }
          const same=result?.unchanged===true
          if(id!==rev)return
          lastDrawMs=end-now
          if(typeof hit==='boolean'){
            lookups++
            if(hit)hits++
            else missMs=end-now
          }
          retry=false
          if(base==null&&!paused&&!finished){base=end-held;origin=end}
          previous=key
          lastDraw=frame
          // unchanged confirms the correct pixels are already on screen.
          // It advances the clock without inventing a submission or present.
          if(same)unchanged++
          else{
            submissions++
            lastCommit=end
            if(capped)charge(end)
            trace?.submit(end,key,hit)
            if(id!==rev)return
            phase='metrics.submit'
            metrics?.submit(end,key,{hit,costMs:end-now})
            if(id!==rev)return
            phase='onSubmit'
            if(onSubmit){
              // A failed distance read also rules out speculative work.
              near=false
              const distance=result?.distance
              if(id!==rev)return
              near=!distance
              sending=rev
              try{onSubmit(frame,{at:end,hit,distance,poseKey:key,costMs:end-now})}
              finally{sending=null}
              if(id!==rev)return
            }
            if(metrics||onSubmit)trace?.span('callback',end)
            if(id!==rev)return
          }
          faults.failures=0
        }else{
          lastDrawMs=end-now
          retry=true
        }
      }else{
        skipped++
        // A repeated source pose can carry new events. This notification
        // never runs for a draw (including unchanged), a retry or warm-up.
        if(onHold){
          const heldAt=trace?.now()
          if(id!==rev)return
          try{
            const job=onHold(frame)
            if(job?.then){
              Promise.resolve(job).catch(()=>{})
              throw TypeError('Hold must be synchronous')
            }
          }catch(e){report(e,'onHold',frame,id)}
          trace?.span('callback',heldAt)
          if(id!==rev)return
        }
      }
    }catch(e){
      if(id!==rev)return
      const committed=phase==='metrics.submit'||phase==='onSubmit'
      if(committed)trace?.span('callback',end)
      else if(phase==='draw')trace?.span('draw',drawStart)
      if(id!==rev)return
      retry=!committed
      report(e,phase,frame,id,true)
      if(id!==rev)return
      if(!committed){
        if(!paused&&!finished){
          const retryAt=clock()+period
          if(id===rev)schedule(retryAt)
        }
        return
      }
    }
    if(paused||finished){
      if(redraw)schedule(repaintAt(now))
      else if(due!=null)cancel()
      return
    }
    const sleep=onDemand&&single&&timeline.repeat&&!retry&&!redraw&&!frame.from&&!moving&&frame.clip.count===1
    if((frame.ended&&!retry)||sleep)
      return finishFrame(frame,id,now,sent,errors,sleep)
    let next=deadline(frame,now,origin,rescued,moving,repeat)
    const turning=turnHz&&moving&&!capped&&!retry&&turnHz<rate
    // A capped turn is no stall: keep the level, forget the gap.
    if(turning&&pacer){const l=pacer.level;pacer.reset();pacer.level=l}
    const pacing=pacer&&!capped&&!retry&&!turning&&(!force||pacer.last==null)
    let position,fps,serial
    if(pacing){
      const {clip,row}=frame
      const still=frame.from||clip.count===1||(clip.loop===false&&row===clip.count-1)
      position=still?undefined:row
      fps=clip.fps
      serial=frame.serial
      if(id!==rev)return
    }
    if(!force&&!capped&&warm&&warmMs&&missMs<=warmMs&&!warmBlocked&&!moving&&!frame.from&&rate>=30&&
       hit&&end-now<10){
      speculate(id,next,frame,result,near,now,position,fps,serial)
      if(id!==rev)return
    }
    if(pacing&&!capped){
      const spent=clock()-now
      if(id!==rev)return
      const target=pacer.sample(now,spent,position,fps,true,serial)
      if(target!==rate){
        if(tracked&&target<rate)downs++
        rate=target
        period=1000/rate
        origin=now
        next=deadline(frame,now,origin,rescued,moving,repeat)
      }
    }
    // A long foreground draw is real workload. Only idle time between
    // callbacks is a suspension, never charge it to the next sample.
    const complete=clock()
    if(id!==rev)return
    lastEnd=complete
    if((load||budget)&&account(now,lastEnd,submissions!==sent,retry||faults.errors!==errors)){
      origin=now
      next=deadline(frame,now,origin,rescued,moving,repeat)
    }
    if(redraw)next=Math.min(next,now+period)
    if(turning){
      const tp=1000/turnHz,at=Math.max(now-tp*.45,origin)+tp
      if(at>next)next=at
      turnFrames++
    }
    if(duty&&!retry){
      // The whole turn counts: sample, draw, upload, submit and the page callback.
      duty.observe(lastEnd-now)
      const spaced=now+duty.spacing()
      if(spaced>next){next=spaced;duty.hold()}
    }
    schedule(Math.max(lastEnd+1,next))
  }
  function play(source,options={},commit,valid){
    if(dead)return
    const owner=rev,now=clock(),inputAt=options.inputAt??now
    if(owner!==rev)return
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
      const id=rev,first=Array.isArray(source)?source[0]:source
      const last=timeline.sample(elapsed(now))
      if(id!==rev)return
      settings.offsetMs=last.phase*first.count*1000/first.fps
      next=createTimeline(source,settings)
    }
    if(owner!==rev)return
    const start=options.startMs
    if(start!==undefined&&(options.preserveTime||!Number.isFinite(start)||start<0||start>=next.durationMs))
      throw RangeError('Invalid playback start')
    if(owner!==rev)return
    // A checkpoint starts inside the same timeline, without rebasing the
    // source clips or counting the old session in this run's statistics.
    const previousMs=elapsed(now),at=resume?previousMs:start??0
    pending++
    if(!cancel())return
    // Clearing a host timer can start another async selection without
    // replacing this timeline yet. Retain and rearm the old clock in that
    // case. Only the owner of both the request and the loop can publish.
    if(typeof valid==='function'){
      const id=rev,accepted=valid()
      if(id!==rev)return
      if(!accepted){run(false);return}
    }
    priorMs+=previousMs-at
    timeline=next
    single=next.boundaries.length===1
    previous=base=lastDraw=null
    held=at
    if(resume&&visible&&!paused)base=now-at
    finished=retry=false
    faults.restart()
    // An adapter can publish selection-specific state only once cancellation
    // of the previous handles has completed, and before the first reset/draw.
    if(typeof commit==='function'){
      const id=rev
      commit()
      if(id!==rev)return
    }
    if(!reset())return
    const id=rev
    try{metrics?.input(inputAt)}catch(e){report(e,'metrics.input',null,id)}
    if(id===rev)run(true)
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
    const id=rev
    let now
    try{now=clock()}catch(e){
      now=clock.last()
      report(e,'clock',null,id)
    }
    if(id!==rev)return false
    held=elapsed(now)
    base=null
    return cancel()&&reset()
  }
  function restart(resuming=true,restore=false){
    // Sample before consuming the reset. A time origin may have changed
    // while hidden, or since the last tick before an invalidation.
    const id=rev
    let now
    try{now=clock()}catch(e){report(e,'clock',null,id,false,true);return}
    if(id!==rev||!cancel()||!reset())return
    if(resuming&&!paused&&lastDraw&&!finished&&!faults.stoppedByError)base=now-held
    run(true,undefined,false,restore)
  }
  function stats(){
    const elapsedMs=base==null?held:elapsed(clock())
    const state=dead?'disposed':faults.stoppedByError?'error':!visible?'hidden':paused?'paused':
      finished?'ended':!timeline||idle?'idle':'running'
    const runtime=priorMs+elapsedMs
    const {errors,lastError,lastErrorPhase,stoppedByError,failures}=faults
    const snapshot={state,visible,paused,idle:state==='idle',hz:rate,profile:settings,lowPower,
      ...(load&&{load:load.stats()}),
      ...(duty&&{duty:duty.stats()}),...(turnHz&&{turn:{hz:turnHz,frames:turnFrames}}),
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
    now:()=>dead?clock.last():clock(),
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
    // Draw the next sample even if it repeats, one step after the last start
    // at most (caps kept). Inside a callback there is no queued timeout
    // yet. The running tick will schedule the request itself.
    refresh(changed=true){
      if(!timeline||!visible||idle||faults.stoppedByError||(paused||finished)&&sending!==rev)return false
      if(!changed&&sending===rev)return true
      redraw=true
      const due=jobs.due
      if(due==null)return true
      const id=rev,now=clock()
      if(id!==rev)return true
      const at=repaintAt(now)
      if(due>at&&cancel())schedule(at)
      return true
    },
    dispose(){
      if(dead)return
      dead=true
      visible=false
      pending++
      cancel()
      try{held=elapsed(clock())}catch{held=elapsed(clock.last())}
      base=timeline=previous=lastDraw=returns=null
      if(!resetting)try{onReset?.()}catch{}
      trace?.dispose()
      faults.dispose()
      draw=metrics=onSubmit=onEnd=onHold=warm=onReset=onError=continuous=null
    }
  }
}
