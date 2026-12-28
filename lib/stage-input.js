import {GazeController,semanticInput,stageKeyUp} from './input.js'
import {defineStage} from './stage-data.js'
export {stageKeyUp}

// Standalone bridge for applications that already own a camera and player.
// The caller supplies the view it really submitted, not a second sensor read.
export function createStageInput(scene,camera,options){
  return stageInput(defineStage(scene),camera,options)
}

export function stageInput(data,camera,{select,event=()=>{},version=()=>camera.calibration,pick,onConfirm,onBack}){
  if(typeof select!=='function'||[onConfirm,onBack,event,version].some(f=>f!=null&&typeof f!=='function'))
    throw TypeError('Stage input handlers')
  const turns=[],keys=new Map(),regions=new Map(),markers=[]
  for(const t of data.triggers??[]){
    if(t.axis)turns.push(t)
    if(t.key)keys.set(t.key,t)
    if(t.hotspot!=null)regions.set(t.hotspot,t)
    if(t.marker)markers.push(t)
  }
  const angles=turns.length?camera.createTurnTriggers(turns):null
  let pointing=true,disposed=false,busy=false,revision=0
  const gaze=new GazeController({camera,hotspots:data.hotspots,pick,onConfirm(id,source){
    const token=version(),lease=revision,calibration=camera.calibration
    angles?.consume()
    const valid=()=>!disposed&&lease===revision&&token===version()&&calibration===camera.calibration
    event({type:'confirm',id,source})
    if(!valid())return
    onConfirm?.(id,source)
    const t=regions.get(id)
    if(t&&valid())select(t.layer,t.clip,source)
  }})
  function reset(){
    revision++
    angles?.reset()
    gaze.reset()
  }
  function setPointing(value){
    if(pointing===!!value||disposed)return
    pointing=!!value
    reset()
  }
  function update(now,view){
    if(disposed||busy||!pointing||!camera.visible||camera.focused===false||camera.paused)return
    busy=true
    try{
      const token=version(),lease=revision
      // Evaluate both against the same view. If a dwell and a turn qualify
      // together, consume both latches and give the visible hotspot priority.
      const turn=angles?.update(now,view)??-1
      if(data.hotspots.length&&gaze.update(now,view)!=null)return
      if(turn<0||disposed||lease!==revision||token!==version()||view.calibration!==camera.calibration)return
      const t=turns[turn]
      angles.consume()
      if(gaze.focus!=null)gaze.fired=true
      select(t.layer,t.clip,t.axis)
    }finally{busy=false}
  }
  function marker({layer,clip,id}){
    if(disposed||busy||!camera.visible||camera.focused===false||camera.disposed||camera.paused)return false
    const t=markers.find(t=>t.layer===layer&&t.from===clip&&t.marker===id)
    if(!t)return false
    busy=true
    try{return select(layer,t.clip,'marker')!==false}finally{busy=false}
  }
  function dispatch(type,value){
    if(disposed||busy||!camera.visible||camera.focused===false||camera.disposed)return false
    const action=semanticInput(type,value)
    if(!action)return false
    busy=true
    try{
      camera.checkTracking?.()
      if(disposed||!camera.visible||camera.focused===false||camera.disposed)return false
      const t=type==='key'?keys.get(value):!data.hotspots.length&&(
        action.type==='voice'?[...keys.values()].find(t=>t.clip===value):
        action.type==='confirm'?keys.get('Enter'):
        action.type==='swipe'?keys.get(action.value===1?'ArrowDown':'ArrowUp'):null)
      if(t)return select(t.layer,t.clip,type==='key'?value:type)!==false
      type=action.type
      value=action.value
      if(type==='back'){
        if(!onBack)return false
        reset()
        return onBack()!==false
      }
      if(type==='swipe'||type==='focus'){
        if(!data.hotspots.length||type==='focus'&&!data.hotspots.some(h=>h.id===value))return false
        const prior=gaze.calibration===camera.calibration?gaze.focus:null
        setPointing(false)
        if(prior!=null)gaze.dispatch('focus',prior)
      }
      const handled=gaze.dispatch(type,value)
      if(handled&&(type==='focus'||type==='swipe'))event({type:'focus',id:gaze.focus,source:type})
      return handled
    }finally{busy=false}
  }
  return {update,dispatch,marker,reset,setPointing,onKeyUp:e=>stageKeyUp(dispatch,e),
    dispose(){disposed=true;gaze.dispose();onConfirm=onBack=select=event=null},
    get focus(){return gaze.calibration===camera.calibration?gaze.focus:null},
    get dwellProgress(){return gaze.calibration===camera.calibration?gaze.dwellProgress:0}}
}
