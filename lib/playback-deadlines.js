import {createLoopJobs} from './playback-jobs.js'

// A target inside a source cell tolerates timer jitter around its edge.
// At 40 Hz a 30/32 Hz source needs one additional display opportunity
// every 3/4 cells. A static camera still submits each distinct pose once.
export function sourceDeadline(frame,hz,phaseMs,moving,repeat,clocked){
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

// A timeout owns the deadline. A display pulse may rescue it but must
// relinquish the timeout before drawing. A broken observer is optional.
export function createDeadlineJobs(host,owner,clock,period,run,report,trace){
  const ask='requestAnimationFrame',drop='cancelAnimationFrame'
  // Accessors may be single-use. Keep ordinary methods live independently.
  function endpoint(name){
    let obj=host,desc
    while(obj&&!(desc=Object.getOwnPropertyDescriptor(obj,name)))obj=Object.getPrototypeOf(obj)
    if(desc&&'value' in desc)return ()=>host[name]
    const fn=host[name]
    return ()=>fn
  }
  let start,end,last
  function displayPair(){
    try{
      const request=(start||(start=endpoint(ask)))()
      if(typeof request!=='function')return
      const stop=(end||(end=endpoint(drop)))()
      if(typeof stop!=='function')return
      if(last?.request!==request||last.stop!==stop)last={request,stop}
      return last
    }catch{}
  }
  let watch=!!displayPair()
  const {timer,raf,cancel}=createLoopJobs(host,owner,displayPair)
  function pulse(){
    const job=timer.job,at=timer.at
    if(!job)return false
    const token=owner()
    try{
      if((clock()<at&&!clock.rolledBack)||job!==timer.job)return false
      timer.cancel()
      if(token!==owner())return false
      run(false,at,true)
      return true
    }catch(e){report(e,'pulse',null,token,false,true);return false}
  }
  function display(){
    if(!pulse())observe()
  }
  function timedDisplay(now,token){
    trace.span('displayWait',now)
    if(token===owner())display()
  }
  function observe(){
    if(!watch||!timer.job)return
    const token=owner()
    try{
      const now=clock()
      if(token!==owner()||!timer.job)return
      if(raf.job){
        if(now-raf.at<Math.max(100,period()*2))return
        raf.cancel()
        if(token!==owner()||!timer.job)return
      }
      if(trace)raf.queue(timedDisplay,undefined,now,token)
      else raf.queue(display,undefined,now)
    }catch(e){
      if(token!==owner())return
      watch=false
      report(e,ask,null,token)
    }
  }
  function fire(at,token){
    try{
      // Some hosts truncate fractional delays.
      const now=clock()
      if(token!==owner())return
      if(now<at&&!clock.rolledBack){schedule(at);return}
      run(false,at)
    }catch(e){report(e,'timer',null,token,false,true)}
  }
  function schedule(at){
    const token=owner()
    try{
      const start=clock(),delay=Math.max(1,Math.ceil(at-start))
      if(token!==owner())return
      timer.queue(fire,delay,at,token)
      trace?.span('schedule',start)
    }catch(e){
      report(e,'setTimeout',null,token,false,true)
      return
    }
    if(token===owner())observe()
  }
  return {pulse,schedule,cancel,get due(){return timer.job&&timer.at}}
}
