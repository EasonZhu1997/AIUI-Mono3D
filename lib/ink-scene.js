import {defineScene} from './scene.js'
import {defineStage} from './stage-data.js'
import {semanticInput,stageKeyUp} from './stage-keys.js'
import {openInkPlayback} from './ink-renderer.js'

// The existing descriptors remain data only. An app supplies a trusted
// asset catalog separately. Do not flatten, crop or discard interactions.
export function planInkScene(scene,stage=false){
  const data=stage?defineStage(scene):defineScene(scene)
  const {layers,camera,hotspots,triggers=[],markers=[]}=data
  const {asset,clip,transform,anchor,crop}=layers[0]
  const requirements={}
  if(layers.length!==1)requirements.composition=true
  if(camera.mode!=='fixed')requirements.headTracking=true
  if(camera.yaw||transform?.yaw)requirements.exactYaw=true
  if(stage&&(!data.ownsSurface||transform.x!==240||transform.y!==176||transform.scale!==1||
    anchor.x!==.5||anchor.y!==.5||crop.width!==480||crop.height!==352))requirements.layout=true
  if(markers.length)requirements.courseClock=true
  if(hotspots.length||triggers.some(t=>!t.key))requirements.picking=true
  const clips=[...new Set([clip,...triggers.map(t=>t.clip)])]
  const keys=Object.fromEntries(triggers.filter(t=>t.key).map(t=>[t.key,clips.indexOf(t.clip)]))
  const replayClips=[...new Set(Object.values(keys).map(i=>clips[i]))]
  return {asset,clips,keys,replayClips,requirements}
}

function attach(scene,stage,options,nav){
  const {asset,clips,keys,replayClips,requirements}=planInkScene(scene,stage)
  const {assets,write,wasm,paused,onEvent,onState,renderer,available,assetReady,renderingEnabled,
    light,exactLight,requirements:needs,compatible,...extra}=options
  // Clock callbacks, plugins and any other undeclared contract need the
  // application adapter. They must never be silently dropped.
  if(Object.values(extra).some(value=>value!==undefined))requirements.applicationAdapter=true
  const model=assets&&Object.hasOwn(assets,asset)?assets[asset]:null
  const ready=typeof write==='function'&&typeof model?.src==='string'&&model.src.length>0&&
    Array.isArray(model.clips)&&clips.every(clip=>model.clips.includes(clip))
  const replay=clip=>model?.replays&&Object.hasOwn(model.replays,clip)?model.replays[clip]:undefined
  if(ready&&replayClips.some(clip=>!replay(clip)||replay(clip)===clip||!model.clips.includes(replay(clip))))
    requirements.replay=true
  const result=openInkPlayback({scene:'model',materials:model?.materials,renderer,available,renderingEnabled,light,exactLight,
    requirements:{...needs,...requirements},compatible,assetReady:ready&&assetReady!==false,
    items:ready?clips.map(clip=>({src:model.src,clip,replay:replay(clip)})):[],write,wasm,paused,onEvent:onState},nav)
  if(result.decision.renderer==='native'){
    const player=result.player
    player.setPaused=player.pause
    let busy=false
    player.dispatch=(type,value)=>{
      if(busy||!player.status().visible)return false
      const action=semanticInput(type,value)
      if(!action)return false
      const key=type==='key'?value:action.type==='voice'?Object.keys(keys).find(k=>clips[keys[k]]===value):
        action.type==='confirm'?'Enter':action.type==='swipe'?(action.value===1?'ArrowDown':'ArrowUp'):null
      if(!Object.hasOwn(keys,key))return false
      busy=true
      try{
        if(!player.trigger(keys[key]))return false
        onEvent?.({type:'select',layer:scene.layers[0].id??'0',clip:clips[keys[key]],source:type==='key'?value:type})
        return true
      }finally{busy=false}
    }
    player.onKeyUp=e=>stageKeyUp(player.dispatch,e)
  }
  return result
}

export const openInkScene=(scene,options,nav)=>attach(scene,false,options,nav)
export const openInkStage=(scene,options,nav)=>attach(scene,true,options,nav)
