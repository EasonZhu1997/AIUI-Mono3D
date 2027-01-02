import {defineScene} from './scene.js'
import {defineStage} from './stage-data.js'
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
  return {asset,clips,keys,requirements}
}

function attach(scene,stage,options,nav){
  const {asset,clips,keys,requirements}=planInkScene(scene,stage)
  const {assets,write,wasm,paused,onEvent,renderer,available,assetReady,renderingEnabled,
    light,exactLight,requirements:needs,compatible,...extra}=options
  // Clock callbacks, plugins and any other undeclared contract need the
  // application adapter. They must never be silently dropped.
  if(Object.values(extra).some(value=>value!==undefined))requirements.applicationAdapter=true
  const model=assets&&Object.hasOwn(assets,asset)?assets[asset]:null
  const ready=typeof write==='function'&&typeof model?.src==='string'&&model.src.length>0&&
    Array.isArray(model.clips)&&clips.every(clip=>model.clips.includes(clip))
  const result=openInkPlayback({scene:'model',materials:model?.materials,renderer,available,renderingEnabled,light,exactLight,
    requirements:{...needs,...requirements},compatible,assetReady:ready&&assetReady!==false,
    items:ready?clips.map(clip=>({src:model.src,clip})):[],write,wasm,paused,onEvent},nav)
  if(result.decision.renderer==='native'){
    const player=result.player
    player.setPaused=player.pause
    player.onKeyUp=e=>{
      if(e.repeat||!player.status().visible||!Object.hasOwn(keys,e.code))return false
      player.select(keys[e.code])
      e.preventDefault?.()
      return true
    }
  }
  return result
}

export const openInkScene=(scene,options,nav)=>attach(scene,false,options,nav)
export const openInkStage=(scene,options,nav)=>attach(scene,true,options,nav)
