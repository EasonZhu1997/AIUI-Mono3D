import {bindFrame} from '../../../lib/host-submit.js'
import {createPlayback} from '../../../lib/playback.js'
import {createPowerHints} from '../../../lib/playback-power.js'
import {bindHostEvents,imageViewConstructor,probeRuntime022} from '../../../lib/host-capabilities.js'
import {RasterCache} from '../../../lib/raster-cache.js'
import {blendRigidPose} from '../../../lib/rigid-blend.js'
import {DirectMisa,EyeRaster} from '../misa-360/direct.js'
import {Misa360,duration360,motions360,misaPose,misaLayout} from '../misa-360/misa.js'

// Optional: upload straight from Wasm memory. Needs the page's own claim of
// an exclusive canvas, a 0.22 host and an ImageData that still aliases its
// source; otherwise null and the copy path stays. Re-checked on every upload.
export function borrowSurface({exclusive=false,scope=globalThis}={}){
  if(exclusive!==true)return null
  const match=/^(\d+)\.(\d+)/.exec(probeRuntime022(scope).ink??'')
  if(!match||+match[1]===0&&+match[2]<22)return null
  const ImageData=imageViewConstructor(scope)
  return ImageData?{exclusive:true,synchronous:true,ImageData}:null
}

// Only a caller that owns the planes and guarantees consumption before put
// returns can lend them. A successful one-pixel probe is insufficient: the
// host may reject Wasm memory, copy the view, detach it, or replace playback.
function liveView(ctx,ImageData,current){
  if(!ImageData)return null
  let image=null
  return {
    get active(){return !!ImageData},
    reset(){image=null},
    put(pixels,w,h,x,y,token){
      try{
        const next=image?.data===pixels?image:new ImageData(pixels,w,h)
        if(!current(token))return true
        if(next.data===pixels&&pixels.byteLength===w*h*4&&
           (next.width??next.w??w)===w&&(next.height??next.h??h)===h){
          if(!current(token))return true
          ctx.putImageData(next,x,y)
          if(current(token))image=pixels.byteLength?next:null
          return true
        }
      }catch(error){if(!current(token))throw error}
      if(!current(token))return true
      ImageData=image=null
      return false
    }
  }
}

// Stock and mixer share an upload contract but own different heaps. Keep
// native allocation before render on the ordinary path, including reentry.
function fullUpload(ctx,actor,shared,delayed,current){
  function prepare(token){
    if(!shared?.active&&(!actor.pic||actor.pic.data.byteLength===0)){
      const pic=ctx.createImageData(actor.width,actor.height)
      if(!current(token))return false
      actor.pic=pic
    }
    return true
  }
  function put(pixels,token){
    const {width,height,wasm}=actor
    if(shared?.active&&shared.put(pixels,width,height,0,0,token))return
    if(!prepare(token))return
    // A failing native constructor or submission can renew a fixed heap.
    if(pixels.buffer!==wasm.memory.buffer||!pixels.byteLength)
      pixels=new Uint8ClampedArray(wasm.memory.buffer,misaLayout.rgba,width*height*4)
    const pic=actor.pic
    pic.data.set(pixels)
    if(!current(token))return
    ctx.putImageData(pic,0,0)
    if(current(token)&&(delayed||pic.data.byteLength===0))actor.pic=null
  }
  return {prepare,put}
}

// A stock kernel is optional and used only between poses. R2/B visibility
// masks are row-specific and must never be applied to interpolated joints.
// Borrow one row of a separate, private stock instance just for render().
function mixer(ctx,wasm,{onSubmit,onError,metrics},current,shared,delayed){
  if(wasm.present)throw Error('Use an independent stock eye-v3 kernel for blending')
  const actor=new Misa360(wasm)
  const upload=fullUpload(ctx,actor,shared,delayed,current)
  let row=misaPose(wasm,0)
  function track(){
    if(row.buffer!==wasm.memory.buffer)row=misaPose(wasm,0)
    return row
  }
  const saved=row.slice(),a=new Float32Array(saved.length),b=a.slice(),out=a.slice(),work=new Float64Array(14)
  // An observer can retain a key (including frame.from.poseKey) indefinitely.
  // Otherwise only the fade origin and the last committed pose can be live.
  const privateKeys=onSubmit==null&&onError==null&&metrics==null
  const keys=privateKeys?[]:null
  let committed=null,active=null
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
    if(!keys||active)return new Int16Array(saved.length)
    for(let i=0;i<keys.length;i++){
      const key=keys[i]
      if(key!==prior&&key!==committed)return key
    }
    const key=new Int16Array(saved.length)
    keys.push(key)
    return key
  }
  function paint(frame,yaw,pitch,zoom,token){
    if(!upload.prepare(token))return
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
    upload.put(pixels,token)
    return key
  }
  // Only playback knows whether the upload, flush and clock all succeeded.
  return {paint,reset:()=>actor.invalidate(),remember:privateKeys?null:remember,onSubmit:privateKeys?commit:onSubmit}
}

