import {turnTrigger} from './camera.js'
import {sceneHotspots} from './input.js'

const fullStage=Object.freeze({x:0,y:0,width:480,height:352})
function stageFields(data,keys){
  if(!data||typeof data!=='object'||Array.isArray(data)||
     Object.keys(data).some(k=>!keys.includes(k)))throw RangeError('Invalid stage fields')
}
function stageName(name){return typeof name==='string'&&!!name.trim()}
function stageRect(data,bounds){
  stageFields(data,['x','y','width','height'])
  const {x,y,width,height}=data
  if(![x,y,width,height].every(Number.isSafeInteger)||x<0||y<0||width<=0||height<=0||
     x+width>bounds.width||y+height>bounds.height)throw RangeError('Invalid stage rectangle')
  return Object.freeze({x,y,width,height})
}
function stageTrigger(data,ids,hotspots){
  const {layer,clip}=data
  if(!ids.has(layer)||!stageName(clip))throw RangeError('Invalid trigger target')
  if('axis' in data){
    stageFields(data,['layer','clip','axis','degrees','dwellMs'])
    return Object.freeze({layer,clip,...turnTrigger(data)})
  }
  if('marker' in data){
    stageFields(data,['layer','clip','marker','from'])
    const {marker,from}=data
    if(!stageName(marker)||!stageName(from))throw RangeError('Invalid marker trigger')
    return Object.freeze({layer,clip,marker,from})
  }
  if('key' in data){
    stageFields(data,['layer','clip','key'])
    if(!['Enter','ArrowUp','ArrowDown'].includes(data.key))throw RangeError('Invalid stage key')
    return Object.freeze({layer,clip,key:data.key})
  }
  stageFields(data,['layer','clip','hotspot'])
  if(!hotspots.some(h=>h.id===data.hotspot))throw RangeError('Invalid trigger hotspot')
  return Object.freeze({layer,clip,hotspot:data.hotspot})
}

// Opt-in superset. The original scene module still rejects extra layers.
// All positions are viewport-local except the viewport and 480 x 352 hotspots.
export function defineStage(data){
  stageFields(data,['camera','viewport','ownsSurface','layers','hotspots','triggers','markers'])
  const {camera={},layers,hotspots=[],triggers=[]}=data
  stageFields(camera,['mode','yaw'])
  const {mode='fixed',yaw=0}=camera
  const viewport=stageRect(data.viewport===undefined?fullStage:data.viewport,fullStage)
  const {width,height}=viewport,full=width===480&&height===352
  const {ownsSurface=full}=data
  if(ownsSurface!==full||!['fixed','head','simulate'].includes(mode)||!Number.isFinite(yaw)||
     !Array.isArray(layers)||!layers.length||!Array.isArray(hotspots)||!Array.isArray(triggers))
    throw RangeError('Invalid stage')
  const ids=new Set()
  const actors=Array.from(layers,(layer,i)=>{
    stageFields(layer,['id','asset','clip','transform','anchor','crop','z'])
    const {id=String(i),asset,clip,transform={},anchor={},crop={x:0,y:0,width,height},z=0}=layer
    stageFields(transform,['x','y','scale','yaw'])
    stageFields(anchor,['x','y'])
    const {x=width/2,y=height/2,scale=1,yaw=0}=transform
    const {x:ax=.5,y:ay=.5}=anchor
    if(![id,asset,clip].every(stageName)||ids.has(id)||!Number.isSafeInteger(z)||
       ![x,y,scale*480,yaw,ax,ay].every(Number.isFinite)||!Number.isFinite(scale)||scale<=0||
       ax<0||ay<0||ax>1||ay>1)throw RangeError('Invalid stage layer')
    ids.add(id)
    return Object.freeze({id,asset,clip,z,transform:Object.freeze({x,y,scale,yaw}),
      anchor:Object.freeze({x:ax,y:ay}),crop:stageRect(crop,viewport)})
  })
  for(const h of hotspots)stageFields(h,['id','x','y','width','height','dwellMs'])
  const regions=sceneHotspots(hotspots).map(Object.freeze)
  for(const h of regions)if(h.x<viewport.x||h.y<viewport.y||
     h.x+h.width>viewport.x+width||h.y+h.height>viewport.y+height)throw RangeError('Hotspot outside stage')
  return Object.freeze({viewport,ownsSurface,camera:Object.freeze({mode,yaw}),
    layers:Object.freeze(actors),hotspots:Object.freeze(regions),
    ...sceneActions(actors,regions,triggers,data.markers)})
}

// Single-actor scenes can omit the layer id. Keep existing Stage targets
// explicit. The marker source and destination must refer to the same actor.
export function sceneActions(layers,regions,triggers=[],markers=[],single=false){
  if(!Array.isArray(triggers)||!Array.isArray(markers))throw RangeError('Invalid scene actions')
  const ids=new Set(layers.map(l=>l.id??'0')),bindings=new Set()
  const actions=Array.from(triggers,t=>{
    if(!t||typeof t!=='object'||Array.isArray(t))throw RangeError('Invalid stage trigger')
    const action=stageTrigger(single?{layer:layers[0].id??'0',...t}:t,ids,regions)
    const key=JSON.stringify([action.key,action.hotspot,action.axis,action.degrees,action.marker,action.from,action.marker&&action.layer])
    if(bindings.has(key))throw RangeError('Duplicate stage trigger')
    bindings.add(key)
    return action
  })
  const clips=new Set([...layers,...actions].map(a=>a.clip))
  const seen=new Set()
  const marks=Array.from(markers,m=>{
    stageFields(m,['clip','id','row'])
    const {clip,id,row}=m,key=JSON.stringify([clip,id,row])
    if(!clips.has(clip)||!stageName(id)||!Number.isSafeInteger(row)||row<0||seen.has(key))
      throw RangeError('Invalid scene marker')
    seen.add(key)
    return Object.freeze({clip,id,row})
  })
  for(const t of actions)if(t.marker){
    const matches=marks.filter(m=>m.id===t.marker&&m.clip===t.from)
    // Start markers can be observed. Cutting at row zero would recursively
    // start another clip during its first synchronous presentation.
    if(!matches.length||matches.some(m=>m.row===0)||
       !layers.some(l=>(l.id??'0')===t.layer&&l.clip===t.from)&&
       !actions.some(a=>a.layer===t.layer&&a.clip===t.from))throw RangeError('Unbound marker trigger')
  }
  return {triggers:Object.freeze(actions),...marks.length&&{markers:Object.freeze(marks)}}
}
