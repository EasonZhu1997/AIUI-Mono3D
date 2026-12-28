// Local rotation-only event replay. Never retain samples, strings from
// the input, a hardware identifier or a wall-clock origin in the result.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {SceneCamera} from '../../lib/camera.js'
import {GazeController} from '../../lib/input.js'
import {bindHostEvents} from '../../lib/host-capabilities.js'

export function replayHead(rows){
  if(!Array.isArray(rows)||rows.length>1000000)throw RangeError('invalid direction replay')
  let time=0,sensor=null,focus
  const out={synthetic:true,wearTested:false,starts:0,stops:0,readings:0,denials:0,confirmedAtMs:[]}
  const camera=new SceneCamera({clock:()=>time,sensor:()=>{
    if(sensor)throw Error('overlapping sessions')
    const listeners={}
    return sensor={listeners,start(){out.starts++},stop(){out.stops++;sensor=null},
      addEventListener(k,f){listeners[k]=f},removeEventListener(k){delete listeners[k]}}
  }})
  camera.setMode('head')
  const gaze=new GazeController({camera,hotspots:[{id:0,x:216,y:152,width:48,height:48}],
    onConfirm(){out.confirmedAtMs.push(time)}})
  const detach=bindHostEvents({onFocusChange(fn){focus=fn;return ()=>{focus=null}}},
    {onFocusChange:value=>camera.setFocused(value)})
  const actions={show:()=>camera.show(),hide:()=>camera.hide(),blur:()=>focus(false),focus:()=>focus(true),
    pause:()=>camera.pause(),resume:()=>camera.pause(false),center:()=>camera.recenter(),
    deny:()=>{if(sensor){out.denials++;sensor.listeners.error()}},tick:()=>gaze.update(time)}
  try{
    for(const row of rows){
      if(!Array.isArray(row)||!Number.isFinite(row[0])||row[0]<time||row[0]>86400000)
        throw RangeError('invalid direction timestamp')
      time=row[0]
      if(row.length===2&&typeof row[1]==='string'&&Object.hasOwn(actions,row[1]))actions[row[1]]()
      else if(row.length===5&&row.every(Number.isFinite)){
        if(sensor){
          sensor.listeners.reading({quaternion:row.slice(1),timestamp:time})
          out.readings++
          gaze.update(time)
        }
      }else throw RangeError('expected rotation or lifecycle event')
    }
  }finally{detach();gaze.dispose();camera.dispose()}
  if(sensor||out.starts!==out.stops)throw Error('leaked replay sensor')
  return out
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  let rows
  try{rows=JSON.parse(readFileSync(process.argv[2],'utf8'))}
  catch{throw Error('Expected a local direction replay JSON file')}
  console.log(JSON.stringify(replayHead(rows)))
}
