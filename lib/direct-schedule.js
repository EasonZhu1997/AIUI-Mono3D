import {createTimeline} from './playback.js'
import {createDirectShowcase} from './rg-direct.js'
import {probeTiming} from './host-capabilities.js'

// Measurement only (tools/ink-scenes, shell switch `direct`). The subset of
// createPlayback that createEyePlayback uses, driven by the direct RAF loop
// instead of timer deadlines. Same timeline, same draw, same submit, so the
// only variable is when frames start. No release page bundles this module.
export function createDirectSchedule({host,draw,onSubmit,onReset,onError,continuous,hz=48,trace,dutyLimit,turnHz}){
  let timeline=null,origin=0,start=0,frame=null,result=null,began=0,draws=0,submissions=0,errors=0
  let paused=false,shown=false,visible=true,dead=false
  const now=probeTiming(host??globalThis,false).now
  const loop=createDirectShowcase({},paint,{host,trace,dutyLimit,turnHz,
    turning:turnHz?()=>!!frame&&!!(typeof continuous==='function'?continuous(frame):continuous):undefined,
    onError(error,info){errors++;onError?.(error,info)},
    onSubmit(end){
      submissions++
      const f=frame,r=result
      /*M3D submit*/
      onSubmit?.(f,{at:end,hit:r?.hit,poseKey:r?.poseKey??f.poseKey,costMs:end-began})
    }})
  const clock=()=>(loop.stats().elapsed*1000)
  function elapsedMs(){return timeline?Math.max(0,clock()-origin+start):0}
  function paint(){
    if(!timeline||dead)return {discarded:true}
    began=now()
    /*M3D due*/
    const next=timeline.sample(elapsedMs())
    next.hz=hz
    draws++
    const r=draw(next)
    if(r===false)return {discarded:true}
    frame=next;result=r
    return {poseKey:r?.poseKey??next.poseKey,hit:r?.hit}
  }
  return {
    play(source,settings={},commit){
      if(dead)return
      const resume=settings.preserveTime&&timeline
      const at=resume?elapsedMs():settings.startMs??0
      timeline=createTimeline(source,{repeat:settings.repeat,offsetMs:settings.offsetMs,blendMs:settings.blendMs})
      origin=clock();start=at;frame=result=null
      commit?.()
      onReset?.()
      if(!shown&&visible){shown=true;loop.show()}
      else loop.invalidate()
    },
    show(){if(!dead&&!visible){visible=true;if(timeline){shown=true;loop.show()}}},
    hide(){if(!dead&&visible){visible=false;shown=false;loop.hide()}},
    invalidate(){if(!dead)loop.invalidate()},
    setPaused(value){if(!dead){paused=!!value;loop.setPaused(paused)}},
    setLowPower(){},
    pulse:()=>false,
    now,
    get elapsedMs(){return elapsedMs()},
    get hz(){return hz},
    get repeat(){return timeline?.repeat},
    get canWarm(){return false},
    stats(){
      const s=loop.stats()
      const state=dead?'disposed':s.stoppedByError?'error':!visible?'hidden':paused?'paused':timeline?'running':'idle'
      return {...s,state,visible,paused,hz,profile:{hz,scheduler:'direct'},draws,submissions,errors,
        elapsedMs:elapsedMs(),runtimeMs:elapsedMs()}
    },
    dispose(){if(!dead){dead=true;loop.dispose();timeline=frame=result=null}}
  }
}
