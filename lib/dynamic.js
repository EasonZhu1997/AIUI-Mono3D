import { PoseCache } from './pose-cache.js'
import { MotionTransition } from './transition.js'

// Fixed reference poses. A renderer owns its scratch space and may reuse it on
// the next render. present() only borrows the view and must not mutate it.
export function createDynamicPlayer({
  clips, open, first=0, update=()=>{}, clock=()=>Date.now(), request, cancel,
  limit, allocate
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
  const canSync=typeof request==='function'&&typeof cancel==='function'
  let current=first,scene=null,quiet=null,motion=0
  let last,elapsed=0,slot=-1,shown=-1,handle=null,raf=false,coldSlot=-1
  let tick=null
  let hot=false,hidden=true,paused=false,dead=false,draws=0,hits=0,renders=0
  const label=()=>update({action:current,paused})
  function stop(){
    tick=null
    if(handle!=null){if(raf)cancel(handle);else clearTimeout(handle)}
    handle=null
  }
  function clear(){
    stop()
    cache.reset();pace.reset();hot=false;slot=shown=coldSlot=-1
    quiet=null;motion=draws=hits=renders=0
    const prior=scene
    scene=null
    if(prior&&prior.close)prior.close()
  }
  function start(){
    try{
      clear()
      const clip=clips[current]
      scene=open(clip,current)
      if(cache.blocked)scene.pressure?.()
      else if(cache.start(clip.count,clip.maxBytes)&&scene.change){
        try{quiet=new Float64Array(clip.count)}catch(e){pressure()}
      }
      label()
    }catch(error){
      hidden=true;clear();throw error
    }
    if(!hidden&&!dead)resume()
  }
  function pressure(){
    if(dead)return
    cache.pressure();quiet=null;hot=false;coldSlot=-1;pace.reset()
    if(scene&&scene.pressure)scene.pressure()
  }
  function render(i){
    const frame=scene.render(i)
    renders++
    if(cache.active){
      if(cache.put(i,frame)&&quiet){
        const score=scene.change(i,(i||clips[current].count)-1)
        quiet[i]=score;motion+=score
      }else if(cache.blocked)pressure()
    }
    return frame
  }
  function resume(){
    // One callback per run. Cancellation may race a callback already handed
    // to the display queue, even after a new scene has become visible.
    function run(){
      if(tick!==run||hidden||dead)return
      handle=null
      try{draw(run)}catch(e){
        if(tick===run){hidden=true;clear()}
        throw e
      }
    }
    last=clock()
    tick=run
    run()
  }
  function draw(run){
    const now=clock()
    if(!paused)elapsed+=Math.max(0,now-last)
    last=now
    // Optional two-stage scene: present uploads a new local pose, compose
    // projects the last upload with the latest view on every display tick.
    const spatial=typeof scene.compose==='function'
    const clip=clips[current],n=clip.count,fps=clip.fps??60
    if(!hot&&!paused&&cache.ready){pace.begin(now);hot=true}
    const sync=hot&&pace.hz===60&&fps===60
    const target=pace.frameAt(elapsed,fps,slot)
    const wanted=target%n
    const cold=Math.floor(elapsed/25)
    const due=hot
      ? !paused&&pace.ready(now,!quiet||quiet[wanted]*n<=motion*.90)
      : !spatial||cold!==coldSlot
    // Subscribe before upload / rendering. Otherwise an expensive cold
    // frame can miss a vsync simply because the callback was queued late.
    if(spatial&&canSync){raf=true;handle=request(tick)}
    // Start the deadline before doing live work. A busy renderer can then
    // run the next sample without adding a timer tick to every pose.
    if(!spatial&&!hot&&!paused){
      raf=false
      handle=setTimeout(tick,Math.max(1,Math.ceil(25-elapsed%25)))
    }
    let prepare=-1
    if(paused?shown<0:due){
      coldSlot=cold
      const hit=cache.get(wanted)
      // A short clip and a fixed timer can keep landing on the same pose.
      // Warm one missing sample on a hit without presenting duplicates.
      if(hit&&!hot&&!paused){
        const next=cache.next()
        if(next>=0)render(next)
      }
      if(shown!==wanted){
        if(hit)hits++
        scene.present(hit||render(wanted),wanted,shown<0)
        if(tick!==run)return
        if(spatial&&scene.prepare&&sync&&!paused&&n>1)prepare=(wanted+1)%n
        draws++;slot=target;shown=wanted
      }
    }
    if(spatial)scene.compose()
    else if(paused||!hot)return
    if(tick!==run)return
    // Only queue a local pose, never a view. A skipped display can invalidate
    // this guess, so present must verify the pose index before using it.
    if(prepare>=0&&cache.ready)scene.prepare(cache.get(prepare),prepare)
    const cost=Math.max(0,clock()-now)
    if(hot&&!paused)pace.submitted(cost)
    if(spatial&&canSync)return
    raf=canSync
    handle=raf?request(tick):setTimeout(tick,Math.max(1,1000/60-cost))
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
      hidden=dead=true;clear()
      open=update=clock=request=cancel=cache.allocate=null
    },
    toggle(){
      if(dead||hidden)return
      paused=!paused;stop();label()
      if(!paused||scene.compose)resume()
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
    stats(){
      return {current,elapsed,paused,hot,draws,hits,renders,filled:cache.filled,
        count:clips[current].count,bytes:cache.bytes,blocked:cache.blocked,
        active:cache.active,hz:hot?pace.hz:40}
    }
  }
}
