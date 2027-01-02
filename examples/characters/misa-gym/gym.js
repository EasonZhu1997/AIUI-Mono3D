import {bindDisplay} from '../../../lib/host-capabilities.js'
import {CharacterRack} from '../../../lib/character.js'
import {SceneCamera} from '../../../lib/camera.js'
import {createPlayback} from '../../../lib/playback.js'
import {PlaybackMetrics} from '../../../lib/playback-metrics.js'
import {blendRigidPose} from '../../../lib/rigid-blend.js'
import {studioLines} from './studio.js'
import {gymTracks} from './tracks.js'
import {ropeCycle} from './rope-cache.js'

export const gymSports=Object.freeze(['taichi','boxing','jog','rope'])
export const gymModels=Object.freeze(['original','songfeng','boxing'])
const wardrobe=[1,2,0,0]

function matchesGymInput(saved,values){
  if(saved.length!==values?.length)return false
  for(let i=0;i<saved.length;i++)if(!Object.is(saved[i],values[i]))return false
  return true
}

// A single timeline drives both hosts. Pose identity comes from world
// matrices, never the view, a wall clock or the number of Canvas flushes.
export function createGym(ctx,{meta,read,camera=new SceneCamera(),schedule=createPlayback,startMs=0,
  scene=studioLines(),onChange=()=>{},onSubmit,onError,onView,onHold,layer,capacity=2,host,assets,adaptive=false,hz=adaptive?40:44,
  phaseMs,lowPowerHz,sustainedLoad,performance:policy,surface,canRender,cycleBytes=0,blendMs=100,metrics=new PlaybackMetrics()}={}){
  if(meta.cast.length!==gymModels.length||meta.cast.some((d,i)=>d.id!==gymModels[i])||
    meta.tracks.length!==gymSports.length||meta.tracks.some((d,i)=>d.id!==gymSports[i]))
    throw Error('Gym catalog')
  const initial=layer?{sport:gymSports.indexOf(layer.clip),model:gymModels.indexOf(layer.asset)}:{sport:0,model:1}
  if(initial.sport<0||initial.model<0)throw RangeError('Gym scene')
  const first=meta.tracks[initial.sport]
  if(!Number.isFinite(startMs)||startMs<0||startMs>=first.frames*1000/first.fps)throw RangeError('Gym start')
  const rack=new CharacterRack(meta.cast,d=>read(d.id),{capacity})
  let poses=gymTracks(meta,read,assets)
  const scale=meta.scale
  let lighting=meta.cast[0].light
  if((scale!==1&&scale!==2)||meta.cast.some(d=>d.scale!==scale))throw Error('Gym scale')
  if(!Number.isFinite(blendMs)||blendMs<0)throw RangeError('Transition')
  const width=480*scale,height=352*scale,bytes=width*height*4
  let image=ctx.createImageData(width,height)
  if(image.data.length!==bytes)throw Error('Canvas size')
  const display=bindDisplay(ctx,host)
  let submit=display.capabilities?.flush===false?null:()=>display.submit?.()
  // Only the owner can promise that the canvas survives a draw. A separate
  // promise is required to lend the private Wasm output until put returns.
  const exclusive=surface?.exclusive===true&&display.capabilities?.exclusive!==false
  const retain=exclusive&&surface.retained===true&&display.capabilities?.retained!==false&&schedule===createPlayback
  // An adapter that reads the ImageData after put returns cannot lend
  // the actor heap or receive another frame through the same backing store.
  const delayed=surface?.synchronous===false||display.capabilities?.synchronous===false
  const outstanding=delayed?new WeakSet():null
  const lend=!delayed&&display.allowImageDataView!==false&&(!host?.bindContext||display.capabilities?.imageDataView!==false)
  let View=exclusive&&lend&&surface.synchronous===true?surface.ImageData:null
  let borrowed=null,front=null,joints=null,matrix=null
  const cycle=cycleBytes!==0&&scale===1&&schedule===createPlayback?ropeCycle(cycleBytes):null
  function dirty(){front=borrowed=joints=matrix=null;cycle?.clear()}
  let active=null,target=initial,request=0,visible=false,dead=false
  let session=0,paint=0,visit=0,source,originMs=0
  let retryOnShow=false,release,disposal
  let paused=false,loading=false,error=false,time=0,viewState='fixed'
  function status(){
    return {sport:active?.sport,model:active?.model,target:{...target},loading,error,paused,
      visible,mode:camera.mode,view:camera.state,yaw:camera.yaw,time,frame:active?.frame}
  }
  const notify=()=>{if(!dead&&visible)onChange(status())}
  function raster(actor,clip,pose,row,view,frame){
    const rope=clip.sport===3?row*2*Math.PI/clip.count:-1
    // One immutable room per Gym. Every other render input, including the
    // cord angle and all components of a borrowed camera, must match. Any
    // change goes through the full depth-tested scene, even a tiny turn.
    if(front&&front.actor===actor&&front.sport===clip.sport&&front.lines===scene?.length&&
      front.pixels.byteLength===bytes&&Object.is(front.rope,rope)&&Object.is(front.yaw,view?.yaw)&&
      matchesGymInput(matrix,view.matrix)&&matchesGymInput(joints,pose))return front.pixels
    front=null
    const cache=cycle&&frame&&!frame.from&&camera.mode==='fixed'&&clip.sport===3&&
      clip.count===30&&pose instanceof Float32Array&&pose.length===336
    if(!cache)cycle?.clear()
    let pixels=cache&&cycle.get(actor,view,row,rope,pose)
    if(!pixels){
      pixels=actor.frame(pose,view,{scene,rope,lighting})
      if(cache)cycle.save(actor,view,row,rope,pose,pixels)
    }
    if(retain){
      joints??=new Float32Array(336)
      matrix??=new Float64Array(12)
      joints.set(pose)
      matrix.set(view.matrix)
      front={actor,pixels,sport:clip.sport,lines:scene?.length,rope,yaw:view.yaw}
    }
    return pixels
  }
  function picture(pixels,token){
    if(View){
      // A constructor accepting a scratch pixel might still reject or copy
      // this heap. Recheck the actual view after a switch or a memory rebind.
      try{
        const next=borrowed?.data===pixels?borrowed:new View(pixels,width,height)
        if(next.data===pixels&&next.width===width&&next.height===height&&pixels.byteLength===bytes){
          if(token===paint)borrowed=next
          return next
        }
      }catch{}
      if(token!==paint)return
      View=borrowed=null
    }
    if(!image?.data.byteLength){
      const next=ctx.createImageData(width,height)
      if(token!==paint)return
      image=next
    }
    const buffer=image.data.buffer
    if(image.data.byteLength!==bytes||buffer===pixels.buffer||outstanding?.has(buffer))throw Error('Canvas storage')
    outstanding?.add(buffer)
    image.data.set(pixels)
    const frame=image
    // Take the image out of circulation during reentrant put/flush.
    image=null
    return frame
  }
  function submitted(frame,info){
    // A trial raster, a failed flush or an interrupted callback cannot
    // authorize a skip. Playback owns the successful submission boundary.
    if(front?.pending===frame){
      front.pending=null
      front.committed=true
    }
    onSubmit?.(frame,info)
  }
  function draw(frame){
    if(!active||dead||!visible||canRender?.()===false)return false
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
    const pixels=raster(rack.current,active,pose,frame.row,view,frame)
    const unchanged=front?.committed===true
    if(!unchanged){
      try{
        const data=picture(pixels,token)
        if(token!==paint)return false
        ctx.putImageData(data,0,0)
        if(token!==paint)return false
        submit?.()
        if(token!==paint)return false
        if(!delayed&&data!==borrowed)image=data
        if(front)front.pending=frame
      }catch(err){
        // Preserve the original draw error. Retry through the copying path
        // on the next opportunity, never issue a second upload in this one.
        if(token===paint){dirty();View=null}
        throw err
      }
    }
    const previousTime=time
    active.frame=frame.row
    time=frame.phase*active.count/active.fps
    // A held simulation sample can still advance the web timeline without
    // an upload. The Ink HUD has no time control to refresh on head polls.
    if(view.state!==viewState||unchanged&&previousTime!==time&&camera.mode==='simulate'){
      viewState=view.state
      notify()
    }
    if(onView&&token===paint)onView(view,frame,source)
    return unchanged?{poseKey:pose,unchanged:true}:{poseKey:pose}
  }
  const loop=schedule({host,hz,adaptive,phaseMs,lowPowerHz,sustainedLoad,performance:policy,
    onHold:onHold?frame=>{
      if(!dead&&visible&&active===frame.clip)return onHold(camera.view(),frame,source)
    }:undefined,
    metrics,onSubmit:retain&&(onSubmit==null||typeof onSubmit==='function')?submitted:onSubmit,
    // Equal actor keys can still require a different cord angle.
    onError,draw,continuous:f=>camera.mode==='head'||active?.sport===3&&active.frame!==f?.row})
  const now=()=>loop.now?.()??(host?host.now():performance.now())
  // Only the latest request can reveal a hidden timeline. A cancelled
  // retry may settle before its replacement has loaded the new actor.
  function reveal(){
    if(!visible||!retryOnShow)return
    retryOnShow=false
    loop.show()
  }
  async function select(sport,model=wardrobe[sport]){
    if(dead)return false
    if(!Number.isInteger(sport)||!gymSports[sport]||!Number.isInteger(model)||!gymModels[model])
      throw RangeError('Gym selection')
    const token=++request
    // A load can publish its first frame synchronously, before any clock
    // callback. Let the host retire the visit before publication as well.
    const valid=()=>token===request&&visible&&!dead&&canRender?.()!==false
    try{
      const inputAt=now()
      if(token!==request)return false
      rack.cancel()
      target={sport,model}
      if(!visible)retryOnShow=true
      loading=visible;error=false;notify()
      if(!valid())return false
      const track=meta.tracks[sport]
      // An outfit change needs only the currently displayed track. It
      // remains playable offline after optional caches have been trimmed.
      const keep=active?.sport===sport
      if(keep)poses.cancel()
      const poseKey=await (keep?active.poseKey:poses.select(track))
      if(!valid())return false
      const next={sport,model,poseKey,count:track.frames,fps:track.fps}
      // A first upload can fail after publication but before active.frame
      // exists. A retry of that track still starts at its published origin.
      const start=keep?originMs:!active&&sport===initial.sport&&model===initial.model?startMs:0
      let offsetMs
      const accepted=await rack.select(gymModels[model],actor=>{
        const row=keep&&active.frame!=null?active.frame:Math.floor(start*next.fps/1000+1e-6)%next.count
        const view=camera.view()
        if(valid())raster(actor,next,poseKey(row),row,view)
      },()=>{
        borrowed=null
        active=next
        originMs=offsetMs
        if(onView)source={clip:track.id,visit:++visit,offsetMs,seek:keep||start>0}
        loading=false
      },publish=>{
        const fade=active&&!keep&&!paused?Math.min(blendMs,next.count*1000/next.fps):0
        offsetMs=keep&&active.frame!=null?time*1000:start
        const settings={inputAt,offsetMs,blendMs:fade}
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
      reveal()
      if(valid())notify()
      return accepted&&valid()
    }catch(err){
      if(!valid())return false
      error=true;loading=false
      reveal()
      if(valid())notify()
      return false
    }finally{
      // A cancelled trial can belong to an evicted or unpublished actor.
      if(front&&front.actor!==rack.current)front=null
    }
  }
  return {
    status,select,pulse:loop.pulse,stats:loop.stats,
    // The stopped clock includes time since the last display wake. Keep
    // the actual selection, never an uncommitted request or camera data.
    checkpoint(){
      if(visible||active?.frame==null||schedule!==createPlayback)return null
      const state=loop.stats()
      if(state.stoppedByError||!state.submissions)return null
      const {sport,model,count,fps}=active
      return {sport,model,paused,startMs:(originMs+state.elapsedMs)%(count*1000/fps)}
    },
    // A scene cut retains the actor selected by the application.
    tracks:meta.tracks,
    selectClip:id=>select(gymSports.indexOf(id),target.model),
    report(){
      const runtime=loop.stats?.()
      return {playback:metrics?.report(now(),runtime),assets:poses?.stats()??null,runtime,
        characters:rack.cache.size,...cycle&&{cycle:cycle.stats()}}
    },
    setLowPower:value=>loop.setLowPower?.(value),
    setLighting(mode){
      if(dead||mode===lighting)return false
      if(!Number.isInteger(mode)||mode<0||mode>4095||meta.cast.some(d=>d.light===undefined))
        throw RangeError('Gym lighting')
      lighting=mode
      ++paint
      dirty()
      if(active)loop.invalidate({surfaceLost:true})
      return true
    },
    pressure(){
      if(dead)return
      dirty()
      const token=++request
      cycle?.stop()
      rack.pressure()
      const done=poses.pressure()
      // A transport abort listener may already have chosen the next clip.
      if(token!==request)return done
      // Cancel a pending change without discarding the active frame.
      if(active)target={sport:active.sport,model:active.model}
      loading=false
      if(visible)reveal()
      else retryOnShow=false
      if(token===request)notify()
      return done
    },
    show(){
      if(dead||visible)return
      const owner=++session,token=request
      visible=true
      // show() can arrive inside hide()'s timer cancellation, before
      // the old head-tracking subscription has been retired.
      if(owner>1&&camera.visible)camera.hide()
      if(owner!==session)return false
      camera.show()
      if(owner!==session)return false
      // Retry while the old timeline is still hidden. Showing it first
      // would paint the old clip once, or even against the new wardrobe.
      if(token!==request&&loading){retryOnShow=true;return false}
      if(retryOnShow&&token===request)return select(target.sport,target.model)
      loop.show()
      if(owner!==session||token!==request)return false
      if(!active)return select(target.sport,target.model)
      notify()
    },
    hide(){
      if(!visible)return release
      const owner=++session
      ++request;++paint;visible=false
      dirty()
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
    // Call after an external write, clear, resize or context restoration.
    invalidate(){
      if(dead)return
      dirty()
      if(active)loop.invalidate({surfaceLost:true})
    },
    rotate(yaw){if(dead)return;camera.rotate(yaw);if(active)loop.invalidate();notify()},
    view(mode){if(dead)return;camera.setMode(mode);if(active)loop.invalidate();notify()},
    recenter(){if(dead)return;camera.recenter();if(active)loop.invalidate();notify()},
    simulate(q){if(!dead&&camera.simulate(q)&&active)loop.invalidate()},
    seek(seconds){
      if(!active||!Number.isFinite(seconds)||seconds<0)return
      const offsetMs=seconds*1000
      const publish=()=>{
        originMs=offsetMs
        if(onView)source={clip:gymSports[active.sport],visit:++visit,offsetMs,seek:true}
      }
      if(schedule===createPlayback)loop.play(active,{offsetMs},publish)
      else{publish();loop.play(active,{offsetMs})}
      notify()
    },
    dispose(){
      if(dead)return disposal
      ++request;++session;++paint;dead=true;visible=false
      loading=retryOnShow=false
      dirty()
      loop.dispose();camera.dispose();rack.dispose()
      active=image=ctx=scene=onChange=onView=onHold=onSubmit=submit=View=surface=null
      disposal=poses.dispose()
      poses=null
      return disposal
    }
  }
}
