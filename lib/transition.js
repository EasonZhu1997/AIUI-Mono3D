// Opt-in pacing for cyclic motions. No device API, timers or asset dependencies.
// Pass display opportunities (not a timer fixed at the requested rate). The
// caller always derives the pose from elapsed time, independently of this gate.
export class MotionTransition {
  constructor({rates=[40,45,50,55,60],stepMs=100,quietWaitMs=360,reserveMs=5}={}){
    if(!Array.isArray(rates)||rates.length<2||rates.some((r,i)=>!Number.isFinite(r)||r<1||r>240||(i&&rates[i-1]>=r))||
       ![stepMs,quietWaitMs,reserveMs].every(Number.isFinite)||stepMs<=0||quietWaitMs<0||reserveMs<0)
      throw new RangeError('invalid transition timing')
    this.rates=rates.slice();this.step=stepMs;this.wait=quietWaitMs;this.reserve=reserveMs
    this.period=1000/rates[rates.length-1]
    this.reset()
  }
  reset(){
    this.level=0;this.at=null;this.due=null;this.cost=0;this.bad=0
    this.since=null;this.smooth=false;this.lastBusy=-Infinity;this.stable=0
  }
  get hz(){return this.rates[this.level]}
  // A gated 60 Hz tick may correct one sample of jitter. An ungated
  // display can offer several callbacks per sample, so use elapsed time
  // directly there (allow for roundoff from summing fractional ticks).
  frameAt(elapsedMs,fps,previous,gated=true){
    const position=elapsedMs*fps/1000
    if(!gated)return Math.floor(position+1e-9)
    const at=Math.floor(position)
    return this.hz===60&&fps===60&&previous>=0&&Math.abs(at-previous-1)<2?previous+1:at
  }
  // Keep the existing cadence across a prepared handoff, never force a
  // down/up cycle. Rebase the deadlines on pause, resume or a new scene.
  begin(now,prepared=false){
    if(!Number.isFinite(now))throw new RangeError('invalid time')
    const keep=prepared&&!this.bad&&now>=this.lastBusy+this.step?this.level:0
    this.reset();this.level=keep;this.since=now;this.due=now
  }
  ready(now,quiet=true,complete=true){
    if(!Number.isFinite(now))throw new RangeError('invalid time')
    if(this.due==null||(this.at!=null&&(now<this.at||now-this.at>250)))this.begin(now)
    const long=this.at!=null&&now-this.at>this.period*1.8
    this.at=now
    if(long)this.lastBusy=now
    const fast=this.cost+this.reserve<this.period&&now-this.lastBusy>=this.step
    if(this.level+1<this.rates.length&&complete&&fast&&this.stable>=3&&now-this.since>=this.step){
      if(this.smooth||quiet||now-this.since>=this.step+this.wait){
        this.smooth=true;this.level++;this.since=now
      }
    }
    if(now<this.due-this.period*.46)return false
    this.due=Math.max(this.due,now-this.period*.5)+1000/this.hz
    return true
  }
  // Include any warm-up work that ran on this tick. Brief delays stop
  // speculation. Only sustained overload lowers the rate.
  submitted(cost){
    if(!Number.isFinite(cost)||cost<0||this.at==null)throw new RangeError('invalid work sample')
    this.cost=this.stable?this.cost*.8+.2*cost:cost
    if(cost+this.reserve>=this.period){
      this.bad++;this.lastBusy=this.at;this.stable=0
      if(this.bad>=3){
        this.level=Math.max(0,this.level-1);this.since=this.at
        this.bad=0;this.smooth=false
      }
    }else{this.bad=0;this.stable++}
  }
  budget(now){
    if(!Number.isFinite(now)||this.at==null||now<this.at||this.stable<3||now-this.lastBusy<this.step)return 0
    return Math.max(0,this.period-this.reserve-(now-this.at))
  }
}

// Round-robin, bounded warm-up for independently addressable frame data.
// Prepare one frame at a time. The caller controls the display surface.
// A stale load may finish, but never publishes or paints into another scene.
export class MotionWarmup {
  constructor({maxBytes=4*1024*1024,frames=12,estimateMs=4}={}){
    if(!Number.isSafeInteger(maxBytes)||maxBytes<0||!Number.isSafeInteger(frames)||frames<1||
       !Number.isFinite(estimateMs)||estimateMs<=0)throw new RangeError('invalid warm-up limit')
    this.cap=maxBytes;this.frames=frames;this.estimate=estimateMs
    this.reset()
  }
  reset(){
    // Outstanding loads hold the old queue as their cancellation token.
    // Release its completed neighbours even if one load never resolves.
    if(this.queue)this.queue.length=0
    this.queue=[];this.bytes=0;this.cursor=0
  }
  plan(sources){
    this.reset()
    for(const src of sources){
      if(!Number.isSafeInteger(src.bytes)||src.bytes<1||!Number.isSafeInteger(src.count)||src.count<1||
         typeof src.load!=='function'||typeof src.paint!=='function')throw new RangeError('invalid warm-up source')
      if(this.queue.some(t=>t.src.id===src.id))continue
      this.queue.push({src,state:0,images:[],data:null,slices:0})
    }
  }
  take(id){
    const task=this.queue.find(t=>t.src.id===id)
    this.reset()
    if(!task||task.data==null)return null
    return {data:task.data,images:task.images}
  }
  idle(ms){
    if(!Number.isFinite(ms)||ms<this.estimate)return false
    const queue=this.queue
    for(let n=0;n<queue.length;n++){
      const task=queue[this.cursor++%queue.length],src=task.src
      if(task.state===1||task.state===3||task.images.length>=Math.min(src.count,this.frames)||
          this.bytes+src.bytes>this.cap)continue
      if(task.state===0){
        task.state=1
        Promise.resolve().then(()=>queue===this.queue?src.load(()=>queue!==this.queue):null).then(data=>{
          if(queue!==this.queue)return
          task.data=data;task.state=data!=null?2:3
        },()=>{task.state=3})
      }else{
        try{
          const image=src.paint(task.data,task.images.length)
          if(queue!==this.queue)return false
          // Multi-tick renderers can share scratch space. Finish this pose
          // before rotating. Never let a stuck producer hold the queue.
          if(image===undefined&&++task.slices<16){this.cursor--;return true}
          if(image===null||image===undefined)throw Error('unavailable warm-up frame')
          task.slices=0
          task.images.push(image);this.bytes+=src.bytes
        }catch(e){task.state=3}
      }
      return true
    }
    return false
  }
}
