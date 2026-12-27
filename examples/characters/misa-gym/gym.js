import {bindDisplay} from '../../../lib/host-capabilities.js'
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
  scene=studioLines(),onChange=()=>{},onSubmit,onError,onView,layer,capacity=2,host,assets,adaptive=false,hz=adaptive?40:44,
  phaseMs,lowPowerHz,sustainedLoad,blendMs=100,metrics=new PlaybackMetrics()}={}){
  if(meta.cast.length!==gymModels.length||meta.cast.some((d,i)=>d.id!==gymModels[i])||
    meta.tracks.length!==gymSports.length||meta.tracks.some((d,i)=>d.id!==gymSports[i]))
    throw Error('Gym catalog')
  const initial=layer?{sport:gymSports.indexOf(layer.clip),model:gymModels.indexOf(layer.asset)}:{sport:0,model:1}
  if(initial.sport<0||initial.model<0)throw RangeError('Gym scene')
  const rack=new CharacterRack(meta.cast,d=>read(d.id),{capacity})
  let poses=gymTracks(meta,read,assets)
  const scale=meta.scale
  if((scale!==1&&scale!==2)||meta.cast.some(d=>d.scale!==scale))throw Error('Gym scale')
  if(!Number.isFinite(blendMs)||blendMs<0)throw RangeError('Transition')
  let image=ctx.createImageData(480*scale,352*scale)
  if(image.data.length!==480*352*4*scale*scale)throw Error('Canvas size')
  let submit=bindDisplay(ctx,host).submit
  let active=null,target=initial,request=0,visible=false,dead=false
  let session=0,paint=0
  let retryOnShow=false,release,disposal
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
    const token=++paint,view=camera.view()
    if(token!==paint)return false
    let pose=frame.poseKey
    if(frame.from&&frame.weight<1){
      // Some third-party files omit unused joint bases. In that case cut
      // to the real destination pose instead of blending singular axes.
      try{pose=blendRigidPose(frame.from.poseKey,pose,frame.weight)}catch(e){
        if(!(e instanceof RangeError))throw e
      }
    }
    const target=active
    image.data.set(raster(rack.current,target,pose,frame.row,view))
    if(token!==paint)return false
    ctx.putImageData(image,0,0)
    if(token!==paint)return false
    submit?.()
    if(token!==paint)return false
    active.frame=frame.row
    time=frame.phase*active.count/active.fps
    if(view.state!==viewState){viewState=view.state;notify()}
    if(onView&&token===paint)onView(view,frame)
    return {poseKey:pose}
  }
  const loop=schedule({host,hz,adaptive,phaseMs,lowPowerHz,sustainedLoad,
    metrics,onSubmit,onError,draw,continuous:()=>camera.mode==='head'})
  const now=()=>loop.now?.()??(host?host.now():performance.now())
  async function select(sport,model=wardrobe[sport]){
    if(dead)return false
    if(!Number.isInteger(sport)||!gymSports[sport]||!Number.isInteger(model)||!gymModels[model])
      throw RangeError('Gym selection')
    const token=++request,inputAt=now()
    if(token!==request)return false
    rack.cancel()
    target={sport,model}
    retryOnShow=!visible
    loading=visible;error=false;notify()
    const valid=()=>token===request&&visible&&!dead
    if(!valid())return false
    try{
      const track=meta.tracks[sport]
      // An outfit change needs only the currently displayed track. It
      // remains playable offline after optional caches have been trimmed.
      const keep=active?.sport===sport
      if(keep)poses.cancel()
      const poseKey=await (keep?active.poseKey:poses.select(track))
      if(!valid())return false
      const next={sport,model,poseKey,count:track.frames,fps:track.fps}
      const accepted=await rack.select(gymModels[model],actor=>{
        const row=keep?active.frame??0:0,view=camera.view()
        if(valid())raster(actor,next,poseKey(row),row,view)
      },()=>{
        active=next
        loading=false
      },publish=>{
        const fade=active&&!keep&&!paused?Math.min(blendMs,next.count*1000/next.fps):0
        const settings={inputAt,offsetMs:keep?time*1000:0,blendMs:fade}
        if(schedule!==createPlayback){
          // External adapters keep the original synchronous two-argument API.
          publish()
          loop.play(next,settings)
          return
        }
        loop.play(next,settings,publish,valid)
        // Pausing or changing the view can interrupt cancellation without
        // invalidating the selection. Retry once against the new loop state.
        if(valid()&&active!==next)loop.play(next,settings,publish,valid)
      })
      if(!valid())return false
      loading=false
      notify()
      return accepted&&valid()
    }catch(err){
      if(!valid())return false
      error=true;loading=false
      notify()
      return false
    }
  }
  return {
    status,select,pulse:loop.pulse,stats:loop.stats,
    report(){
      const runtime=loop.stats?.()
      return {playback:metrics?.report(now(),runtime),assets:poses?.stats()??null,runtime,
        characters:rack.cache.size}
    },
    setLowPower:value=>loop.setLowPower?.(value),
    pressure(){
      if(dead)return
      const token=++request
      rack.pressure()
      const done=poses.pressure()
      // A transport abort listener may already have chosen the next clip.
      if(token!==request)return done
      // Cancel a pending change without discarding the active frame.
      if(active)target={sport:active.sport,model:active.model}
      loading=retryOnShow=false
      notify()
      return done
    },
    show(){
      if(dead||visible)return
      const owner=++session,token=request
      visible=true
      camera.show()
      if(owner!==session)return false
      // Retry while the old timeline is still hidden. Showing it first
      // would paint the old clip once, or even against the new wardrobe.
      if(retryOnShow&&token===request){
        return select(target.sport,target.model).then(ok=>{
          if(owner!==session)return false
          const selected=request
          loop.show()
          return ok&&owner===session&&selected===request
        })
      }
      loop.show()
      if(owner!==session||token!==request)return false
      if(!active)return select(target.sport,target.model)
      notify()
    },
    hide(){
      if(!visible)return release
      const owner=++session
      ++request;++paint;visible=false
      retryOnShow=loading
      loading=false
      loop.hide()
      if(owner!==session)return disposal
      camera.hide()
      if(owner!==session)return disposal
      rack.pressure()
      const done=poses.pressure()
      if(owner===session)release=done
      return done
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
      if(dead)return disposal
      ++request;++session;++paint;dead=true;visible=false
      loading=retryOnShow=false
      loop.dispose();camera.dispose();rack.dispose()
      active=image=ctx=scene=onChange=onView=submit=null
      disposal=poses.dispose()
      poses=null
      return disposal
    }
  }
}
