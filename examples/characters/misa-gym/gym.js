import {CharacterRack} from '../../../lib/character.js'
import {SceneCamera} from '../../../lib/camera.js'
import {createPlayback} from '../../../lib/playback.js'
import {PlaybackMetrics} from '../../../lib/playback-metrics.js'
import {blendRigidPose} from '../../../lib/rigid-blend.js'
import {studioLines} from './studio.js'
import {gymTracks} from './tracks.js'

export const gymSports=Object.freeze(['taichi','boxing','jog','rope'])
export const gymModels=Object.freeze(['original','songfeng','boxing'])
const wardrobe=[1,2,0,0]

// A single timeline drives both hosts. Pose identity comes from world
// matrices, never the view, a wall clock or the number of Canvas flushes.
export function createGym(ctx,{meta,read,camera=new SceneCamera(),schedule=createPlayback,
  scene=studioLines(),onChange=()=>{},onSubmit,capacity=2,host,assets,adaptive=false,hz=adaptive?40:44,
  phaseMs,blendMs=100,metrics=new PlaybackMetrics()}={}){
  if(meta.cast.length!==gymModels.length||meta.cast.some((d,i)=>d.id!==gymModels[i])||
    meta.tracks.length!==gymSports.length||meta.tracks.some((d,i)=>d.id!==gymSports[i]))
    throw Error('Gym catalog')
  const rack=new CharacterRack(meta.cast,d=>read(d.id),{capacity})
  const poses=gymTracks(meta,read,assets)
  const scale=meta.scale
  if((scale!==1&&scale!==2)||meta.cast.some(d=>d.scale!==scale))throw Error('Gym scale')
  if(!Number.isFinite(blendMs)||blendMs<0)throw RangeError('Transition')
  const image=ctx.createImageData(480*scale,352*scale)
  if(image.data.length!==480*352*4*scale*scale)throw Error('Canvas size')
  const now=()=>host?host.now():performance.now()
  let active=null,target={sport:0,model:1},request=0,visible=false,dead=false
  let paused=false,loading=false,error=false,time=0,viewState='fixed'
  function status(){
    return {sport:active?.sport,model:active?.model,target:{...target},loading,error,paused,
      visible,mode:camera.mode,view:camera.state,yaw:camera.yaw,time,frame:active?.frame}
  }
  const notify=()=>{if(!dead)onChange(status())}
  function raster(actor,clip,pose,row,view){
    const rope=clip.sport===3?row*2*Math.PI/clip.count:-1
    return actor.frame(pose,view,{scene,rope})
  }
  function draw(frame){
    if(!active||dead||!visible)return false
    const view=camera.view()
    let pose=frame.poseKey
    if(frame.from&&frame.weight<1){
      // Some third-party files omit unused joint bases. In that case cut
      // to the real destination pose instead of blending singular axes.
      try{pose=blendRigidPose(frame.from.poseKey,pose,frame.weight)}catch(e){
        if(!(e instanceof RangeError))throw e
      }
    }
    image.data.set(raster(rack.current,active,pose,frame.row,view))
    ctx.putImageData(image,0,0)
    ctx.flush?.()
    active.frame=frame.row
    time=frame.phase*active.count/active.fps
    if(view.state!==viewState){viewState=view.state;notify()}
    return {poseKey:pose}
  }
  const loop=schedule({host,hz,adaptive,phaseMs,metrics,onSubmit,draw,continuous:()=>camera.mode==='head'})
  async function select(sport,model=wardrobe[sport]){
    if(dead)return false
    if(!Number.isInteger(sport)||!gymSports[sport]||!Number.isInteger(model)||!gymModels[model])
      throw RangeError('Gym selection')
    const token=++request,inputAt=now()
    rack.cancel()
    target={sport,model}
    loading=true;error=false;notify()
    if(!visible)return false
    const valid=()=>token===request&&visible&&!dead
    try{
      const track=meta.tracks[sport]
      const poseKey=await poses.select(track)
      if(!valid())return false
      const next={sport,model,poseKey,count:track.frames,fps:track.fps}
      const keep=active?.sport===sport
      return await rack.select(gymModels[model],actor=>{
        const row=keep?active.frame:0
        raster(actor,next,poseKey(row),row,camera.view())
      },()=>{
        const fade=active&&!keep&&!paused?Math.min(blendMs,next.count*1000/next.fps):0
        active=next
        loading=false
        loop.play(next,{inputAt,offsetMs:keep?time*1000:0,blendMs:fade})
        notify()
      })
    }catch(err){
      if(!valid())return false
      error=true;loading=false
      notify()
      return false
    }
  }
  return {
    status,select,pulse:loop.pulse,
    report:()=>({playback:metrics?.report(now()),assets:poses.stats()}),
    show(){
      if(dead||visible)return
      visible=true
      camera.show()
      loop.show()
      if(!active||loading)return select(target.sport,target.model)
      notify()
    },
    hide(){
      if(!visible)return
      ++request;visible=false
      rack.cancel();poses.cancel();loop.hide();camera.hide()
    },
    pause(value=!paused){
      if(dead)return
      paused=!!value
      camera.pause(paused)
      loop.setPaused(paused)
      notify()
    },
    rotate(yaw){camera.rotate(yaw);if(active)loop.invalidate();notify()},
    view(mode){camera.setMode(mode);if(active)loop.invalidate();notify()},
    recenter(){camera.recenter();if(active)loop.invalidate();notify()},
    simulate(q){if(camera.simulate(q)&&active)loop.invalidate()},
    seek(seconds){
      if(!active||!Number.isFinite(seconds)||seconds<0)return
      loop.play(active,{offsetMs:seconds*1000})
      notify()
    },
    dispose(){
      ++request;dead=true;visible=false
      loop.dispose();camera.dispose();rack.dispose();poses.dispose()
      active=null
    }
  }
}
