import {characterTag} from './character.js'
import {bindHostEvents} from './host-capabilities.js'
import {createPowerHints} from './playback-power.js'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {qualityMeter,qualityProfile} from './quality-profile.js'

// Trusted packaged files only. Pin the actual variant, not merely the common
// present() signature. R2/B already embed their row-specific visibility data.
const kernels={
  '360:stock':['misa-360/misa360.wasm',910992,1911334420],
  'eye-v3:stock':['misa-eye-v3/misa-eye-v3.wasm',909240,2227042215],
  'eye-v3:r2':['misa-eye-v3/r2.wasm',1049582,192985418],
  'eye-v3:b':['misa-eye-v3/b.wasm',1081831,1398687024]
}
function kernel(profile){
  if(profile.fastR2===true&&profile.character==='eye-v3'&&profile.kernel==='r2')
    return ['misa-eye-v3/r2-turn.wasm',1119671,3578691504]
  const entry=kernels[profile.character+':'+profile.kernel]
  if(!entry)throw RangeError('Unsupported eye profile')
  return entry
}

// One application-owned cache of immutable code, with no global state or
// retained bytes. The capacity bounds entries, not engine-native code size.
// Each checkout gets fresh linear memory, pose views and output planes.
export function qualityKernels(read,{capacity=2}={}){
  if(typeof read!=='function'||!Number.isInteger(capacity)||capacity<1||capacity>4)
    throw RangeError('Quality kernel source or capacity')
  const modules=new Map()
  let hits=0,misses=0,evictions=0,revision=0
  function clear(){revision++;modules.clear()}
  return {
    open(profile,current){
      if(!read)throw Error('Disposed kernel cache')
      // A synchronous reader can clear this cache, dispose its owner or
      // start a different selection. Never publish on behalf of an old call.
      const token=revision
      const stale=()=>current?.()===false||token!==revision
      const [path,length,tag]=kernel(profile)
      if(stale())return null
      let code=modules.get(path)
      const hit=!!code
      if(!code){
        let source
        try{source=read(path)}catch(error){if(stale())return null;throw error}
        if(stale())return null
        const bytes=source instanceof Uint8Array?source:new Uint8Array(source)
        if(bytes.byteLength!==length||characterTag(bytes)!==tag)throw Error('Quality kernel mismatch')
        if(stale())return null
        code=new WebAssembly.Module(bytes)
        if(stale())return null
      }
      const w=new WebAssembly.Instance(code,{}).exports
      if(stale())return null
      if(hit)hits++
      else misses++
      modules.delete(path)
      modules.set(path,code)
      if(modules.size>capacity){modules.delete(modules.keys().next().value);evictions++}
      return w
    },
    stats:()=>({capacity,entries:modules.size,hits,misses,evictions}),
    pressure:clear,
    dispose(){clear();read=null}
  }
}

