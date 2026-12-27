import {stageKeyUp} from './stage-keys.js'
export {stageKeyUp}
import {GazeController} from './input.js'
import {defineStage} from './stage-data.js'

// Standalone bridge for applications that already own a camera and player.
// The caller supplies the view it really submitted, not a second sensor read.
export function createStageInput(scene,camera,options){
  return stageInput(defineStage(scene),camera,options)
}

// Inverse eye rotation, Y-X-Z. Positive yaw looks left, pitch up. Orbit
// yaw belongs to the model and must never qualify as a head turn.
function turnDegrees(axis,m){
  const angle=axis==='yaw'?Math.atan2(m[8],m[10]):axis==='pitch'?
    Math.atan2(-m[9],Math.hypot(m[8],m[10])):Math.atan2(m[1],m[5])
  return angle*180/Math.PI
}

export function stageInput(data,camera,{select,event=()=>{},version=()=>camera.calibration,onConfirm,onBack}){
  if(typeof select!=='function'||[onConfirm,onBack,event,version].some(f=>f!=null&&typeof f!=='function'))
    throw TypeError('Stage input handlers')
  const turns=data.triggers.filter(t=>t.axis).map(t=>({t,since:null,fired:false}))
  const keys=new Map(),regions=new Map()
  for(const t of data.triggers){
    if(t.key)keys.set(t.key,t)
    if(t.hotspot!=null)regions.set(t.hotspot,t)
  }
  let pointing=true,calibration=camera.calibration,last=null,sampling=false,disposed=false
  const gaze=new GazeController({camera,hotspots:data.hotspots,onConfirm(id,source){
    const token=version()
    event({type:'confirm',id,source})
    if(disposed||token!==version())return
    onConfirm?.(id,source)
    const t=regions.get(id)
    if(t&&!disposed&&token===version())select(t.layer,t.clip,source)
  }})
  function reset(){
    last=null
    calibration=camera.calibration
    gaze.reset()
    for(const state of turns){state.since=null;state.fired=false}
  }
  function setPointing(value){
    if(pointing===!!value)return
    pointing=!!value
    reset()
  }
  function update(now,view){
    if(disposed||sampling||!pointing||!camera.visible||camera.paused)return
    if(calibration!==camera.calibration)reset()
    if(view.calibration!==camera.calibration||view.state!==camera.state)return
    if(view.state!=='tracking'&&view.state!=='simulate')return
    const m=view.matrix
    if(!Number.isFinite(now)||m?.length!==12||m[3]!==0||m[7]!==0||m[11]!==0||
       !m.every(Number.isFinite))return reset()
    const token=version()
    sampling=true
    try{
      if(data.hotspots.length)gaze.update(now,view)
      if(disposed||!turns.length||token!==version())return
      const gap=last!=null&&(now<last||now-last>250)
      last=now
      for(let i=0;i<turns.length;i++){
        const state=turns[i],t=state.t
        const angle=turnDegrees(t.axis,view.matrix)*Math.sign(t.degrees)
        const threshold=Math.abs(t.degrees)
        // Dwell requires continuous samples. Once fired, require a real
        // exit (up to one degree of hysteresis) before arming again.
        if(gap||angle+1e-9<threshold)state.since=null
        if(angle<threshold-Math.min(1,threshold/4))state.fired=false
        if(state.fired||angle+1e-9<threshold)continue
        if(state.since==null)state.since=now
        if(now-state.since<t.dwellMs)continue
        state.fired=true
        select(t.layer,t.clip,t.axis)
        return
      }
    }finally{sampling=false}
  }
  function dispatch(type,value){
    if(disposed||!camera.visible||camera.disposed)return false
    if(type==='key'){
      const t=keys.get(value)
      if(t)return select(t.layer,t.clip,value)!==false
      if(value==='Enter')type='confirm'
      else if(value==='Backspace')type='back'
      else if(value==='ArrowUp'||value==='ArrowDown'){
        type='swipe'
        value=value==='ArrowUp'?-1:1
      }else return false
    }
    if(type==='gesture'&&value==='nod')type='confirm'
    if(type==='back'){
      if(!onBack)return false
      reset()
      return onBack()!==false
    }
    if(type==='swipe'||type==='focus'){
      if(type==='swipe'?(!data.hotspots.length||value!==1&&value!==-1):
          !data.hotspots.some(h=>h.id===value))return false
      const prior=calibration===camera.calibration?gaze.focus:null
      setPointing(false)
      if(prior!=null)gaze.dispatch('focus',prior)
    }
    const handled=gaze.dispatch(type,value)
    if(handled&&(type==='focus'||type==='swipe'))event({type:'focus',id:gaze.focus,source:type})
    return handled
  }
  return {update,dispatch,reset,setPointing,onKeyUp:e=>stageKeyUp(dispatch,e),
    dispose(){disposed=true;gaze.dispose();onConfirm=onBack=select=event=null},
    get focus(){return gaze.calibration===camera.calibration?gaze.focus:null},
    get dwellProgress(){return gaze.calibration===camera.calibration?gaze.dwellProgress:0}}
}
