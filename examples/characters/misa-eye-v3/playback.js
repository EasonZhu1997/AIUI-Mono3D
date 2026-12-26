import {createPlayback} from '../../../lib/playback.js'
import {createPowerHints} from '../../../lib/playback-power.js'
import {bindHostEvents,probeContext,submitContext} from '../../../lib/host-capabilities.js'
import {RasterCache} from '../../../lib/raster-cache.js'
import {blendRigidPose} from '../../../lib/rigid-blend.js'
import {DirectMisa,EyeRaster} from '../misa-360/direct.js'
import {Misa360,duration360,motions360} from '../misa-360/misa.js'

// A stock kernel is optional and used only between poses. R2/B visibility
// masks are row-specific and must never be applied to interpolated joints.
// Borrow one row of a separate, private stock instance just for render().
function mixer(wasm,{onSubmit,onError,metrics},current){
  if(wasm.present)throw Error('Use an independent stock eye-v3 kernel for blending')
  const actor=new Misa360(wasm)
  let row=new Int16Array(wasm.memory.buffer,wasm.pose(0),324)
  function track(){
    if(row.buffer!==wasm.memory.buffer)row=new Int16Array(wasm.memory.buffer,wasm.pose(0),324)
    return row
  }
  const saved=row.slice(),a=new Float32Array(324),b=a.slice(),out=a.slice(),work=new Float64Array(14)
  // An observer can retain a key (including frame.from.poseKey) indefinitely.
  // Otherwise only the fade origin and the last committed pose can be live.
  const privateKeys=onSubmit==null&&onError==null&&metrics==null
  const keys=privateKeys?[]:null
  let committed=null,active=null,picture=null
  // At weight zero the source actor drew a raw row, but the scheduler's
  // clip already names the destination. Keep its address for a second cut
  // after memory.grow() detaches that view, without changing the public key.
  let rawKey=null,rawSource=null
  function remember(key,source){rawKey=key;rawSource=source}
  function commit(frame,result){
    committed=result.poseKey
    if(frame.from&&!frame.from.mixed&&frame.weight===0)remember(committed,frame.from)
  }
  function writable(prior){
    if(!keys||active)return new Int16Array(324)
    for(let i=0;i<keys.length;i++){
      const key=keys[i]
      if(key!==prior&&key!==committed)return key
    }
    const key=new Int16Array(324)
    keys.push(key)
    return key
  }
  function paint(ctx,frame,yaw,pitch,zoom,token){
    if(!picture){
      const image=ctx.createImageData(actor.width,actor.height)
      if(!current(token))return
      picture=image
    }
    const {from,weight}=frame
    // A manual cut may have captured the last pose before memory.grow().
    const origin=rawSource&&from.poseKey===rawKey?rawSource:from
    const prior=from.poseKey?.length?from.poseKey:origin.clip.poseKey(origin.row)
    const poseKey=frame.poseKey?.length?frame.poseKey:frame.clip.poseKey(frame.row)
    for(let i=0;i<a.length;i++){
      const scale=i%4===3?10000:30000
      a[i]=prior[i]/scale
      b[i]=poseKey[i]/scale
    }
    blendRigidPose(a,b,weight,out,work)
    // A reentrant render must also preserve its caller's borrowed row.
    const outer=active,key=writable(prior)
    active=key
    let pixels
    try{
      const target=track()
      for(let i=0;i<a.length;i++)target[i]=key[i]=Math.round(out[i]*(i%4===3?10000:30000))
      pixels=actor.frame(0,0,yaw,pitch,zoom)
    }finally{
      active=outer
      track().set(outer??saved)
    }
    // Restore before calling host code, even when upload or flush fails.
    if(!current(token))return
    picture.data.set(pixels)
    if(current(token))ctx.putImageData(picture,0,0)
    return key
  }
  // Only playback knows whether the upload, flush and clock all succeeded.
  return {paint,remember:privateKeys?null:remember,onSubmit:privateKeys?commit:onSubmit}
}

function camera(yaw,pitch,zoom,turn){
  if(![yaw,pitch,zoom,turn].every(Number.isFinite)||zoom<=0||zoom>4)
    throw RangeError('Invalid camera')
}

