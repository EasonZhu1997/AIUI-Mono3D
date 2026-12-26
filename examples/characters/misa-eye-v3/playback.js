import {createPlayback} from '../../../lib/playback.js'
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
export function createEyePlayback(ctx,wasm,{yaw=0,pitch=0,zoom=.95,turn=0,blendWasm,...options}={}){
  camera(yaw,pitch,zoom,turn)
  if(blendWasm?.memory===wasm.memory)throw Error('Do not share mixer memory with the source')
  let actor=wasm.present?new DirectMisa(wasm):new Misa360(wasm)
  let mix=blendWasm?mixer(blendWasm):null,selected=null
  const keyViews=[]
  function clip(value){
    const spec=typeof value==='number'?{id:value}:value
    const {id}=spec
    if(!Number.isInteger(id)||id<0||id>=motions360.length)throw RangeError('Invalid Misa motion')
    if(spec.yaw!=null&&!Number.isFinite(spec.yaw))throw RangeError('Invalid segment yaw')
    return {...spec,count:duration360(id)*60,fps:60,poseKey(row){
      const k=id*150+row
      return keyViews[k]??(keyViews[k]=new Int16Array(wasm.memory.buffer,wasm.pose(k),324))
    }}
  }
  const angle=ms=>yaw+ms*turn/1000
  const player=createPlayback({...options,continuous:f=>turn!==0&&f.clip.yaw==null,draw(frame){
    const a=frame.clip.yaw??angle(frame.elapsedMs)
    frame.yaw=a;frame.pitch=pitch;frame.zoom=zoom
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
  }})
  function play(source,settings){
    if(!actor)return
    const clips=Array.isArray(source)?source.map(clip):clip(source)
    const oldYaw=yaw,oldSelection=selected
    yaw=angle(player.elapsedMs)
    selected=typeof source==='number'?source:null
    try{player.play(clips,settings)}
    catch(error){yaw=oldYaw;selected=oldSelection;throw error}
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
    get cacheBytes(){return actor?.used??0},
    get canBlend(){return !!mix},
    pulse:player.pulse,setPaused:player.setPaused,show:player.show,
    invalidate(){actor?.invalidate();player.invalidate()},
    hide(){player.hide();actor?.invalidate()},
    dispose(){
      player.dispose()
      keyViews.length=0
      actor=mix=ctx=wasm=blendWasm=null
    }
  }
}
