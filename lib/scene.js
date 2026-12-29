import {SceneCamera} from './camera.js'
import {sceneHotspots} from './input.js'
import {sceneActions} from './stage-data.js'
import {stageInput} from './stage-input.js'
import {sceneMarkers} from './markers.js'
import {bindHostEvents,probeTiming} from './host-capabilities.js'
import {createPowerHints} from './playback-power.js'

// An intentionally narrow, data-only descriptor for one actor. Reject
// unsupported transforms and extra layers instead of silently ignoring them.
function fields(data,names){
  if(!data||typeof data!=='object'||Array.isArray(data)||
     Object.keys(data).some(k=>!names.includes(k)))throw RangeError('Invalid scene fields')
}
export function defineScene(data){
  fields(data,['camera','layers','hotspots','triggers','markers'])
  const {camera={},layers,hotspots=[]}=data
  fields(camera,['mode','yaw'])
  const {mode='fixed',yaw=0}=camera
  if(!['fixed','head','simulate'].includes(mode)||!Number.isFinite(yaw)||
     !Array.isArray(layers)||layers.length!==1||!Array.isArray(hotspots))throw RangeError('Invalid scene')
  fields(layers[0],['asset','clip','id'])
  const {asset,clip,id}=layers[0]
  if(![asset,clip,id??'0'].every(x=>typeof x==='string'&&x.trim())||id===null)
    throw RangeError('Invalid scene layer')
  const layer=Object.freeze({asset,clip,...id!==undefined&&{id}})
  for(const h of hotspots)fields(h,['id','x','y','width','height','dwellMs'])
  const regions=sceneHotspots(hotspots).map(Object.freeze)
  // Omit optional data from legacy exports. In particular do not emit
  // Stage layout defaults or synthesize a layer id in existing JSON.
  const actions=data.triggers!==undefined||data.markers!==undefined?
    sceneActions([layer],regions,data.triggers,data.markers,true):{}
  return Object.freeze({camera:Object.freeze({mode,yaw}),
    layers:Object.freeze([layer]),hotspots:Object.freeze(regions),...actions})
}

// The caller supplies the actor adapter, never a script or URL in the
// descriptor. The adapter owns its existing player and its single clock.
export function createMono3DPlayer(ctx,{scene,mount,playback={},host=probeTiming(),events,
                                      sensor,pick,onConfirm,onBack,onEvent}={}){
  if(typeof mount!=='function')throw TypeError('Scene mount required')
  const data=defineScene(scene),{mode,yaw}=data.camera,layer=data.layers[0]
  const camera=new SceneCamera({simulation:mode==='simulate',sensor,clock:()=>host.now()})
  camera.rotate(yaw)
  camera.setMode(mode)
  let actor,markers,cursor,dead=false,unbind,epoch=0,sample=0,notifying=false
  const input=stageInput(data,camera,{select,event:onEvent,version:()=>epoch,pick,onConfirm,onBack})
  function select(layer,clip,source){
    const token=++epoch,calibration=camera.calibration
    onEvent?.({type:'select',layer,clip,source})
    if(dead||epoch!==token||camera.calibration!==calibration||!camera.visible)return false
    return actor.selectClip(clip,source)
  }

  // Use unwrapped source time, including skipped rows. The adapter changes
  // visit on a cut or a seek, but not on a pause or a cache restart. Consume
  // a mark before calling observers, preserving simultaneous remaining marks.
  function publish(frame,source,valid){
    const {clip=frame.clip?.id??layer.clip,visit,offsetMs=0,seek=false}=source??{}
    const track=markers.tracks[clip]
    if(!track){cursor=null;return}
    if(!cursor||cursor.clip!==clip||cursor.visit!==visit)
      cursor={clip,visit,after:seek?offsetMs:null}
    const state=cursor,through=offsetMs+frame.elapsedMs
    if(!Number.isFinite(through)||through<0)throw RangeError('Scene marker clock')
    for(;;){
      if(!state.remaining){
        if(state.after!=null&&state.after>=through)return
        state.remaining=markers.eventsBetween(track,state.after,through)
        state.after=through
      }
      const next=state.remaining.next()
      if(next.done){state.remaining=null;continue}
      const mark={type:'marker',layer:layer.id??'0',clip,...next.value}
      notifying=true
      try{onEvent?.({...mark})}finally{notifying=false}
      if(!valid())return
      input.marker(mark)
      if(!valid())return
    }
  }
  const pointing=data.hotspots.length||data.triggers?.some(t=>t.axis)
  const onView=pointing||data.markers?.length?(view,frame,source)=>{
    if(!actor||dead||notifying||!camera.visible||view.calibration!==camera.calibration)return
    const owner=++sample,token=epoch
    const valid=()=>!dead&&owner===sample&&token===epoch&&camera.visible&&view.calibration===camera.calibration
    if(markers&&!camera.paused)publish(frame,source,valid)
    if(pointing&&valid()){
      const now=host.now()
      if(valid())input.update(now,view)
    }
  }:undefined
  try{
    actor=mount(ctx,{...playback,host,camera,layer,onView,...onView&&{onHold:onView}})
    for(const fn of ['show','hide','pause','dispose'])
      if(typeof actor?.[fn]!=='function')throw TypeError('Invalid scene adapter')
    if(data.triggers?.length){
      if(typeof actor.selectClip!=='function')throw TypeError('Scene triggers require selectClip')
      if(actor.tracks&&data.triggers.some(t=>!actor.tracks.some(c=>c.id===t.clip)))
        throw RangeError('Unknown scene clip')
    }
    markers=sceneMarkers(data,actor.tracks)
  }catch(error){
    input.dispose()
    camera.dispose()
    if(typeof actor?.dispose==='function')actor.dispose()
    throw error
  }
  const power=createPowerHints(value=>actor?.setLowPower?.(value))
  function reset(){
    ++epoch
    input.reset()
  }
  const player={
    show:()=>actor?.show(),
    hide(){reset();return actor?.hide()},
    pressure:()=>actor?.pressure?.(),
    setPaused(value){
      if(camera.paused!==!!value)reset()
      return actor?.pause(!!value)
    },
    setLowPower:power.setLowPower,
    recenter(){reset();return actor?.recenter?.()},
    simulate(q){++epoch;return actor?.simulate?.(q)},
    stats(){
      const current=actor?.stats?.()
      return events&&current?{...current,powerHints:power.stats()}:current
    },
    setPointing:input.setPointing,
    get focus(){return input.focus},
    get dwellProgress(){return input.dwellProgress},
    dispatch:(type,value)=>!notifying&&input.dispatch(type,value),
    onKeyUp:e=>!notifying&&input.onKeyUp(e),
    dispose(){
      if(dead)return
      dead=true
      ++epoch
      const current=actor
      actor=markers=cursor=onEvent=null
      input.dispose()
      unbind?.()
      try{return current.dispose()}finally{if(!camera.disposed)camera.dispose()}
    }
  }
  if(events)unbind=bindHostEvents(events,{
    onFocusChange:value=>camera.setFocused(value),
    onVisibilityChange:visible=>visible?player.show():player.hide(),
    onMemoryWarning:player.pressure,
    onLowPower:power.onLowPower,onThermal:power.onThermal
  })
  return player
}
