import {createStage,defineStage} from '../../lib/stage.js'
import {defineScene} from '../../lib/scene.js'
import {sceneMarkers} from '../../lib/markers.js'
import {probeTiming} from '../../lib/host-capabilities.js'
import {markClip,eventsBetween} from '../../tools/authoring/markers.js'
import {studioLines} from '../characters/misa-gym/studio.js'
import {cubeScene,openCube} from '../cube-lab/scene.js'
import {menuScene,openMenu} from './menu.js'

export const coachScene=defineStage({
  camera:{mode:'simulate'},
  layers:[{id:'coach',asset:'original',clip:'jog'}],
  triggers:[
    {key:'Enter',layer:'coach',clip:'jog'},
    {key:'ArrowUp',layer:'coach',clip:'rope'},
    {key:'ArrowDown',layer:'coach',clip:'boxing'},
    {axis:'yaw',degrees:3,dwellMs:450,layer:'coach',clip:'rope'},
    {axis:'yaw',degrees:-3,dwellMs:450,layer:'coach',clip:'boxing'}
  ]
})
export const templates=Object.freeze({coach:coachScene,tour:cubeScene,menu:menuScene})

// Decode exported data before surrendering the current canvas. A template
// owns its renderer, assets, controls and layout. Only the data in this
// contract (including dwell times, triggers and source markers) is editable.
export function readTemplate(value,meta){
  const raw=typeof value==='string'?JSON.parse(value.replace(/^\uFEFF/,'')):value
  const tour=raw?.layers?.[0]?.asset==='cube'
  const scene=tour?defineScene(raw):defineStage(raw)
  const {camera,layers,hotspots,triggers=[]}=scene
  const name=tour?'tour':hotspots.length?'menu':'coach'
  const base=templates[name],layer=layers[0]
  const invalid=()=>{throw RangeError('场景与本页内置素材或控件不匹配')}
  if(camera.mode!=='simulate'||layers.length!==1||hotspots.length!==base.hotspots.length||
    !base.hotspots.every(h=>hotspots.some(t=>t.id===h.id)))invalid()
  if(tour){
    if(triggers.length||scene.markers||layer.clip!=='turn')invalid()
  }else{
    const clips=new Set(base.triggers.map(t=>t.clip))
    if(!scene.ownsSurface||!clips.has(layer.clip)||triggers.some(t=>!clips.has(t.clip))||
       layer.id!=='coach'||layer.asset!=='original')invalid()
    if(name==='menu'){
      if(camera.yaw!==0||JSON.stringify({...layer,clip:'jog'})!==JSON.stringify(base.layers[0])||
         !hotspots.every(h=>triggers.some(t=>t.hotspot===h.id))||
         ![...clips].every(id=>triggers.some(t=>t.hotspot&&t.clip===id)))invalid()
      sceneMarkers(scene,[{id:'jog',count:30,fps:12},{id:'boxing',count:18,fps:12}])
    }else{
      if(![...clips].every(id=>triggers.some(t=>t.key&&t.clip===id)))invalid()
      sceneMarkers(scene,meta?.tracks)
    }
  }
  return {name,scene}
}

// No real sensor factory by default, including explicit 'head' fallback tests.
export async function openTemplate(name,ctx,{meta,read,host=probeTiming(),mode='simulate',
    sensor=()=>null,onEvent,onFrame,onError,onBack,description=templates[name]}){
  if(name==='menu')return openMenu(ctx,{host,read,mode,sensor,onEvent,onFrame,onError,onBack,scene:description})
  if(name!=='coach'&&name!=='tour')throw RangeError('Unknown template')
  const scene={...description,camera:{...description.camera,mode}}
  if(name==='tour')return openCube(ctx,await read('cube'),{host,scene,sensor,onError,onBack,
    onSubmit:onFrame,onConfirm:(id,source)=>onEvent?.({type:'confirm',id,source})})
  const tracks={}
  for(const {id,frames:count,fps} of meta.tracks){
    if(scene.triggers.some(t=>t.clip===id))
      tracks[id]=markClip({count,fps},[{id:'start',row:0},{id:'middle',row:Math.floor(count/2)}])
  }
  return createStage(ctx,{scene,host,meta,read,sensor,onError,onBack,playback:{hz:40},
    backgroundLines:studioLines(),markers:scene.markers?undefined:{tracks,eventsBetween},plugins:[{onEvent,onFrame}]})
}

// A slow load may finish after another tab won the canvas. Never show or
// forward observations from that old owner, including after page teardown.
export function templateDeck(ctx,options){
  let current=null,epoch=0,dead=false,visible=true
  // The same scene can be hidden and shown again during its first read.
  // Only the latest show owns readiness, even when the old read is cancelled.
  let showing=null
  function show(){
    visible=true
    if(!current||showing)return showing
    const target=current
    const job=Promise.resolve().then(()=>showing===job&&target.show())
    showing=job
    return job
  }
  async function select(name,data){
    if(dead)return false
    if(!Object.prototype.hasOwnProperty.call(templates,name))throw RangeError('Unknown template')
    let description=templates[name]
    if(data!==undefined&&data!==description){
      const parsed=readTemplate(data,options.meta)
      if(parsed.name!==name)throw RangeError('Unexpected template')
      description=parsed.scene
    }
    const token=++epoch,prior=current
    current=showing=null
    await prior?.dispose()
    if(token!==epoch)return false
    ctx.clearRect(0,0,480,352)
    if(token!==epoch)return false
    let next
    const guard=fn=>fn&&((value,info)=>token===epoch?fn(value,info):false)
    try{
      next=await openTemplate(name,ctx,{...options,description,onEvent:guard(options.onEvent),onBack:guard(options.onBack),
        onFrame:guard(options.onFrame),onError:guard(options.onError)})
      if(token!==epoch){await next.dispose();return false}
      current=next
      if(visible)show()
      while(token===epoch&&showing){
        const job=showing,ok=await job
        if(showing!==job)continue
        if(ok===false)throw Error('Template unavailable')
        break
      }
      return token===epoch
    }catch(error){
      if(token!==epoch)return false
      current=showing=null
      await next?.dispose()
      throw error
    }
  }
  return {select,
    async load(json){
      if(dead)return false
      const {name,scene}=readTemplate(json,options.meta)
      return select(name,scene)
    },
    get player(){return current},
    hide(){visible=false;showing=null;return current?.hide()},
    show,
    dispose(){
      if(dead)return
      epoch++;dead=true
      const prior=current
      current=showing=ctx=options=null
      return prior?.dispose()
    }
  }
}
