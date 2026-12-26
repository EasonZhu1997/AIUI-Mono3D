import {createPlayback} from '../../../lib/playback.js'
import {RasterCache} from '../../../lib/raster-cache.js'
import {blendRigidPose} from '../../../lib/rigid-blend.js'
import {DirectMisa} from '../misa-360/direct.js'
import {Misa360,duration360,motions360} from '../misa-360/misa.js'

// A stock kernel is optional and used only between poses. R2/B visibility
// masks are row-specific and must never be applied to interpolated joints.
// Borrow one row of a separate, private stock instance just for render().
function mixer(wasm){
  if(wasm.present)throw Error('Use an independent stock eye-v3 kernel for blending')
  const actor=new Misa360(wasm),row=new Int16Array(wasm.memory.buffer,wasm.pose(0),324)
  const saved=row.slice(),a=new Float32Array(324),b=a.slice(),out=a.slice(),work=new Float64Array(14)
  return (ctx,frame,yaw,pitch,zoom)=>{
    const {from,poseKey,weight}=frame
    for(let i=0;i<a.length;i++){
      const scale=i%4===3?10000:30000
      a[i]=from.poseKey[i]/scale
      b[i]=poseKey[i]/scale
    }
    blendRigidPose(a,b,weight,out,work)
    // A committed key must remain stable across a second, interrupted fade.
    const key=new Int16Array(324)
    for(let i=0;i<a.length;i++)key[i]=Math.round(out[i]*(i%4===3?10000:30000))
    try{
      row.set(key)
      actor.paint(ctx,0,0,yaw,pitch,zoom)
    }finally{row.set(saved)}
    return key
  }
}

function camera(yaw,pitch,zoom,turn){
  if(![yaw,pitch,zoom,turn].every(Number.isFinite)||zoom<=0||zoom>4)
    throw RangeError('Invalid camera')
}

// Dedicated 480 x 352 Canvas. Pass r2.wasm exports as the control, or
// explicitly pass b.wasm for the experimental renderer. No asset loading.
export function createEyePlayback(ctx,wasm,{yaw=0,pitch=0,zoom=.95,turn=0,blendWasm,reuse=false,...options}={}){
  camera(yaw,pitch,zoom,turn)
  if(blendWasm?.memory===wasm.memory)throw Error('Do not share mixer memory with the source')
  let actor=wasm.present?new DirectMisa(wasm):new Misa360(wasm)
  let mix=blendWasm?mixer(blendWasm):null,selected=null
  const cache=reuse&&wasm.present?new RasterCache(reuse===true?{}:reuse):null
  if(cache)actor.liveOnly=true // never maintain a second color-only cache
  let picture=null,eligible=false,attempts=0,benefits=0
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
  function raster(frame,warm){
    const a=frame.clip.yaw??angle(frame.elapsedMs)
    const mem=wasm.memory.buffer
    const state={width:480,rgba:new Uint32Array(mem,960000,480*352),depth:new Uint32Array(mem,280000,480*352),
      camera:[a,pitch,zoom],geometry:wasm,material:wasm,lighting:wasm,depthState:wasm,generation:ctx}
    function render(){
      const k=frame.clip.id*150+frame.row
      const ptr=wasm.present(k,Math.cos(a),Math.sin(a),Math.cos(pitch),Math.sin(pitch),zoom,true)
      if(ptr===74000){
        const [x,y,w,h]=new Int32Array(mem,ptr,4)
        return {x,y,w,h}
      }
      // Extreme projections can require both complete planes.
    }
    if(warm)return cache.warm(frame,state,render)
    const result=cache.draw(frame,state,render)
    picture??=ctx.createImageData(480,352)
    picture.data.set(new Uint8ClampedArray(mem,960000,480*352*4))
    ctx.putImageData(picture,0,0)
    return result
  }
  function draw(frame){
    const a=frame.clip.yaw??angle(frame.elapsedMs)
    frame.yaw=a;frame.pitch=pitch;frame.zoom=zoom
    if(eligible&&!cache.blocked&&!frame.from&&!moving(frame)){
      const result=raster(frame,false)
      attempts++
      if(result.hit&&!result.warmed)benefits++
      // Let at least two cuts pass before declining an unproductive
      // playlist. A speculative raster doesn't count as work saved.
      if(frame.serial>=2&&attempts>=96&&benefits*10<attempts){
        eligible=false
        cache.clear()
        actor.invalidate()
      }
      ctx.flush?.()
      return result
    }
    if(cache?.bytes){cache.clear();actor.invalidate()}
    let hit,poseKey
    if(mix&&frame.from&&(frame.weight>0||frame.from.mixed)){
      actor.invalidate()
      poseKey=mix(ctx,frame,a,pitch,zoom)
    }else{
      const target=mix&&frame.from?frame.from:frame
      actor.paint(ctx,target.clip.id,target.row/60,a,pitch,zoom)
      poseKey=target.poseKey
      if(wasm.present)hit=actor.recalled
    }
    ctx.flush?.()
    return {hit,poseKey}
  }
  const player=createPlayback({...options,continuous:moving,draw,
    onReset(){
      cache?.clear()
      attempts=benefits=0
      if(cache)actor?.invalidate()
      options.onReset?.()
    },
    warm:cache?frame=>eligible&&!moving(frame)&&raster(frame,true):options.warm
  })
  function play(source,settings){
    if(!actor)return
    const clips=Array.isArray(source)?source.map(clip):clip(source)
    const oldYaw=yaw,oldSelection=selected,oldEligible=eligible
    // The bundled motions have disjoint pose sets across ids. If every
    // segment is shorter than one cycle and no motion recurs within two
    // cuts, preserve DirectMisa's cheaper miss path for the whole playlist.
    eligible=!!cache&&(!Array.isArray(clips)||clips.some((c,i)=>
      (c.durationMs??Infinity)>=duration360(c.id)*1000||
      [1,2].some(d=>c.id===clips[(i+d)%clips.length].id)))
    yaw=angle(player.elapsedMs)
    selected=typeof source==='number'?source:null
    try{player.play(clips,settings)}
    catch(error){yaw=oldYaw;selected=oldSelection;eligible=oldEligible;throw error}
  }
  return {
    play,
    // Repeated focus or state notifications must not pin row zero.
    select(id,settings){
      if(!actor||selected===id)return false
      play(id,settings)
      return true
    },
    setView(view){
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
    get cacheStats(){
      if(!cache)return null
      const {bytes,peak,hits,misses,carried,warmed,warmHits,blocked}=cache
      return {bytes,peak,hits,misses,carried,warmed,warmHits,blocked}
    },
    pressure(){
      cache?.pressure()
      picture=null
      if(actor){actor.liveOnly=true;actor.invalidate()}
    },
    get canBlend(){return !!mix},
    pulse:player.pulse,setPaused:player.setPaused,show:player.show,
    invalidate(){actor?.invalidate();player.invalidate()},
    hide(){player.hide();actor?.invalidate()},
    dispose(){
      player.dispose()
      keyViews.length=0
      actor=mix=picture=ctx=wasm=blendWasm=null
    }
  }
}
