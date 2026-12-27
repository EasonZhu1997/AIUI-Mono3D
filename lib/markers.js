// One source row owns its events, independent of display or submission rate.
function checkTimeline(count,fps,events){
  if(!Number.isInteger(count)||count<2||count>10000||!Number.isFinite(fps)||fps<=0||fps>120||
     !Number.isFinite(count*1000/fps)||!Array.isArray(events))
    throw RangeError('Invalid source timeline')
}
export function markClip({count,fps},events=[]){
  checkTimeline(count,fps,events)
  const seen=new Set()
  const marks=Array.from(events,({id,row})=>{
    if(typeof id!=='string'||!id.trim()||!Number.isInteger(row)||row<0||row>=count||
       seen.has(row+':'+id))throw RangeError('Invalid or duplicate event')
    seen.add(row+':'+id)
    return Object.freeze({id,row,timeMs:row*1000/fps})
  }).sort((a,b)=>a.row-b.row)
  return Object.freeze({count,fps,events:Object.freeze(marks)})
}

// Pass unwrapped source milliseconds, not phase or the last painted row.
// null includes the start of a new run. A seek replaces the cursor silently.
export function* eventsBetween({count,fps,events},afterMs,throughMs){
  checkTimeline(count,fps,events)
  function step(ms){
    const n=Math.floor(ms*fps/1000+1e-6) // createTimeline's source cell
    if(!Number.isFinite(ms)||ms<0||!Number.isSafeInteger(n))throw RangeError('Invalid event cursor')
    return n
  }
  const after=afterMs===null?-1:step(afterMs),end=step(throughMs)
  if(afterMs!==null&&afterMs>throughMs)throw RangeError('Reset cursor on seek')
  if(after===end||!events.length)return
  for(let cycle=Math.floor((after+1)/count);cycle<=Math.floor(end/count);cycle++){
    for(const {row,id,timeMs} of events){
      const n=cycle*count+row
      if(n>end)break
      if(n>after)yield {id,row,timeMs,cycle,atMs:n*1000/fps}
    }
  }
}

// Scene JSON carries source rows, never a clock or executable hooks. Resolve
// count/fps from the actual resource before any show or sensor subscription.
export function sceneMarkers(data,catalog){
  if(!data.markers?.length)return
  const tracks=Object.create(null)
  for(const {clip} of data.markers){
    if(tracks[clip])continue
    const t=catalog?.find(t=>t.id===clip)
    if(!t)throw RangeError('Missing marker clip')
    tracks[clip]=markClip({count:t.count??t.frames,fps:t.fps},data.markers.filter(m=>m.clip===clip))
  }
  return {tracks,eventsBetween}
}