// Dedicated 480 x 352 Canvas. Pass r2.wasm exports as the control, or
// explicitly pass b.wasm for the experimental renderer. No asset loading.
export function createEyePlayback(ctx,wasm,{yaw=0,pitch=0,zoom=.95,turn=0,blendWasm,
                                             reuse=false,liveOnly=false,turnStrips=false,surface,events,...options}={}){
  camera(yaw,pitch,zoom,turn)
  if(typeof turnStrips!=='boolean')throw RangeError('Invalid turn strip mode')
  if(blendWasm?.memory===wasm.memory)throw Error('Do not share mixer memory with the source')
  let actor=wasm.present?new DirectMisa(wasm):new Misa360(wasm)
  if(turnStrips&&wasm.present)actor.configure({turnStrips})
  let mix=blendWasm?mixer(blendWasm,options,t=>!disposed&&generation===t):null,selected=null
  const cache=reuse&&!liveOnly&&wasm.present?new RasterCache(reuse===true?{}:reuse):null
  // The application must guarantee exclusive ownership of both planes and
  // the canvas. Never infer persistence or synchronous reads from a global.
  const exclusive=surface?.exclusive===true
  const eye=cache?new EyeRaster(ctx,wasm,cache,{
    retained:exclusive&&surface.retained===true,
    ImageData:exclusive&&surface.synchronous===true&&probeContext(ctx,surface).imageDataView
      ?surface.ImageData:null
  }):null
  if(wasm.present)actor.liveOnly=!!cache||liveOnly===true
  let eligible=false,attempts=0,benefits=0,writer=null,generation=0,disposed=false
  const keyViews=[]
  function clip(value){
    const spec=typeof value==='number'?{id:value}:value
    const {id}=spec
    if(!Number.isInteger(id)||id<0||id>=motions360.length)throw RangeError('Invalid Misa motion')
    if(spec.yaw!=null&&!Number.isFinite(spec.yaw))throw RangeError('Invalid segment yaw')
    return {...spec,count:duration360(id)*60,fps:60,poseKey(row){
      const k=id*150+row
      if(keyViews[k]?.buffer!==wasm.memory.buffer)
        keyViews[k]=new Int16Array(wasm.memory.buffer,wasm.pose(k),324)
      return keyViews[k]
    }}
  }
  const angle=ms=>yaw+ms*turn/1000
  const moving=f=>turn!==0&&f.clip.yaw==null
  function invalidate(){
    generation++
    eye?.invalidate()
    actor?.invalidate()
    writer=null
  }
  function paint(frame,a,token){
    const raster=eligible&&!cache.blocked&&!frame.from&&!moving(frame)
    const blending=mix&&frame.from&&(frame.weight>0||frame.from.mixed)
    const next=raster?'raster':blending?'blend':'actor'
    if(writer!==next){
      // Both the packed direct path and the retained path track what the
      // previous writer left on the surface, even with an empty cache.
      if(writer==='raster')eye.invalidate()
      if(writer==='actor')actor.invalidate()
      writer=next
    }
    if(raster){
      const result=eye.draw(frame,a,pitch,zoom)
      if(token!==generation)return false
      attempts++
      if(result.hit&&!result.warmed)benefits++
      // Let at least two cuts pass before declining an unproductive
      // playlist. A speculative raster doesn't count as work saved.
      if(frame.serial>=2&&attempts>=96&&benefits*10<attempts){
        eligible=false
        eye.invalidate()
        writer=null
      }
      return result
    }
    if(blending)return {poseKey:mix.paint(ctx,frame,a,pitch,zoom,token)}
    const target=mix&&frame.from?frame.from:frame
    if(wasm.present)actor.paint(ctx,target.clip.id,target.row/60,a,pitch,zoom)
    else{
      // Stock owns one full upload image, released by actor.invalidate().
      // A host callback can replace playback even before rasterization.
      if(!actor.pic){
        const pic=ctx.createImageData(actor.width,actor.height)
        if(token!==generation)return false
        actor.pic=pic
      }
      const pixels=actor.frame(target.clip.id,target.row/60,a,pitch,zoom)
      if(token!==generation)return false
      actor.pic.data.set(pixels)
      if(token!==generation)return false
      ctx.putImageData(actor.pic,0,0)
    }
    if(token!==generation)return false
    const poseKey=target.poseKey?.length?target.poseKey:target.clip.poseKey(target.row)
    if(target!==frame)mix.remember?.(poseKey,target)
    return {hit:wasm.present?actor.recalled:undefined,poseKey}
  }
  function draw(frame){
    const a=frame.clip.yaw??angle(frame.elapsedMs),token=generation
    frame.yaw=a;frame.pitch=pitch;frame.zoom=zoom
    try{
      const result=paint(frame,a,token)
      if(token!==generation)return false
      if(!result.unchanged)submitContext(ctx)
      return result
    }catch(error){
      // Even a successful putImageData is uncommitted after a failed flush.
      if(token===generation)invalidate()
      throw error
    }
  }
  function warm(frame){
    if(writer!=='raster'||!eligible||cache.blocked||cache.warmBlocked||moving(frame))return false
    const before=cache.warmFailures
    const ok=eye.warm(frame,frame.clip.yaw??angle(frame.elapsedMs),pitch,zoom)
    // Cache.warm returns false for both an ordinary skip and a failed job.
    // Forward only the latter through the scheduler's speculative error path.
    if(cache.warmFailures!==before)throw Error(cache.lastError)
    return ok
  }
  const player=createPlayback({...options,continuous:moving,draw,onSubmit:mix?.onSubmit??options.onSubmit,
    onReset(){
      invalidate()
      attempts=benefits=0
      options.onReset?.()
    },
    warm:eye?warm:options.warm
  })
  function play(source,settings){
    if(disposed)return
    const token=generation
    const clips=Array.isArray(source)?source.map(clip):clip(source)
    if(token!==generation)return
    // tools/eye-blend.test.mjs guards the disjoint pose sets across ids.
    // For sub-cycle segments, look for recurrence only within RasterCache's
    // two-cut history. Duplicates within one clip can still be skipped here.
    const nextEligible=!!cache&&cache.limit>0&&(!Array.isArray(clips)||clips.some((c,i)=>
      (c.durationMs??Infinity)>=duration360(c.id)*1000||
      c.id===clips[(i+1)%clips.length].id||c.id===clips[(i+2)%clips.length].id))
    const nextYaw=settings?.preserveTime?yaw:angle(player.elapsedMs)
    if(token!==generation)return
    player.play(clips,settings,()=>{
      eligible=nextEligible
      yaw=nextYaw
      selected=typeof source==='number'?source:null
    })
  }
  let unbind
  const power=createPowerHints(player.setLowPower)
  const controller={
    play,
    // Repeated focus or state notifications must not pin row zero.
    select(id,settings){
      if(disposed||(selected===id&&!player.stats().stoppedByError))return false
      play(id,settings)
      return true
    },
    setView(view){
      if(disposed)return
      const elapsed=player.elapsedMs
      const {yaw:a=angle(elapsed),pitch:b=pitch,zoom:z=zoom,turn:s=turn}=view
      camera(a,b,z,s)
      yaw=a-elapsed*s/1000
      turn=s;pitch=b;zoom=z
      player.invalidate()
    },
    get elapsedMs(){return player.elapsedMs},
    get hz(){return player.hz},
    get cacheBytes(){return (cache?.bytes??0)+(actor?.used??0)},
    get cacheStats(){return cache?.stats()??null},
    stats(){
      return {...player.stats(),...(events&&{powerHints:power.stats()}),writer,eligible,cache:cache?.stats()??actor?.stats?.()??null,
        raster:eye?{submits:eye.submits,skips:eye.skips,uploadBytes:eye.uploadBytes,
          retained:eye.retained,shared:!!eye.ImageData}:null}
    },
    pressure(){
      if(disposed)return
      invalidate()
      cache?.pressure()
      actor.pressure?.()
    },
    resume(){
      if(disposed)return false
      if(cache){
        if(!cache.blocked&&!cache.warmBlocked)return false
        if(!cache.resume())return false
      }else if(!actor.blocked)return false
      actor.resume?.()
      player.invalidate({surfaceLost:true})
      return true
    },
    get canBlend(){return !!mix},
    now:player.now,pulse:player.pulse,setPaused:player.setPaused,setLowPower:power.setLowPower,
    show:player.show,invalidate:player.invalidate,hide:player.hide,
    dispose(){
      if(disposed)return
      disposed=true
      unbind?.()
      player.dispose()
      eye?.dispose()
      actor.dispose?.()
      keyViews.length=0
      actor=mix=ctx=wasm=blendWasm=surface=options=null
    }
  }
  if(events)unbind=bindHostEvents(events,{
    onMemoryWarning:controller.pressure,
    onVisibilityChange:visible=>visible?player.show():player.hide(),
    onLowPower:power.onLowPower,onThermal:power.onThermal
  })
  return controller
}
