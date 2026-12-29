import {createPlaybackCheckpoint} from '../../../lib/playback-checkpoint.js'

// Lay out one cycle of each (motion, outfit) in the existing, one-use
// playlist format. The page never writes sensor or camera state.
export function createGymCheckpoint(storage,meta,profile){
  const slots=[]
  let durationMs=0
  for(const [sport,track] of meta.tracks.entries()){
    const span=track.frames*1000/track.fps
    for(const [model,actor] of meta.cast.entries()){
      slots.push({sport,model,layer:{clip:track.id,asset:actor.id},base:durationMs,span})
      durationMs+=span
    }
  }
  const point=createPlaybackCheckpoint(storage,{profile,durationMs})
  // A synchronous storage call can deliver another Page lifecycle event.
  // Finish its readback or removal before processing that event, still
  // within the same turn. A hide during take retains the interrupted read.
  let pending,opening
  function run(operation){
    if(pending){pending.push(operation);return}
    pending=[]
    try{
      const result=operation()
      for(const next of pending)next()
      return result
    }finally{pending=opening=null}
  }
  function take(){
    const saved=point.take()
    if(!saved)return null
    const {layer,sport,model,base}=slots.find(s=>saved.elapsedMs<s.base+s.span)
    opening={layer,sport,model,startMs:saved.elapsedMs-base,paused:saved.paused}
    return opening
  }
  function hide(state){
    if(!state)return false
    const {sport,model,startMs,paused}=state
    const slot=slots.find(s=>s.sport===sport&&s.model===model)
    if(!slot||!Number.isFinite(startMs)||startMs<0||startMs>=slot.span)return false
    // Rounding immediately below the end must not select the next outfit.
    const at=slot.base+startMs
    return point.hide(at<slot.base+slot.span?at:slot.base,paused)
  }
  return {take:()=>run(take),hide:state=>run(()=>hide(state??opening)),
    show:()=>run(point.show),discard:()=>run(point.discard),interact:()=>run(point.interact)}
}
