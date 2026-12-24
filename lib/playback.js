import {samePose} from './playback-metrics.js'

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
  return {durationMs,sample}
}

function playbackHost(){
  return {now:()=>performance.now(),
    setTimeout:(fn,ms)=>setTimeout(fn,ms),clearTimeout:id=>clearTimeout(id),
    requestAnimationFrame:typeof requestAnimationFrame==='function'?fn=>requestAnimationFrame(fn):null,
    cancelAnimationFrame:typeof cancelAnimationFrame==='function'?id=>cancelAnimationFrame(id):null}
}

// One deadline timer and (when available) a display pulse which can rescue
// a lost timer. Either can advance playback on its own. Neither owns time.
export function createPlayback({host=playbackHost(),hz=44,draw,metrics,onSubmit,onEnd,
                                continuous=false}={}){
  if(!Number.isFinite(hz)||hz<1||hz>240||typeof draw!=='function'||
     !['now','setTimeout','clearTimeout'].every(k=>typeof host[k]==='function'))
    throw RangeError('Invalid playback host, draw or rate')
  const period=1000/hz,watch=host.requestAnimationFrame&&host.cancelAnimationFrame
  let timeline=null,visible=true,paused=false,dead=false,finished=false,retry=false
  let pending=0,epoch=0,timer=null,raf=null,base=null,held=0,previous=null,lastDraw=null

  function elapsed(now){
    return base==null?held:Math.max(0,now-base)
  }
  function cancel(){
    epoch++
    if(timer)host.clearTimeout(timer.id)
    if(raf)host.cancelAnimationFrame(raf.id)
    timer=raf=null
  }
  function pulse(){
    if(!timer||host.now()<timer.at)return false
    const at=timer.at
    host.clearTimeout(timer.id)
    timer=null
    run(false,at,true)
    return true
  }
  function observe(){
    if(!watch||!timer)return
    if(raf){
      if(host.now()-raf.since<Math.max(100,period*2))return
      host.cancelAnimationFrame(raf.id)
    }
    const job=raf={since:host.now()}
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
      if(host.now()<at){schedule(at);return}
      run(false,at)
    },Math.max(1,Math.ceil(at-host.now())))
    observe()
  }
  function run(force,due,rescued=false){
    if(!timeline||dead||!visible)return
    const token=epoch,now=host.now()
    const frame=timeline.sample(elapsed(now))
    const moving=typeof continuous==='function'?continuous(frame):continuous
    // A cut can change the camera or the surface while keeping the same
    // source pose. Repaint that cut, but leave pose counting to the key.
    const repeat=!retry&&!frame.from&&!moving&&lastDraw?.segment===frame.segment&&
      samePose(previous,frame.poseKey)
    let end=now,origin=due??now
    if(force||!repeat){
      // Synchronous. Returning false means no frame was committed. Keep
      // the first sample pinned until it really lands, then use wall time.
      const result=draw(frame)
      if(result?.then)throw TypeError('Prepare asynchronously before draw')
      if(token!==epoch)return
      end=host.now()
      retry=result===false
      if(!retry){
        if(base==null&&!paused&&!finished){base=end-held;origin=end}
        previous=result?.poseKey??(frame.from?null:frame.poseKey)
        lastDraw=frame
        metrics?.submit(end,previous,{hit:result?.hit,costMs:end-now})
        onSubmit?.(frame,{at:end,hit:result?.hit,poseKey:previous,costMs:end-now})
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
    let next=rescued&&now-origin<period*3?origin+period:Math.max(now-period*.45,origin)+period
    if(base!=null&&!retry){
      if(!moving&&!frame.from&&(frame.clip.fps<=hz||repeat))
        next=base+frame.elapsedMs+frame.nextRowMs
      next=Math.min(next,base+frame.elapsedMs+frame.nextSegmentMs)
    }
    schedule(Math.max(end+1,next))
  }
  function play(source,options={}){
    if(dead)return
    const now=host.now(),inputAt=options.inputAt??now
    if(!Number.isFinite(inputAt)||inputAt>now)throw RangeError('Invalid input time')
    const last=options.matchPhase&&timeline?.sample(elapsed(now))
    const first=Array.isArray(source)?source[0]:source
    const offsetMs=options.matchPhase&&last&&first?last.phase*first.count*1000/first.fps:options.offsetMs
    // A manual cut starts from the actual last submission, including a
    // partially mixed pose. Don't keep a linked history of old timelines.
    const from=lastDraw&&{clip:lastDraw.clip,row:lastDraw.row,timeMs:lastDraw.timeMs,
      phase:lastDraw.phase,poseKey:previous,mixed:!!lastDraw.from}
    const next=createTimeline(source,{...options,offsetMs,from})
    pending++
    cancel()
    timeline=next
    previous=base=lastDraw=null
    held=0
    finished=retry=false
    metrics?.input(inputAt)
    run(true)
  }
  async function prepare(load,options={}){
    if(dead||!visible)return false
    const ticket=++pending,inputAt=options.inputAt??host.now()
    const stale=()=>ticket!==pending
    let clip
    try{clip=await load(stale)}catch(e){if(stale())return false;throw e}
    if(stale())return false
    play(clip,{...options,inputAt})
    return true
  }
  function freeze(){
    held=elapsed(host.now())
    base=null
    cancel()
  }
  function restart(){
    cancel()
    if(!paused&&lastDraw&&!finished)base=host.now()-held
    run(true)
  }
  return {
    play,prepare,pulse,
    get elapsedMs(){return elapsed(host.now())},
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
    invalidate(){if(visible&&!dead){cancel();run(true)}},
    dispose(){
      if(dead)return
      freeze()
      pending++
      dead=true
      timeline=previous=draw=metrics=onSubmit=onEnd=lastDraw=null
    }
  }
}
