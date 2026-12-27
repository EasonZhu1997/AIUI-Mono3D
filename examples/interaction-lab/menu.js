import {createMono3DPlayer,defineScene} from '../../lib/scene.js'
import {createDynamicPlayer} from '../../lib/dynamic.js'
import {submitContext} from '../../lib/host-capabilities.js'
import {SequencePlayer} from '../../lib/sequence.js'
import {defineStage} from '../../lib/stage.js'
import {trainingMenu} from '../stage-lab/menu.js'

export const menuScene=defineStage(trainingMenu)
export const previewBox={x:144,y:4,width:192,height:144}
export const menuClips=[...new Set(menuScene.triggers.map(t=>t.clip))]

// The optional relay is plain JSON too. These are *preview* rows: both
// sequences are 12 fps, with 30 and 18 rows respectively.
export const relayMenu=defineStage({...menuScene,
  markers:[{clip:'jog',id:'start',row:0},{clip:'jog',id:'middle',row:15},
    {clip:'boxing',id:'start',row:0},{clip:'boxing',id:'middle',row:9}],
  triggers:[...menuScene.triggers,
    {layer:'coach',from:'jog',marker:'middle',clip:'boxing'},
    {layer:'coach',from:'boxing',marker:'middle',clip:'jog'}]
})

// Reuse the single-actor scene path, including its input and marker
// cursors. Dynamic owns the only display tick and MotionTransition gate.
// The head rotates the pointing ray, never the fixed thumbnail pixels.
export function openMenu(ctx,{host,read,mode='simulate',scene=menuScene,sensor,onEvent,onFrame,onError,onBack}){
  const {x,y,width,height}=previewBox
  const clips=menuClips.map(id=>{
    const seq=new SequencePlayer(read(id))
    if(seq.width!==width||seq.height!==height)throw Error('Unexpected menu dimensions')
    return {id,seq,count:seq.count,fps:seq.fps,maxBytes:width*height*4}
  })
  const {id,asset,clip}=scene.layers[0],first=menuClips.indexOf(clip)
  const markers=scene.markers??[]
  if(!scene.markers)for(const {id:clip,count} of clips)
    markers.push({clip,id:'start',row:0},{clip,id:'middle',row:Math.floor(count/2)})
  const description=defineScene({camera:{...scene.camera,mode},layers:[{id,asset,clip}],
    hotspots:scene.hotspots,triggers:scene.triggers,markers})
  let ended,paused=false
  const menu=createMono3DPlayer(ctx,{scene:description,host,sensor,onEvent,onBack,
    mount(target,{camera,onView}){
      let image=target.createImageData(width,height),visit=0,epoch=0
      const raf=host.requestAnimationFrame&&host.cancelAnimationFrame
      const player=createDynamicPlayer({clips,first,clock:()=>host.now(),onError,
        request:fn=>raf?host.requestAnimationFrame(fn):host.setTimeout(fn,25),
        cancel:id=>raf?host.cancelAnimationFrame(id):host.clearTimeout(id),
        open({seq,id}){
          const source={clip:id,visit}
          return {
            render:i=>seq.seek(i),
            present(bytes){
              image.data.set(bytes)
              target.putImageData(image,x,y)
              if(!camera.disposed)submitContext(target)
            },
            compose(){
              const token=epoch,view=camera.view()
              if(token!==epoch)return
              onView(view,{elapsedMs:player.stats().elapsed},source)
              if(token===epoch)onFrame?.()
            }
          }
        }
      })
      return {
        tracks:clips,
        selectClip(clip){
          if(!camera.visible||camera.paused||camera.disposed)return false
          ++epoch
          ++visit
          player.select(menuClips.indexOf(clip))
          return true
        },
        show(){
          if(camera.disposed)return false
          camera.show()
          if(camera.visible&&!camera.paused)player.show()
          return true
        },
        hide(){++epoch;camera.hide();player.hide()},
        pause(value){
          if(camera.disposed||camera.paused===value)return
          ++epoch
          paused=value
          camera.pause(value)
          if(value)player.hide()
          else if(camera.visible)player.show()
        },
        recenter(){++epoch;camera.recenter()},
        simulate:q=>camera.simulate(q),
        stats:()=>({...player.stats(),view:camera.state,paused:camera.paused}),
        dispose(){
          ++epoch
          player.dispose()
          camera.dispose()
          ended={...player.stats(),view:camera.state,paused}
          for(const clip of clips)clip.seq=null
          image=target=onFrame=null
        }
      }
    }
  })
  // Existing menu callers can inspect released cache bytes after disposal.
  const {stats,dispatch,onKeyUp}=menu
  menu.stats=()=>stats()??ended
  menu.dispatch=(type,value)=>!paused&&dispatch(type,value)
  menu.onKeyUp=e=>!paused&&onKeyUp(e)
  return menu
}
