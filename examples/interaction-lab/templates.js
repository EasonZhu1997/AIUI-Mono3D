import {createStage,defineStage} from '../../lib/stage.js'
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

// No real sensor factory by default, including explicit 'head' fallback tests.
export async function openTemplate(name,ctx,{meta,read,host=probeTiming(),mode='simulate',
    sensor=()=>null,onEvent,onFrame,onError}){
  if(name==='menu')return openMenu(ctx,{host,read,mode,sensor,onEvent,onFrame,onError})
  if(name!=='coach'&&name!=='tour')throw RangeError('Unknown template')
  const scene={...templates[name],camera:{mode}}
  if(name==='tour')return openCube(ctx,await read('cube'),{host,scene,sensor,onError,
    onSubmit:onFrame,onConfirm:(id,source)=>onEvent?.({type:'confirm',id,source})})
  const tracks={}
  for(const {id,frames:count,fps} of meta.tracks){
    if(scene.triggers.some(t=>t.clip===id))
      tracks[id]=markClip({count,fps},[{id:'start',row:0},{id:'middle',row:Math.floor(count/2)}])
  }
  return createStage(ctx,{scene,host,meta,read,sensor,onError,playback:{hz:40},
    backgroundLines:studioLines(),markers:{tracks,eventsBetween},plugins:[{onEvent,onFrame}]})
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
  async function select(name){
    if(dead)return false
    if(!Object.prototype.hasOwnProperty.call(templates,name))throw RangeError('Unknown template')
    const token=++epoch,prior=current
    current=showing=null
    await prior?.dispose()
    if(token!==epoch)return false
    ctx.clearRect(0,0,480,352)
    let next
    const guard=fn=>fn&&((value,info)=>{if(token===epoch)fn(value,info)})
    try{
      next=await openTemplate(name,ctx,{...options,onEvent:guard(options.onEvent),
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