function camera(yaw,pitch,zoom,turn){
  if(![yaw,pitch,zoom,turn].every(Number.isFinite)||zoom<=0||zoom>4)
    throw RangeError('Invalid camera')
}

// A row interval is a cheap admission hint only. Compare circular intervals
// on the source track, allowing one row at either endpoint for rounding.
// Manual phase/offset selection can move the first interval at commit time.
function recurs(clips,adaptive,shifted,repeat){
  if(!Array.isArray(clips)){
    if(!adaptive)return true
    clips=[clips]
  }
  return clips.some((clip,i)=>{
    const period=duration360(clip.id)*1000,span=clip.durationMs??period
    if(span>=period)return true
    for(let d=1;d<=2;d++){
      if(adaptive&&!repeat&&i+d>=clips.length)break
      const j=(i+d)%clips.length,next=clips[j]
      if(clip.id!==next.id)continue
      if(!adaptive)return true
      if(clip.yaw!=null&&next.yaw!=null&&!Object.is(clip.yaw,next.yaw))continue
      if((!i||!j)&&shifted)return true
      const start=clip.offsetMs??0,delta=(((next.offsetMs??0)-start)%period+period)%period
      if(delta<span+1000/60||period-delta<(next.durationMs??period)+1000/60)return true
    }
    return false
  })
}

