import {samePose} from './playback-metrics.js'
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
  const ends=[]
  let durationMs=0
  nonnegative(offsetMs)
  nonnegative(blendMs)
  for(const clip of clips){
    if(!clip||!Number.isSafeInteger(clip.count)||clip.count<1||
       !Number.isFinite(clip.fps)||clip.fps<=0||clip.fps>1000||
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

// One deadline timer and (when available) a display pulse which can rescue
// a lost timer. Either can advance playback on its own. Neither owns time.
export function createPlayback({host=playbackHost(),adaptive=false,hz=adaptive?40:44,draw,metrics,onSubmit,onEnd,
                                continuous=false,phaseMs=adaptive?7:0,
                                warm,warmMs=4,onReset}={}){
  if(!Number.isFinite(hz)||hz<1||hz>240||typeof draw!=='function'||
     (adaptive&&hz!==40&&hz!==30)||!Number.isFinite(phaseMs)||phaseMs<0||phaseMs>=12.5||
     !Number.isFinite(warmMs)||warmMs<0||(warm!=null&&typeof warm!=='function')||
     !['now','setTimeout','clearTimeout'].every(k=>typeof host[k]==='function'))
    throw RangeError('Invalid playback host, draw or rate')
  const pacer=adaptive?new FramePacer({rates:hz===40?[40,30,15]:[30,15,10],recoveryMs:1800}):null
  const watch=host.requestAnimationFrame&&host.cancelAnimationFrame
  let rate=hz,period=1000/hz,warmBlocked=false,previousTime=null,missMs=0
  let lastClock=null,correction=0
  let timeline=null,visible=true,paused=false,dead=false,finished=false,retry=false
  let pending=0,epoch=0,timer=null,raf=null,base=null,held=0,previous=null,lastDraw=null

  function clock(){
    const raw=host.now()
    if(!Number.isFinite(raw))throw RangeError('Invalid playback clock')
    if(lastClock!=null&&raw<lastClock){
      // A restarted host clock must not leave a timer waiting for the old
      // epoch, or let a cached pose skip the first repaint after recovery.
      correction+=lastClock-raw
      retry=true
      reset()
    }
    lastClock=raw
    return raw+correction
  }
  function elapsed(now){
    return base==null?held:Math.max(0,now-base)
  }
  function cancel(){
    epoch++
    if(timer)host.clearTimeout(timer.id)
    if(raf)host.cancelAnimationFrame(raf.id)
    timer=raf=null
  }
  function reset(){
    pacer?.reset()
    rate=hz
    period=1000/hz
    warmBlocked=false
    missMs=0
    previousTime=null
    onReset?.()
  }
  function pulse(){
    if(!timer||clock()<timer.at)return false
    const at=timer.at
    host.clearTimeout(timer.id)
    timer=null
    run(false,at,true)
    return true
  }
  function observe(){
    if(!watch||!timer)return
    if(raf){
      if(clock()-raf.since<Math.max(100,period*2))return
      host.cancelAnimationFrame(raf.id)
    }
    const job=raf={since:clock()}
    job.id=host.requestAnimationFrame(()=>{
      if(raf!==job)return
      raf=null
      pulse()
      observe()
    })
  }
  function schedule(at){
    const job=timer={at}
    job.id=host.setTimeout(()=>{
      if(timer!==job)return
      timer=null
      // Some hosts truncate fractional delays.
      if(clock()<at){schedule(at);return}
      run(false,at)
    },Math.max(1,Math.ceil(at-clock())))
    observe()
  }
  function run(force,due,rescued=false){
    if(!timeline||dead||!visible)return
    const token=epoch,now=clock()
    if(previousTime!=null&&now-previousTime>=600){
      // Never carry a speculative result over a suspended host clock.
      onReset?.()
      force=true
    }
    previousTime=now
    const frame=timeline.sample(elapsed(now))
    frame.hz=rate
    const moving=typeof continuous==='function'?continuous(frame):continuous
    // A cut can change the camera or the surface while keeping the same
    // source pose. Repaint that cut, but leave pose counting to the key.
    const repeat=!retry&&!frame.from&&!moving&&lastDraw?.segment===frame.segment&&
      samePose(previous,frame.poseKey)
    let end=now,origin=due??now,result
    if(force||!repeat){
      // Synchronous. Returning false means no frame was committed. Keep
      // the first sample pinned until it really lands, then use wall time.
      result=draw(frame)
      if(result?.then)throw TypeError('Prepare asynchronously before draw')
      if(token!==epoch)return
      end=clock()
      if(result?.hit===false)missMs=end-now
      retry=result===false
      if(!retry){
        if(base==null&&!paused&&!finished){base=end-held;origin=end}
        previous=result?.poseKey??(frame.from?null:frame.poseKey)
        lastDraw=frame
        metrics?.submit(end,previous,{hit:result?.hit,costMs:end-now})
        onSubmit?.(frame,{at:end,hit:result?.hit,distance:result?.distance,poseKey:previous,costMs:end-now})
        if(token!==epoch)return
      }
    }
    if(paused||finished)return
    if(frame.ended&&!retry){
      finished=true
      held=timeline.durationMs
      base=null
      cancel()
      onEnd?.(frame)
      return
    }
    // Keep small jitter on the old grid. Rebase after a missed tick,
    // never schedule one catch-up callback per skipped row.
    // A display-only host can wake up to one refresh late. Clamping each
    // such pulse to a fraction of a tick repeatedly loses the original phase
    // (e.g. 44 Hz on a 60 Hz display degrades towards every second pulse).
    function deadline(){
      let next=rescued&&now-origin<period*3?origin+period:Math.max(now-period*.45,origin)+period
      if(base!=null&&!retry){
        const start=base+frame.elapsedMs
        const wait=sourceDeadline(frame,rate,phaseMs,moving,repeat,!!pacer)
        if(wait!=null)next=start+wait
        next=Math.min(next,start+frame.nextSegmentMs)
      }
      return next
    }
    let next=deadline()
    if(!force&&warm&&warmMs&&missMs<=warmMs&&!warmBlocked&&!moving&&!frame.from&&rate>=30&&
       result?.hit&&!result.distance&&!result.warmed&&end-now<10){
      const begin=clock()
      if(begin+warmMs+6<=next){
        const candidate=timeline.sample(next-base)
        if(!candidate.from&&!candidate.ended){
          const stop=begin+warmMs
          const job=warm(candidate,stop)
          if(token!==epoch)return
          end=clock()
          if(job?.then)throw TypeError('Warm must be synchronous')
          if(end>stop)warmBlocked=true
        }
      }
    }
    if(pacer&&!retry&&(!force||pacer.last==null)){
      const {clip,row}=frame
      const still=frame.from||clip.count===1||(clip.loop===false&&row===clip.count-1)
      const position=still?undefined:frame.serial+'/'+row
      const target=pacer.sample(now,clock()-now,position,clip.fps)
      if(target!==rate){
        rate=target
        period=1000/rate
        origin=now
        next=deadline()
      }
    }
    schedule(Math.max(end+1,next))
  }
  function play(source,options={}){
    if(dead)return
    const now=clock(),inputAt=options.inputAt??now
    if(!Number.isFinite(inputAt)||inputAt>now)throw RangeError('Invalid input time')
    const last=options.matchPhase&&timeline?.sample(elapsed(now))
    const first=Array.isArray(source)?source[0]:source
    const offsetMs=options.matchPhase&&last&&first?last.phase*first.count*1000/first.fps:options.offsetMs
    // A manual cut starts from the actual last submission, including a
    // partially mixed pose. Don't keep a linked history of old timelines.
    const from=lastDraw&&{clip:lastDraw.clip,row:lastDraw.row,timeMs:lastDraw.timeMs,
      phase:lastDraw.phase,poseKey:previous,mixed:!!lastDraw.from}
    const resume=options.preserveTime&&timeline
    const next=createTimeline(source,{...options,repeat:options.repeat??resume?.repeat,offsetMs,from})
    if(resume&&(resume.repeat!==next.repeat||resume.boundaries.length!==next.boundaries.length||
       resume.boundaries.some((end,i)=>end!==next.boundaries[i])))throw RangeError('Timeline boundaries changed')
    const at=resume?elapsed(now):0
    pending++
    cancel()
    if(resume)onReset?.()
    else reset()
    timeline=next
    previous=base=lastDraw=null
    held=at
    if(resume&&!paused)base=now-at
    finished=retry=false
    metrics?.input(inputAt)
    run(true)
  }
  async function prepare(load,options={}){
    if(dead||!visible)return false
    const start=clock(),timeout=options.timeoutMs??Infinity
    if(timeout!==Infinity)nonnegative(timeout)
    const ticket=++pending,inputAt=options.inputAt??start
    const stale=()=>ticket!==pending||options.signal?.aborted||clock()-start>=timeout||
      !!(options.preserveTime&&(finished||paused))
    if(stale())return false
    let clip
    try{clip=await load(stale)}catch(e){if(stale())return false;throw e}
    if(stale())return false
    play(clip,{...options,inputAt})
    return true
  }
  function freeze(){
    held=elapsed(clock())
    base=null
    cancel()
    reset()
  }
  function restart(){
    cancel()
    reset()
    if(!paused&&lastDraw&&!finished)base=clock()-held
    run(true)
  }
  return {
    play,prepare,pulse,
    get hz(){return rate},
    get elapsedMs(){return elapsed(clock())},
    setPaused(value){
      if(dead||paused===!!value)return
      paused=!!value
      if(paused){
        // The hold time can cross a source row before the next callback.
        // Present it now so a later camera cut cannot advance a paused pose.
        freeze()
        if(visible&&lastDraw&&!finished)run(true)
      }else if(visible)restart()
    },
    hide(){if(visible&&!dead){pending++;visible=false;freeze()}},
    show(){if(!visible&&!dead){visible=true;restart()}},
    invalidate(){if(visible&&!dead){cancel();reset();run(true)}},
    dispose(){
      if(dead)return
      freeze()
      pending++
      dead=true
      timeline=previous=draw=metrics=onSubmit=onEnd=lastDraw=warm=onReset=null
    }
  }
}
