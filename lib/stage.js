// Optional entry. No Stage dependencies are imported by the original player.
import {CharacterRack} from './character.js'
import {SceneCamera} from './camera.js'
import {createPlayback} from './playback.js'
import {createPowerHints} from './playback-power.js'
import {PlaybackMetrics} from './playback-metrics.js'
import {bindHostEvents,probeTiming} from './host-capabilities.js'
import {gymTracks} from '../examples/characters/misa-gym/tracks.js'
import {defineStage} from './stage-data.js'
import {sceneMarkers} from './markers.js'
import {stageSurface} from './stage-surface.js'
import {stagePlugins} from './stage-plugins.js'
import {stageInput,stageKeyUp,createStageInput} from './stage-input.js'

export {defineStage,defineStage as defineScene,createStage as createMono3DPlayer,createStageInput,stageKeyUp}

// Both the rack and the Gym track reader have a single selection cursor.
// Resolve each distinct, declared asset once, before publishing any layer.
function stageLibrary(data,meta,read,scale=1,inspectStill=false){
  const models=new Set(data.layers.map(l=>l.asset))
  const clips=new Set([...data.layers,...data.triggers].map(l=>l.clip))
  if(typeof read!=='function'||meta?.scale!==scale||
     !Array.isArray(meta.cast)||!Array.isArray(meta.tracks)||
     [...models].some(id=>!meta.cast.some(d=>d.id===id&&d.scale===scale))||
     [...clips].some(id=>!meta.tracks.some(t=>t.id===id)))throw RangeError('Stage catalog')
  return function open(){
    const rack=new CharacterRack(meta.cast,d=>read(d.id),{capacity:models.size})
    const poses=gymTracks(meta,read),tracks=new Map()
    let closed=false,cancel,loading
    const cancelled=new Promise(resolve=>{cancel=resolve})
    return {
      actors:rack.cache,tracks,revision:0,
      prepare(){return loading??=Promise.race([this.load(),cancelled])},
      async load(){
        for(const id of models)if(closed||!await rack.select(id))return
        for(const id of clips){
          const track=meta.tracks.find(t=>t.id===id)
          const sample=await poses.select(track)
          if(closed)return
          const t={id,sample,fps:track.fps,count:track.frames}
          if(inspectStill)t.still=singlePose(t)
          tracks.set(id,t)
        }
      },
      pressure(){
        ++this.revision
        for(const t of tracks.values())if(t.cold){t.sample=t.cold;t.cold=null}
        return poses.pressure()
      },
      dispose(){
        closed=true
        cancel()
        rack.dispose()
        tracks.clear()
        return poses.dispose()
      }
    }
  }
}

// Packed clips have at least two rows. Prove that every matrix is identical
// once at load time. Never infer rest from a short hold, a fixed camera or
// a pair of equal rows. The rope has its own phase; Tai Chi is streamed.
function singlePose({id,sample,count}){
  if(id==='rope'||id==='taichi')return false
  const first=sample(0)
  for(let row=1;row<count;row++){
    const next=sample(row)
    for(let i=0;i<first.length;i++)if(!Object.is(first[i],next[i]))return false
  }
  return true
}