// Dedicated 480 x 352 Canvas. Pass r2.wasm exports as the control, or
// explicitly pass b.wasm for the experimental renderer. No asset loading.
export function createEyePlayback(ctx,wasm,{yaw=0,pitch=0,zoom=.95,turn=0,blendWasm,
                                             reuse=false,liveOnly=false,turnStrips=false,surface,events,schedule=createPlayback,...options}={}){
  camera(yaw,pitch,zoom,turn)
  if(typeof turnStrips!=='boolean')throw RangeError('Invalid turn strip mode')
  if(blendWasm?.memory===wasm.memory)throw Error('Do not share mixer memory with the source')
  let actor=wasm.present?new DirectMisa(wasm):new Misa360(wasm)
  if(turnStrips&&wasm.present)actor.configure({turnStrips})
  const cache=reuse&&!liveOnly&&wasm.present?new RasterCache(reuse===true?{}:reuse):null
  // The application must guarantee exclusive ownership of both planes and
  // the canvas. Never infer persistence or synchronous reads from a global.
  const exclusive=surface?.exclusive===true
  // A host veto also applies to the scratch probe. Without a bound host
  // submission, continue resolving a replaceable flush hook per upload.
  const retains=surface?.retainsUploads===true
  const borrow=exclusive&&surface.synchronous===true&&!retains
  let eligible=false,attempts=0,benefits=0,writer=null,generation=0,disposed=false
  const current=t=>!disposed&&generation===t
  let {mask,submit,allowed}=bindFrame(ctx,options.host,{upload:true,view:borrow},current)
  if(!allowed)throw Error('Eye upload unavailable')
  // `synchronous` only permits borrowing a Wasm view. A native upload
  // that remains live after putImageData needs separate ownership even
  // without that extension. Such a host must set retainsUploads: true.
  const delayed=retains||mask?.retainsUploads===true
  const owned=exclusive&&mask?.exclusive!==false
  const ImageData=borrow&&owned&&!delayed&&mask?.synchronous!==false&&mask?.imageDataView!==false
      ?imageViewConstructor(surface):null
  const eye=cache?new EyeRaster(ctx,wasm,cache,{
    retained:owned&&surface.retained===true&&mask?.retained!==false,ImageData,delayed
  }):null
  let shared=liveView(ctx,ImageData,current)
  let stock=wasm.present?null:fullUpload(ctx,actor,shared,delayed,current)
  let mix=blendWasm?mixer(ctx,blendWasm,options,current,shared,delayed):null,selected=null
  if(wasm.present){
    actor.liveView=liveView(ctx,ImageData,t=>actor?.epoch===t)
    actor.delayed=delayed
    actor.liveOnly=!!cache||liveOnly===true
    actor.liveCrop=!!cache?.adaptive&&cache.limit>0
    actor.retained=!!eye?.retained
  }
  let released=null,settle=0,deferred=0
  let lastCut=-1,lastRow=-1,olderRow=-1,lastAngle,olderAngle
  const keyViews=[]
  function clip(value){
    const spec=typeof value==='number'?{id:value}:value
    const {id}=spec
    if(!Number.isInteger(id)||id<0||id>=motions360.length)throw RangeError('Invalid Misa motion')
    if(spec.yaw!=null&&!Number.isFinite(spec.yaw))throw RangeError('Invalid segment yaw')
    return {...spec,count:duration360(id)*60,fps:60,poseKey(row){
      const k=id*150+row
      if(keyViews[k]?.buffer!==wasm.memory.buffer)
        keyViews[k]=misaPose(wasm,k)
      return keyViews[k]
    }}
  }
  const angle=ms=>yaw+ms*turn/1000
  const moving=f=>turn!==0&&f.clip.yaw==null
  function invalidate(){
    generation++
    lastCut=lastRow=olderRow=-1
    eye?.invalidate()
    actor?.invalidate()
    shared?.reset()
    writer=null
  }
  // A fixed timeout can cover the entire useful tail of a mixed playlist.
  // During backoff remember just two cut starts. A matching start permits
  // an early trial, never a hit without the full key and domain comparison.
  function recurringCut(frame,a){
    if(lastCut===frame.serial)return false
    const row=frame.clip.id*150+frame.row,adjacent=lastCut+1===frame.serial
    const repeat=adjacent&&((row===lastRow&&Object.is(a,lastAngle))||
      (row===olderRow&&Object.is(a,olderAngle)))
    olderRow=adjacent?lastRow:-1;olderAngle=lastAngle
    lastRow=row;lastAngle=a;lastCut=frame.serial
    return repeat
  }
  function paint(frame,a,token){
    // A native crop allocation may synchronously replace playback. The new
    // owner must not enter a cache still unwinding its earlier draw.
    if(cache?.blocked&&!actor.blocked)actor.pressure()
    let raster=eligible&&!cache.blocked&&!cache.busy&&!frame.from&&!moving(frame)
    if(cache?.adaptive){
      if(raster&&settle){settle--;raster=false}
      if(!raster||cache.cooldown)raster=!cache.bypass(raster,raster&&recurringCut(frame,a))
    }
    const blending=mix&&frame.from&&(frame.weight>0||frame.from.mixed)
    const next=raster?'raster':blending?'blend':'actor'
    if(writer!==next){
      // Both the packed direct path and the retained path track what the
      // previous writer left on the surface, even with an empty cache.
      if(writer==='raster')eye.invalidate(cache.adaptive)
      if(writer==='actor')actor.invalidate()
      writer=next
    }
    if(raster){
      const result=eye.draw(frame,a,pitch,zoom)
      if(token!==generation)return false
      if(cache.adaptive)return result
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
    if(blending)return {poseKey:mix.paint(frame,a,pitch,zoom,token)}
    const target=mix&&frame.from?frame.from:frame
    if(wasm.present){
      actor.paint(ctx,target.clip.id,target.row/60,a,pitch,zoom)
      if(token===generation&&actor.blocked&&cache&&!cache.blocked)cache.pressure('allocation')
    }else{
      if(!stock.prepare(token))return false
      const pixels=actor.frame(target.clip.id,target.row/60,a,pitch,zoom)
      if(token!==generation)return false
      stock.put(pixels,token)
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
      if(!result.unchanged)submit?.(token)
      // A native operation, including flush, may renew the fixed heap.
      // Keep the same selected row and rebind only a detached raw key.
      if(token===generation&&!frame.poseKey.byteLength){
        frame.poseKey=frame.clip.poseKey(frame.row)
        if(result.poseKey&&!result.poseKey.byteLength){
          const target=mix&&frame.from?frame.from:frame
          result.poseKey=target.clip.poseKey(target.row)
          if(target!==frame)mix.remember?.(result.poseKey,target)
        }
      }
      return result
    }catch(error){
      // Even a successful putImageData is uncommitted after a failed flush.
      if(token===generation){mix?.reset();invalidate()}
      throw error
    }
  }
  function warm(frame){
    if(writer!=='raster'||!eligible||cache.blocked||cache.warmBlocked||moving(frame))return false
    const before=cache.warmFailures,token=generation
    // Hide or pressure still owns the planes. Disposal hands the Wasm
    // instance back immediately, even inside a reentrant present call.
    const ok=eye.warm(frame,frame.clip.yaw??angle(frame.elapsedMs),pitch,zoom,
      ()=>!disposed&&(token===generation||writer!=='actor'))
    if(token!==generation)return false
    // Cache.warm returns false for both an ordinary skip and a failed job.
    // Forward only the latter through the scheduler's speculative error path.
    if(cache.warmFailures!==before)throw Error(cache.lastError)
    return ok
  }
  let notifying=false
  function hide(){
    // A reset hook can play a new clip and hide it before returning. The
    // scheduler suppresses nested reset notifications, not nested draws.
    // Release before cancellation: showing from cancel owns the next draw.
    if(notifying&&!disposed){invalidate();attempts=benefits=0}
    player.hide()
  }
  const player=schedule({...options,continuous:moving,draw,onSubmit:mix?.onSubmit??options.onSubmit,
    onReset(){
      invalidate()
      attempts=benefits=0
      notifying=true
      try{options.onReset?.()}finally{notifying=false}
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
    const shifted=cache?.adaptive&&(settings?.offsetMs||settings?.matchPhase)
    const nextYaw=settings?.preserveTime?yaw:angle(player.elapsedMs)
    if(token!==generation)return
    player.play(clips,settings,()=>{
      // The committed timeline resolves loop:false and preserveTime as
      // well as an explicit repeat option. Never wrap a one-shot cut.
      eligible=!!cache&&cache.limit>0&&recurs(clips,cache.adaptive,shifted,player.repeat)
      settle=0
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
    // {defer:true} (optional): a sensor-driven page that calls this per reading
    // keeps the scheduled cadence; the next tick paints the new view. Without
    // it every call repaints at once, so draws = ticks + readings.
    setView(view,{defer=false}={}){
      if(disposed)return
      const elapsed=player.elapsedMs
      const {yaw:a=angle(elapsed),pitch:b=pitch,zoom:z=zoom,turn:s=turn}=view
      camera(a,b,z,s)
      // A host can rotate by sending new view commands on each tick instead
      // of setting an angular velocity. Let the view settle before admitting
      // snapshots. Both the command and subsequent ticks still paint.
      if(cache?.adaptive&&(!Object.is(a,angle(elapsed))||!Object.is(b,pitch)||z!==zoom||s!==turn))
        settle=2
      yaw=a-elapsed*s/1000
      turn=s;pitch=b;zoom=z
      if(defer&&player.stats().state==='running')deferred++
      else player.invalidate()
    },
    get elapsedMs(){return player.elapsedMs},
    get hz(){return player.hz},
    get cacheBytes(){return (cache?.bytes??0)+(actor?.used??0)},
    get cacheStats(){return cache?.stats()??null},
    resourceStats(){
      if(released)return {...released}
      // Register just this owner. Changing writers evicts the previous
      // writer's cache before the next one can allocate.
      const direct=actor?.resourceStats?.()
      return {bytes:(cache?.bytes??0)+(direct?.bytes??0),
        peak:Math.max(cache?.peak??0,direct?.peak??0),limit:Math.max(cache?.limit??0,direct?.limit??0),
        blocked:disposed||!!(cache?.blocked||direct?.blocked),disposed,
        lastError:cache?.lastError??direct?.lastError??null}
    },
    stats(){
      return {...player.stats(),...(events&&{powerHints:power.stats()}),...(deferred&&{deferredViews:deferred}),writer,eligible,cache:cache?.stats()??actor?.stats?.()??null,
        raster:eye?{submits:eye.submits,skips:eye.skips,uploadBytes:eye.uploadBytes,
          retained:eye.retained,shared:!!eye.ImageData}:null}
    },
    pressure(){
      if(disposed)return
      mix?.reset()
      invalidate()
      cache?.pressure()
      actor.pressure?.()
    },
    resume(){
      if(disposed)return false
      if(cache){
        if(!cache.blocked&&!cache.warmBlocked&&!actor.blocked)return false
        if(!cache.resume())return false
      }else if(!actor.blocked)return false
      actor.resume?.()
      player.invalidate({surfaceLost:true})
      return true
    },
    get canBlend(){return !!mix},
    now:player.now,pulse:player.pulse,setPaused:player.setPaused,setLowPower:power.setLowPower,
    show:player.show,invalidate:player.invalidate,hide,
    dispose(){
      if(disposed)return
      disposed=true
      unbind?.()
      player.dispose()
      eye?.dispose()
      actor.dispose?.()
      released=controller.resourceStats()
      keyViews.length=0
      actor=mix=shared=stock=ctx=wasm=blendWasm=surface=events=unbind=options=submit=null
    }
  }
  if(events)unbind=bindHostEvents(events,{
    onMemoryWarning:controller.pressure,
    onVisibilityChange:visible=>visible?player.show():hide(),
    onLowPower:power.onLowPower,onThermal:power.onThermal
  })
  return controller
}