// Separate from Stage. The existing eye adapter uses direct native uploads
// which require an exclusive 480 x 352 canvas and a fresh instance per owner.
export function createQualityEye(ctx,{profile:input,read,kernels:store,ownsSurface,host,events,
                                     view={},now,onSubmit,onError}={}){
  const profile=qualityProfile(input),meter=qualityMeter(profile,now)
  kernel(profile)
  if(ownsSurface!==true||!ctx?.createImageData||!ctx?.putImageData||!ctx?.clearRect)
    throw TypeError('Eye quality needs an exclusive Canvas')
  if(read&&store)throw TypeError('Choose one kernel source')
  const shared=!!store
  store??=qualityKernels(read,{capacity:1})
  const {yaw=0,pitch=0,zoom=.95,turn=0}=view
  let player,w,unbind,primed=null,playing=false,visible=true,dead=false,blocked=false,power=false,paused=false
  let revision=0
  function open(current,prime){
    if(player)return true
    const source=store.open(profile,current)
    if(!current()||!source)return false
    // The candidate stays private until init, optional dry render and
    // setup have all returned. Only this call may discard that candidate.
    const next=createEyePlayback(ctx,source,{host,profile,yaw,pitch,zoom,turn,
      reuse:profile.cacheBytes?{limit:profile.cacheBytes,adaptive:!!profile.adaptiveCache}:false,
      liveOnly:!profile.cacheBytes,
      onSubmit(frame,detail){
        if(player!==next)return
        const token=revision
        playing=true
        meter.submitted(frame)
        if(token===revision)onSubmit?.(frame,detail)
      },onError})
    try{
      if(!current())return false
      let primedId=null
      if(prime){
        const elapsed=meter.now()-prime.start
        if(!current())return false
        if(elapsed<Math.min(profile.warmMs,profile.firstFrameMs)){
          source.render(prime.id*150+prime.row,Math.cos(yaw),Math.sin(yaw),Math.cos(pitch),Math.sin(pitch),zoom,480,352)
          if(!current())return false
          primedId=prime.id
        }
      }
      if(paused)next.setPaused(true)
      if(!current())return false
      if(power)next.setLowPower(true)
      if(blocked)next.pressure()
      if(!current())return false
      if(prime){
        const end=meter.now()
        if(!current())return false
        meter.prepared(prime.start,end)
      }
      player=next
      w=source
      primed=primedId
      return true
    }finally{
      if(next!==player)next.dispose()
    }
  }
  function release(){
    const prior=player
    player=w=primed=null
    playing=false
    prior?.dispose()
  }
  function prepare(id=0,row=0){
    if(dead||!visible||player||!profile.warm||blocked||power)return false
    if(!Number.isInteger(id)||id<0||id>=8||!Number.isInteger(row)||row<0||row>=(id===7?300:150))
      throw RangeError('Initial motion')
    const token=++revision,current=()=>revision===token&&!power
    try{
      const start=meter.now()
      return current()&&open(current,{start,id,row})
    }catch(error){
      if(!current())return false
      if(!shared)store.pressure()
      try{onError?.(error,{phase:'prepare',fatal:false})}catch{}
      return false
    }
  }
  function play(source,settings){
    if(dead||!visible)return false
    const token=++revision,current=()=>revision===token,reused=!!player
    try{
      const start=playing?null:meter.now()
      if(!current()||!open(current))return false
      if(!playing)meter.start(reused,start)
      player.play(source,settings)
      if(!current())return false
      playing=true
      return true
    }catch(error){
      if(!current())return false
      if(!reused&&!playing)release()
      throw error
    }
  }
  function pressure(){
    if(dead)return
    const token=++revision
    blocked=true
    store.pressure()
    if(token!==revision)return
    if(!playing)release()
    else player.pressure()
  }
  function resume(){
    if(dead)return false
    if(!blocked)return visible&&!!player?.resume()
    blocked=false
    if(visible)player?.resume()
    return true
  }
  function hide(){
    if(dead||!visible)return
    const token=++revision
    visible=false
    store.pressure()
    if(token!==revision)return
    if(!playing)release()
    else{
      // Hide temporarily trims the player. It must not replace an earlier
      // allocation failure with a hold that show() can lift implicitly.
      if(player.resourceStats().blocked)blocked=true
      player.hide()
      if(token===revision)player.pressure()
    }
  }
  function show(){
    if(dead||visible)return
    const token=++revision
    visible=true
    if(!blocked)player?.resume()
    if(token===revision)player?.show()
  }
  function setLowPower(value){
    if(dead)return
    meter.power(power=!!value)
    player?.setLowPower(power)
  }
  // The shared store holds compiled code, never the instance's private
  // memory. Do not count a native code estimate as a measured allocation.
  function resourceStats(){
    const cache=player?.resourceStats()
    const wasmBytes=w?.memory.buffer.byteLength??0,cacheBytes=cache?.bytes??0
    return {bytes:wasmBytes+cacheBytes,wasmBytes,cacheBytes,blocked:dead||blocked||!!cache?.blocked,
      disposed:dead,lastError:cache?.lastError??null}
  }
  function stats(){
    const s=player?.stats()??{state:dead?'disposed':visible?'idle':'hidden',hz:power?profile.lowPowerHz:profile.hz,
      submissions:0,runtimeMs:0,warms:0,errors:0}
    const {wasmBytes,cacheBytes,blocked:limited}=resourceStats()
    return {...s,...(events&&{powerHints:hints.stats()}),
      quality:{...meter.report(s,{wasmBytes,cacheBytes}),primed,blocked:limited,kernels:store?.stats()??null}}
  }
  const hints=createPowerHints(setLowPower)
  if(events)unbind=bindHostEvents(events,{onVisibilityChange:v=>v?show():hide(),
    onLowPower:hints.onLowPower,onThermal:hints.onThermal,onMemoryWarning:pressure})
  return {prepare,play,pressure,resume,show,hide,stats,resourceStats,setLowPower:hints.setLowPower,
    setPaused(v){paused=!!v;player?.setPaused(paused)},
    setView:v=>player?.setView(v),pulse:t=>player?.pulse(t),
    dispose(){
      if(dead)return
      dead=true
      revision++
      unbind?.()
      release()
      if(!shared)store.dispose()
      store=ctx=onSubmit=onError=unbind=read=null
    }}
}
