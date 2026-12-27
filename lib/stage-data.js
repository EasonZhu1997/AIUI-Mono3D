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
    const {axis,degrees,dwellMs=650}=data
    if(!['yaw','pitch','roll'].includes(axis)||!Number.isFinite(degrees)||!degrees||
       Math.abs(degrees)>90||!Number.isFinite(dwellMs)||dwellMs<0)throw RangeError('Invalid turn')
    return Object.freeze({layer,clip,axis,degrees,dwellMs})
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
  stageFields(data,['camera','viewport','ownsSurface','layers','hotspots','triggers'])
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
  const bindings=new Set()
  const actions=Array.from(triggers,t=>{
    if(!t||typeof t!=='object')throw RangeError('Invalid stage trigger')
    const action=stageTrigger(t,ids,regions)
    const key=JSON.stringify([action.key,action.hotspot,action.axis,action.degrees])
    if(bindings.has(key))throw RangeError('Duplicate stage trigger')
    bindings.add(key)
    return action
  })
  return Object.freeze({viewport,ownsSurface,camera:Object.freeze({mode,yaw}),
    layers:Object.freeze(actors),hotspots:Object.freeze(regions),triggers:Object.freeze(actions)})
}
