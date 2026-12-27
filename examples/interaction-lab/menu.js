import {SceneCamera} from '../../lib/camera.js'
import {createDynamicPlayer} from '../../lib/dynamic.js'
import {submitContext} from '../../lib/host-capabilities.js'
import {SequencePlayer} from '../../lib/sequence.js'
import {createStageInput,defineStage} from '../../lib/stage.js'
import {eventsBetween,markClip} from '../../tools/authoring/markers.js'
import {trainingMenu} from '../stage-lab/menu.js'

export const menuScene=defineStage(trainingMenu)
export const previewBox={x:144,y:4,width:192,height:144}
export const menuClips=[...new Set(menuScene.triggers.map(t=>t.clip))]

// The menu rotates only the pointing ray. Its thumbnails are real Gym
// renders at a fixed viewpoint, encoded offline. Dynamic owns the only tick.
export function openMenu(ctx,{host,read,mode='simulate',sensor,onEvent,onFrame,onError}){
  const {x,y,width,height}=previewBox
  const clips=menuClips.map(id=>{
    const seq=new SequencePlayer(read(id))
    if(seq.width!==width||seq.height!==height)throw Error('Unexpected menu dimensions')
    const {count,fps}=seq
    return {id,seq,count,fps,maxBytes:width*height*4,
      marks:markClip({count,fps},[{id:'start',row:0},{id:'middle',row:Math.floor(count/2)}])}
  })
  let image=ctx.createImageData(width,height)
  const camera=new SceneCamera({simulation:mode==='simulate',sensor,clock:()=>host.now()})
  camera.setMode(mode)
  let cursor=null,epoch=0
  const input=createStageInput(menuScene,camera,{event:onEvent,select(layer,clip,source){
    const index=menuClips.indexOf(clip)
    if(index<0||camera.paused)return false
    const owner=++epoch
    cursor=null
    onEvent?.({type:'select',layer,clip,source})
    if(owner===epoch)player.select(index)
    return true
  }})
  const raf=host.requestAnimationFrame&&host.cancelAnimationFrame
  const player=createDynamicPlayer({clips,clock:()=>host.now(),onError,
    first:menuClips.indexOf(menuScene.layers[0].clip),
    request:fn=>raf?host.requestAnimationFrame(fn):host.setTimeout(fn,25),
    cancel:id=>raf?host.cancelAnimationFrame(id):host.clearTimeout(id),
    open({seq,marks,id}){
      return {
        render:i=>seq.seek(i),
        present(bytes){
          image.data.set(bytes)
          ctx.putImageData(image,x,y)
          submitContext(ctx)
        },
        compose(){
          const owner=epoch,elapsed=player.stats().elapsed
          if(onEvent&&cursor!==elapsed){
            for(const mark of eventsBetween(marks,cursor,elapsed)){
              // A listener can pause within a skipped interval. Resume at
              // the last delivered marker, not at the end of that interval.
              cursor=mark.atMs
              onEvent({type:'marker',layer:'coach',clip:id,...mark})
              if(owner!==epoch)return
            }
            cursor=elapsed
          }
          input.update(host.now(),camera.view())
          if(owner===epoch)onFrame?.()
        }
      }
    }
  })
  return {
    show(){
      if(camera.disposed)return false
      camera.show()
      if(!camera.paused)player.show()
      return true
    },
    hide(){epoch++;player.hide();input.reset();camera.hide()},
    setPaused(value){
      if(camera.disposed||camera.paused===value)return
      epoch++
      camera.pause(value)
      input.reset()
      if(value)player.hide()
      else if(camera.visible)player.show()
    },
    recenter(){camera.recenter();input.reset()},
    simulate:q=>camera.simulate(q),setPointing:input.setPointing,
    dispatch:(type,value)=>!camera.paused&&input.dispatch(type,value),
    get focus(){return input.focus},
    get dwellProgress(){return input.dwellProgress},
    stats:()=>({...player.stats(),view:camera.state,paused:camera.paused}),
    dispose(){
      epoch++
      player.dispose()
      camera.dispose()
      input.dispose()
      for(const clip of clips)clip.seq=null
      image=ctx=onEvent=onFrame=null
    }
  }
}
