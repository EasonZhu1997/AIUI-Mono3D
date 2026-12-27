import {SceneCamera} from './camera.js'
import {GazeController,sceneHotspots} from './input.js'
import {bindHostEvents,probeTiming} from './host-capabilities.js'
import {createPowerHints} from './playback-power.js'

// An intentionally narrow, data-only descriptor for one actor. Reject
// unsupported transforms and extra layers instead of silently ignoring them.
function fields(data,names){
  if(!data||typeof data!=='object'||Array.isArray(data)||
     Object.keys(data).some(k=>!names.includes(k)))throw RangeError('Invalid scene fields')
}
export function defineScene(data){
  fields(data,['camera','layers','hotspots'])
  const {camera={},layers,hotspots=[]}=data
  fields(camera,['mode','yaw'])
  const {mode='fixed',yaw=0}=camera
  if(!['fixed','head','simulate'].includes(mode)||!Number.isFinite(yaw)||
     !Array.isArray(layers)||layers.length!==1||!Array.isArray(hotspots))throw RangeError('Invalid scene')
  fields(layers[0],['asset','clip'])
  const {asset,clip}=layers[0]
  if(![asset,clip].every(x=>typeof x==='string'&&x.trim()))throw RangeError('Invalid scene layer')
  // Reuse the input adapter's validation. Keep only JSON data and make
  // a detached snapshot so later edits cannot change a running selection.
  const regions=sceneHotspots(hotspots).map(Object.freeze)
  return Object.freeze({camera:Object.freeze({mode,yaw}),
    layers:Object.freeze([Object.freeze({asset,clip})]),hotspots:Object.freeze(regions)})
}

// The caller supplies the actor adapter, never a script or URL in the
// descriptor. The adapter owns its existing player and its single clock.
export function createMono3DPlayer(ctx,{scene,mount,playback={},host=probeTiming(),events,
                                      sensor,pick,onConfirm,onBack}={}){
  if(typeof mount!=='function')throw TypeError('Scene mount required')
  const data=defineScene(scene),{mode,yaw}=data.camera
  const camera=new SceneCamera({simulation:mode==='simulate',sensor,clock:()=>host.now()})
  camera.rotate(yaw)
  camera.setMode(mode)
  const input=new GazeController({camera,hotspots:data.hotspots,pick,onConfirm,onBack})
  let pointing=true,sample=0
  const onView=data.hotspots.length?view=>{
    if(!pointing)return
    // Accumulate dwell from the host's monotonic clock, independently of
    // seeks, wardrobe changes and looping clips. GazeController discards
    // discontinuous samples (rollback, suspension or invalid orientation).
    const owner=++sample,now=host.now()
    if(owner===sample&&pointing)return input.update(now,view)
  }:undefined
  let actor
  try{
    actor=mount(ctx,{...playback,host,camera,layer:data.layers[0],onView,...(onView&&{onHold:onView})})
    for(const fn of ['show','hide','pause','dispose'])
      if(typeof actor?.[fn]!=='function')throw TypeError('Invalid scene adapter')
  }catch(error){
    input.dispose()
    camera.dispose()
    if(typeof actor?.dispose==='function')actor.dispose()
    throw error
  }
  let dead=false,unbind
  const power=createPowerHints(value=>actor?.setLowPower?.(value))
  const player={
    show:()=>actor?.show(),
    hide:()=>actor?.hide(),
    pressure:()=>actor?.pressure?.(),
    setPaused:value=>actor?.pause(!!value),
    setLowPower:power.setLowPower,
    recenter:()=>actor?.recenter?.(),
    simulate:q=>actor?.simulate?.(q),
    stats(){
      const current=actor?.stats?.()
      return events&&current?{...current,powerHints:power.stats()}:current
    },
    // A keyboard or menu can own focus while rendering and tracking continue.
    // Switching back starts a new dwell, even at the very same orientation.
    setPointing(value){
      if(dead||pointing===!!value)return
      pointing=!!value
      input.reset()
    },
    get focus(){return input.calibration===camera.calibration?input.focus:null},
    get dwellProgress(){return input.calibration===camera.calibration?input.dwellProgress:0},
    dispatch:(type,value)=>input.dispatch(type,value),
    dispose(){
      if(dead)return
      dead=true
      unbind?.()
      input.dispose()
      const current=actor
      actor=null
      try{return current.dispose()}finally{if(!camera.disposed)camera.dispose()}
    }
  }
  if(events)unbind=bindHostEvents(events,{
    onVisibilityChange:visible=>visible?player.show():player.hide(),
    onMemoryWarning:player.pressure,
    onLowPower:power.onLowPower,onThermal:power.onThermal
  })
  return player
}