export function createStage(ctx,{scene,meta,read,host,events,sensor,playback={},backgroundLines:lines,quality,splitCopy,
                                plugins=[],markers,onError,onConfirm,onBack}={}){
  const data=defineStage(scene)
  // The editor's studio is trusted application data, never a JSON field.
  if(lines!=null&&(data.layers.length!==1||!(lines instanceof Float32Array)||
     lines.length%7||lines.length>380*7||!lines.every(Number.isFinite)))throw RangeError('Stage lines')
  if(!Array.isArray(plugins)||plugins.some(p=>!p||typeof p!=='object'))throw TypeError('Stage plugins')
  if(data.markers){
    if(markers)throw RangeError('Duplicate stage marker sources')
    markers=sceneMarkers(data,meta.tracks)
  }
  const markerActions=data.triggers.some(t=>t.marker)
  if(markers){
    if(typeof markers.eventsBetween!=='function'||!markers.tracks)throw TypeError('Stage markers')
    for(const [id,m] of Object.entries(markers.tracks)){
      const t=meta.tracks.find(t=>t.id===id)
      if(!t||m.count!==t.frames||m.fps!==t.fps)throw RangeError('Stage marker track')
    }
  }
  const displayHost=host
  host??=probeTiming()
  const {hz,phaseMs,adaptive,lowPowerHz,profile,sustainedLoad,performance:policy,onDemand=profile?.onDemand}=playback
  const maySleep=onDemand&&data.camera.mode!=='head'&&
    !(data.camera.mode==='simulate'&&(data.hotspots.length||data.triggers.some(t=>t.axis)))
  // Legacy head pages use each submission to update onFrame clocks, even
  // with onDemand. Let only an explicit opt-in suppress those callbacks.
  // `shown` keeps identifiers only, never a track, pose or pixel buffer.
  const {holdStill:requested=profile?.holdStill}=playback
  const holdStill=requested===true&&onDemand===true&&data.camera.mode==='head'
  let shown=null,held=0
  let open=stageLibrary(data,meta,read,quality?.profile.scale,maySleep||holdStill)
  let surface=stageSurface(ctx,data,quality?.resolve,displayHost,splitCopy)
  const camera=new SceneCamera({clock:()=>host.now(),simulation:data.camera.mode==='simulate',sensor})
  camera.rotate(data.camera.yaw)
  camera.setMode(data.camera.mode)
  let visible=false,dead=false,pending=null,library=null,unbind,epoch=0,draws=0
  // A layer cut can cancel observers without cancelling an in-flight show.
  // Only loading, visibility and disposal replace the surface owner.
  let submittedView,clockTrack,saved,session=0
  let rasterizing=false,redrawSession=null
  let metrics=plugins.length?new PlaybackMetrics():null
  let input=data.hotspots.length||data.triggers.length||onBack?
    stageInput(data,camera,{select,event:e=>hooks?.event(e),version:()=>epoch,onConfirm,onBack}):null
  const notify=metrics||input?submitted:undefined
  function ticking(p){return !p.track.still||(metrics||markerActions)&&markers?.tracks[p.track.id]}
  function continuous(frame){
    if(surface.plans.some(ticking))return true
    // This private scheduler sample represents one held pose. Keep the
    // underlying timeline intact: moving layers need its original phase
    // and deadlines even when a different layer is perfectly still.
    frame.clip={fps:frame.clip.fps,count:1}
    frame.row=0
    return false
  }
  const loop=createPlayback({host,hz,phaseMs,adaptive,lowPowerHz,profile,sustainedLoad,onDemand,performance:policy,
    continuous:maySleep?continuous:true,
    draw:metrics?observedDraw:draw,onSubmit:quality?frame=>{
      const token=epoch
      quality.submitted(frame)
      if(token===epoch)notify?.(frame)
    }:notify,
    metrics,onError})
  const power=createPowerHints(quality?value=>{
    if(dead)return
    quality.power(value)
    loop.setLowPower(value)
    // Only a speculative job may be retired. A show() can already be
    // awaiting the same job and must still publish its foreground scene.
    if(value&&!visible&&pending)hide()?.catch?.(error=>{
      if(!dead)try{onError?.(error,{phase:'prepare',fatal:false})}catch{}
    })
  }:loop.setLowPower)
  loop.hide()
  let hooks=metrics&&stagePlugins(plugins,{scene:data,stats,metrics:()=>metrics?.report(loop.now(),stats())??null,
    version:()=>epoch,onError})

  // Compute actual multi-actor pose identity only for an enabled observer.
  // PlaybackMetrics holds the first and last submitted keys. A third slot
  // suffices even if the host replaces a draw before its metrics are committed.
  function spare(key){return key!==metrics.initial&&key!==metrics.prev}
  function observedDraw(frame){
    // A held frame is not a submission: pass it through untouched.
    const result=draw(frame)
    if(result===false||result?.unchanged===true)return result
    const plans=surface.plans
    // A quality stage releases its motion library on hide. A single borrowed
    // row would keep the entire backing track alive through the metrics.
    if(plans.length===1&&!quality)return {poseKey:plans[0].pose}
    const keys=surface.keys??=[]
    let key=keys.find(spare)
    if(!key)keys.push(key=new Float32Array(336*plans.length))
    for(let i=0;i<plans.length;i++)key.set(plans[i].pose,336*i)
    return {poseKey:key}
  }
  function submitted(frame){
    if(hooks?.busy)return
    const token=epoch,{elapsedMs}=frame
    hooks?.frame({elapsedMs,layers:publicLayers(),camera:{...submittedView,matrix:[...submittedView.matrix]}})
    if(markers&&(hooks||markerActions)&&epoch===token)publishMarkers(token,elapsedMs)
    if(input&&epoch===token)input.update(elapsedMs,submittedView)
  }
  function drain(p,token){
    // A handler can pause or hide on the first of two simultaneous marks.
    // Resume the iterator on the next submission unless the layer was cut.
    for(let next;!(next=p.remaining.next()).done;){
      const {id,row,timeMs,cycle,atMs}=next.value
      const mark={type:'marker',layer:p.layer.id,clip:p.track.id,id,row,timeMs,cycle,atMs}
      hooks?.event(mark)
      if(markerActions&&epoch===token)input?.marker(mark)
      if(epoch!==token)return false
    }
    p.remaining=null
    return true
  }
  function publishMarkers(token,elapsedMs){
    // Unwrapped source time, including skipped rows. Each successful frame
    // owns (last, now], and a cut includes row zero of the new action.
    try{
      for(const p of surface.plans){
        const track=markers.tracks[p.track.id]
        if(!track)continue
        if(p.remaining&&!drain(p,token))return
        const after=p.after??null,through=Math.max(after??0,elapsedMs-p.start)
        p.after=through
        p.remaining=markers.eventsBetween(track,after,through)[Symbol.iterator]()
        if(!drain(p,token))return
      }
    }catch(error){
      markers=null
      try{onError?.(error,{phase:'markers',fatal:false})}catch{}
    }
  }

  function draw(frame){
    // A cut can arrive inside a native actor callback. The character still
    // owns both planes until frame() returns. Keep only the latest request
    // and restart the entire surface once the character releases its guard.
    if(rasterizing){redrawSession=session;return false}
    const token=epoch,lease=library.revision,view=camera.view()
    if(token!==epoch||!visible)return false
    if(holdStill&&shown&&shown.epoch===epoch&&shown.lease===lease&&shown.matrix===view.matrix&&
       shown.yaw===view.yaw&&shown.state===view.state&&shown.calibration===view.calibration&&
       !surface.plans.some(ticking)&&surface.plans.every((p,i)=>p.track.id===shown.tracks[i])){
      // The screen still shows this matrix. Feed dwell and hotspots the
      // current reading, with its own timestamp, exactly once for this tick.
      // A confirmation may cut, hide or dispose synchronously.
      input?.update(frame.elapsedMs,view)
      if(token!==epoch||!visible)return false
      held++
      return {unchanged:true}
    }
    shown=null
    surface.begin?.()
    for(const p of surface.plans){
      const {track,actor,layer,previous}=p
      p.row=Math.floor((frame.elapsedMs-p.start)*track.fps/1000+1e-6)%track.count
      p.view.matrix=view.matrix
      p.view.yaw=view.yaw+layer.transform.yaw%360
      // Only exactly identical projected poses can share an output. Consume
      // the borrowed bytes before another pose overwrites this actor's memory.
      if(previous&&lease===library.revision&&previous.bytes.byteLength&&
         previous.actor===actor&&previous.track===track&&previous.row===p.row&&
         previous.view.matrix===view.matrix&&previous.view.yaw===p.view.yaw){
        p.pose=previous.pose
        p.bytes=previous.bytes
      }else{
        p.options.rope=track.id==='rope'?p.row*2*Math.PI/track.count:-1
        p.pose=track.sample(p.row)
        rasterizing=true
        try{
          p.bytes=actor.frame(p.pose,p.view,p.options)
          draws++
        }finally{
          rasterizing=false
          if(redrawSession!==null){
            const owner=redrawSession
            redrawSession=null
            if(owner===session&&visible&&!dead&&library)loop.invalidate()
          }
        }
        if(token!==epoch)return false
      }
      p.paint(p.bytes)
    }
    surface.put()
    if(token!==epoch)return false
    surface.submit?.()
    if(token!==epoch)return false
    submittedView=view
    // Only a frame without moving layers can be held, so only it is recorded.
    if(holdStill&&!surface.plans.some(ticking))shown={epoch,lease,matrix:view.matrix,yaw:view.yaw,
      state:view.state,calibration:view.calibration,tracks:surface.plans.map(p=>p.track.id)}
  }

  async function prepare(){
    if(dead||visible||pending||!quality.profile.warm||!loop.canWarm)return false
    const owner=++session,start=quality.now()
    if(owner!==session||!loop.canWarm)return false
    const job=pending=open()
    try{
      await job.prepare()
      if(pending!==job)return false
      if(!visible)quality.prime(job,data,start)
      if(pending!==job)return false
      const end=quality.now()
      if(pending!==job)return false
      job.ready=true
      quality.prepared(start,end)
      return true
    }catch(error){
      if(pending!==job||visible)return false
      pending=null
      await job.dispose()
      try{onError?.(error,{phase:'prepare',fatal:false})}catch{}
      return false
    }
  }
  async function show(){
    if(dead||visible)return false
    const owner=++session,start=quality?.now()
    if(owner!==session)return false
    quality?.start(pending?.ready,start)
    visible=true
    ++epoch
    if(camera.visible)camera.recenter()
    else camera.show()
    if(owner!==session)return false
    if(!library){
      let next
      try{
        next=pending??=open()
        // Do not retain a waiting show() when an application reader ignores cancellation.
        await next.prepare()
        if(pending!==next)return false
        // bindContext and createImageData may synchronously hide or replace
        // this owner. Keep the old layer cursors until allocation succeeds.
        const target=surface??stageSurface(ctx,data,quality.resolve,displayHost,splitCopy)
        if(pending!==next)return false
        pending=null
        library=next
        surface=target
        // Only this actor's next draw can overwrite its Wasm output. Link
        // its most recent layer once in paint order, never across frames.
        const prior=surface.plans.length>next.actors.size?new Map():null
        for(const [i,p] of surface.plans.entries()){
          const held=saved?.[i]
          p.actor=next.actors.get(p.layer.asset)
          if(prior){
            p.previous=prior.get(p.actor)
            prior.set(p.actor,p)
          }
          p.track=next.tracks.get(held?.clip??p.layer.clip)
          p.view={}
          p.options={scene:lines}
          p.start=held?.start??0
          p.after=held?.after
          p.remaining=held?.remaining
        }
        saved=null
        if(!clockTrack){
          const {fps,count}=surface.plans[0].track
          clockTrack={fps,count}
          loop.play(clockTrack)
        }else if(loop.stats().stoppedByError)loop.play(clockTrack,{preserveTime:true})
      }catch(error){
        if(owner!==session||next&&next!==pending&&next!==library)return false
        hide()
        try{onError?.(error,{phase:'load',fatal:true})}catch{}
        return false
      }
    }else if(loop.stats().stoppedByError)loop.play(clockTrack,{preserveTime:true})
    if(owner!==session)return false
    hooks?.event({type:'show'})
    if(owner!==session)return false
    loop.show()
    return owner===session
  }
  function hide(){
    const owner=++session
    if(!visible){
      const job=pending
      pending=null
      if(quality)surface=null
      return job?.dispose()
    }
    ++epoch
    visible=false
    shown=null
    let job=pending
    pending=null
    if(quality){
      // Retain only source cursors. The surface and blitters borrow Wasm
      // buffers too, so clearing the rack alone would not reclaim them.
      if(library&&surface)saved=surface.plans.map(({track,start,after,remaining})=>({clip:track.id,start,after,remaining}))
      job=library??job
      library=surface=null
    }
    // Detach the old resources before cancelling handles. The host can
    // call show() from clearTimeout and own the replacement immediately.
    input?.reset()
    loop.hide()
    if(!visible)camera.hide()
    if(!dead&&owner===session)hooks?.event({type:'hide'})
    return job?.dispose()
  }
  function pressure(){
    shown=null
    if(pending)return hide()
    if(!visible){
      ++session
      if(quality)surface=null
    }
    hooks?.event({type:'pressure'})
    return library?.pressure()
  }
  function select(id,clip,source='select'){
    if(!visible||!library)return false
    const p=surface.plans.find(p=>p.layer.id===id),track=library.tracks.get(clip)
    if(!p||!track)return false
    const before=epoch,start=loop.elapsedMs
    if(before!==epoch)return false
    const token=++epoch
    p.track=track
    p.start=start
    p.after=p.remaining=null
    hooks?.event({type:'select',layer:id,clip,source})
    if(token===epoch)loop.invalidate()
    return true
  }
  function seek(id,row){
    if(!visible||!library)return false
    const p=surface.plans.find(p=>p.layer.id===id)
    if(!p)return false
    if(!Number.isInteger(row)||row<0||row>=p.track.count)throw RangeError('Source row')
    const before=epoch,start=loop.elapsedMs
    if(before!==epoch)return false
    ++epoch
    p.after=row*1000/p.track.fps
    p.start=start-p.after
    p.remaining=null
    loop.invalidate()
    return true
  }
  function setPaused(value){
    if(dead||camera.paused===!!value)return
    ++epoch
    camera.pause(!!value)
    input?.reset()
    loop.setPaused(value)
    hooks?.event({type:'pause',paused:camera.paused})
  }
  function recenter(){
    if(dead)return
    ++epoch
    camera.recenter()
    input?.reset()
    loop.invalidate()
    hooks?.event({type:'recenter'})
  }
  function simulate(q){
    if(!visible||!camera.simulate(q))return false
    ++epoch
    loop.invalidate()
    return true
  }
  function publicLayers(){
    return surface.plans.map(p=>({id:p.layer.id,asset:p.layer.asset,clip:p.track.id,row:p.row}))
  }
  function stats(){
    const s={...loop.stats(),...(events&&{powerHints:power.stats()}),actors:library?.actors.size??0,renderCalls:draws,
      ...(holdStill&&{heldFrames:held}),
      loading:!!pending&&!pending.ready,calibration:camera.calibration,view:camera.state,
      layers:library?publicLayers():[]}
    if(quality)s.quality=quality.stats(s,surface,library??pending)
    return s
  }
  function dispose(){
    if(dead)return
    dead=true
    const closing=hide()
    unbind?.()
    loop.dispose()
    camera.dispose()
    input?.dispose()
    hooks?.dispose()
    const active=library
    library=surface=ctx=unbind=open=hooks=markers=metrics=input=onError=saved=lines=shown=null
    return active?.dispose()??closing
  }
  function dispatch(type,value){
    if(!visible||!library||!input)return false
    return input.dispatch(type,value)
  }
  const setLowPower=power.setLowPower
  if(events)unbind=bindHostEvents(events,{
    onFocusChange:value=>camera.setFocused(value),
    onVisibilityChange:visible=>visible?show():hide(),
    onMemoryWarning:pressure,onLowPower:power.onLowPower,onThermal:power.onThermal
  })
  return {show,hide,dispose,pressure,...quality&&{prepare},
    ...quality?.resourceStats&&{resourceStats:()=>quality.resourceStats(surface,library??pending,dead)},
    select:(id,clip)=>select(id,clip),seek,stats,setPaused,setLowPower,recenter,simulate,dispatch,
    onKeyUp:event=>stageKeyUp(dispatch,event),setPointing:value=>input?.setPointing(value),
    get focus(){return input?.focus??null},get dwellProgress(){return input?.dwellProgress??0}}
}
