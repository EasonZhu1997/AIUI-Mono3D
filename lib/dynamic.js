import {createLoopJobs,createLoopClock,createLoopFaults} from './playback-jobs.js'
import { PoseCache } from './pose-cache.js'
import { MotionTransition } from './transition.js'

// Fixed reference poses. A renderer owns its scratch space and may reuse it on
// the next render. present() only borrows the view and must not mutate it.
export function createDynamicPlayer({
  clips, open, first=0, update=()=>{}, clock=()=>Date.now(), request, cancel,
  limit, allocate, onError, canRender
}){
  if(!Array.isArray(clips)||!clips.length||typeof open!=='function'||
     !Number.isInteger(first)||first<0||first>=clips.length)throw RangeError('dynamic player')
  for(const c of clips){
    if(!c||!Number.isSafeInteger(c.count)||c.count<1||
       !Number.isSafeInteger(c.maxBytes)||c.maxBytes<1||
       !Number.isFinite(c.fps??60)||(c.fps??60)<=0||(c.fps??60)>240)
      throw RangeError('clip count, maxBytes or fps')
  }
  const cache=new PoseCache({limit,allocate})
  const pace=new MotionTransition({stepMs:85,quietWaitMs:240})
  let canSync=typeof request==='function'&&typeof cancel==='function'
  let current=first,scene=null,quiet=null,motion=0
  let last,elapsed=0,slot=-1,shown=-1,coldSlot=-1
  let tick=null
  let hot=false,hidden=true,paused=false,dead=false,draws=0,hits=0,renders=0
  let generation=0,phase='open',row=-1,warmBlocked=false
  const owner=()=>generation
  const nowMs=createLoopClock({now:()=>clock()},owner)
  const jobs=createLoopJobs({requestAnimationFrame:request,cancelAnimationFrame:cancel,
    setTimeout:(fn,ms)=>setTimeout(fn,ms),clearTimeout:id=>clearTimeout(id)},owner)
  const faults=createLoopFaults(onError,()=>{
    hidden=true
    clear()
  })
  const label=()=>update({action:current,paused})
  function report(error,at){
    if(!dead)faults.report(error,at,row)
  }
  function stop(){
    const token=++generation
    tick=null
    jobs.cancel(token)
    return token
  }
  function clear(){
    const token=stop()
    if(token!==generation)return token
    cache.reset();pace.reset();hot=false;slot=shown=coldSlot=-1
    quiet=null;motion=draws=hits=renders=0
    const prior=scene
    scene=null
    try{prior?.close?.()}catch(e){if(token===generation)report(e,'close')}
    return token
  }
  function fatal(error,at){
    faults.report(error,at,row,false,true)
  }
  function start(){
    const token=clear()
    if(token!==generation||hidden||dead)return
    faults.restart()
    warmBlocked=false
    row=-1
    try{
      phase='open'
      const clip=clips[current],opened=open(clip,current)
      if(token!==generation){
        if(opened!==scene)opened?.close?.()
        return
      }
      scene=opened
      if(cache.blocked)scene.pressure?.()
      else if(cache.start(clip.count,clip.maxBytes)&&scene.change){
        try{quiet=new Float64Array(clip.count)}catch(e){pressure()}
      }
      if(token!==generation)return
      phase='update'
      label()
    }catch(error){
      if(token!==generation)return
      fatal(error,phase)
      // Synchronous setup failures are part of the original show contract.
      throw error
    }
    if(token===generation)resume()
  }
  function pressure(){
    if(dead)return
    cache.pressure();quiet=null;hot=false;coldSlot=-1;pace.reset()
    const token=generation
    try{scene?.pressure?.()}catch(e){if(token===generation)report(e,'pressure')}
  }
  function render(i,run){
    phase='render'
    const frame=scene.render(i)
    if(tick!==run)return
    renders++
    if(cache.active){
      const saved=cache.put(i,frame)
      if(tick!==run)return
      if(saved&&quiet){
        phase='change'
        const score=scene.change(i,(i||clips[current].count)-1)
        if(tick!==run||!quiet)return frame
        quiet[i]=score;motion+=score
      }else if(cache.blocked)pressure()
    }
    return frame
  }
  function warm(i,run,prepare){
    if(warmBlocked)return
    try{
      if(prepare)scene.prepare(cache.get(i),i)
      else render(i,run)
    }catch(e){
      if(tick!==run)return
      warmBlocked=true
      report(e,'warm')
    }
  }
  function queue(run,sync,ms){
    if(run!==tick||jobs.timer.job||jobs.raf.job)return
    const raf=sync&&canSync
    try{
      if(raf)jobs.raf.queue(run)
      else jobs.timer.queue(run,ms)
    }catch(e){
      if(run!==tick)return
      if(!raf){fatal(e,'setTimeout');return}
      canSync=false
      report(e,'requestAnimationFrame')
      queue(run,false,ms)
    }
  }
  function resume(){
    // A late display callback from an earlier scene cannot take ownership.
    function run(){
      // Both the display and timer paths can reach a synchronous draw.
      if(tick!==run||hidden||dead||canRender?.()===false)return
      try{
        draw(run)
        if(tick===run)faults.failures=0
      }catch(e){
        if(tick!==run)return
        coldSlot=-1
        faults.report(e,phase,row,true)
        if(!paused)queue(run,true,25)
      }
    }
    const token=generation
    let start
    try{start=nowMs()}catch(e){if(token===generation)fatal(e,'clock');return}
    if(token!==generation)return
    last=start
    tick=run
    run()
  }
  function draw(run){
    phase='clock'
    const now=nowMs()
    if(tick!==run)return
    if(nowMs.rolledBack){
      nowMs.rolledBack=false
      pace.reset()
      coldSlot=-1
    }
    if(!paused)elapsed+=Math.max(0,now-last)
    last=now
    // Optional two-stage scene: present uploads a new local pose, compose
    // projects the last upload with the latest view on every display tick.
    const spatial=typeof scene.compose==='function'
    const clip=clips[current],n=clip.count,fps=clip.fps??60
    if(!hot&&!paused&&cache.ready){pace.begin(now);hot=true}
    const sync=hot&&pace.hz===60&&fps===60
    const target=pace.frameAt(elapsed,fps,slot)
    const wanted=row=target%n
    const cold=Math.floor(elapsed/25)
    const due=hot
      ? !paused&&pace.ready(now,!quiet||quiet[wanted]*n<=motion*.90)
      : !spatial||cold!==coldSlot
    // Subscribe before upload / rendering. Otherwise an expensive cold
    // frame can miss a vsync simply because the callback was queued late.
    if(spatial&&canSync)queue(run,true,16)
    // Start the deadline before doing live work. A busy renderer can then
    // run the next sample without adding a timer tick to every pose.
    if(!spatial&&!hot&&!paused){
      queue(run,false,Math.max(1,Math.ceil(25-elapsed%25)))
    }
    if(tick!==run)return
    let prepare=-1,missing=-1
    if(paused?shown<0:due){
      coldSlot=cold
      const hit=cache.get(wanted)
      // A short clip and a fixed timer can keep landing on the same pose.
      // Warm one missing sample on a hit without presenting duplicates.
      if(hit&&!hot&&!paused)missing=cache.next()
      if(shown!==wanted){
        const bytes=hit||render(wanted,run)
        if(tick!==run)return
        phase='present'
        scene.present(bytes,wanted,shown<0)
        if(tick!==run)return
        if(hit)hits++
        if(spatial&&scene.prepare&&sync&&!paused&&n>1)prepare=(wanted+1)%n
        draws++;slot=target;shown=wanted
      }
    }
    phase='compose'
    if(spatial)scene.compose()
    if(tick!==run)return
    // A speculative miss must never stand between a hit and its upload.
    // Recheck the cache after pressure / callbacks from present or compose.
    if(missing>=0&&cache.active&&!cache.get(missing))warm(missing,run,false)
    if(tick!==run)return
    if(!spatial&&(paused||!hot)){
      // Pressure from inside a hot present can switch off the cache after
      // the early cold-deadline check. queue() preserves an existing job.
      if(!paused)queue(run,false,Math.max(1,Math.ceil(25-elapsed%25)))
      return
    }
    // Only queue a local pose, never a view. A skipped display can invalidate
    // this guess, so present must verify the pose index before using it.
    if(prepare>=0&&cache.ready)warm(prepare,run,true)
    if(tick!==run)return
    phase='clock'
    const cost=Math.max(0,nowMs()-now)
    if(tick!==run)return
    if(hot&&!paused)pace.submitted(cost)
    if(spatial&&canSync)return
    queue(run,true,Math.max(1,1000/60-cost))
  }
  function select(index){
    if(!Number.isInteger(index)||index<0||index>=clips.length)throw RangeError('action')
    if(dead)return
    current=index;elapsed=0
    if(!hidden)start()
  }
  return {
    show(){if(dead||!hidden)return;hidden=false;start()},
    hide(){if(dead)return;hidden=true;clear()},
    dispose(){
      if(dead)return
      hidden=dead=true;clear()
      cache.dispose()
      faults.dispose()
      onError=open=update=clock=request=cancel=canRender=null
    },
    toggle(){
      if(dead||hidden)return
      paused=!paused
      const token=stop()
      if(token!==generation)return
      try{label()}catch(e){
        if(token===generation)report(e,'update')
      }
      if(token===generation&&(!paused||scene?.compose))resume()
    },
    select,
    move(step){
      if(dead||hidden)return
      const n=clips.length
      select(((current+step)%n+n)%n)
    },
    // Drop every old sample after a camera, lighting or geometry change.
    invalidate(){if(!dead&&!hidden)start()},
    pressure,
    resumeCache(){
      if(!cache.resume())return false
      if(!hidden)start()
      return true
    },
    stats(){
      const {lastError,lastErrorPhase,stoppedByError,failures}=faults
      return {current,elapsed,paused,hot,draws,hits,renders,filled:cache.filled,
        visible:!hidden,warmBlocked,lastError,lastErrorPhase,stoppedByError,consecutiveFailures:failures,
        count:clips[current].count,bytes:cache.bytes,blocked:cache.blocked,
        peak:cache.peak,cacheError:cache.lastError,
        active:cache.active,hz:hot?pace.hz:40}
    }
  }
}
