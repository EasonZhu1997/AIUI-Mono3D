import {CharacterRack,characterTag,misaSlots} from '../../../lib/character.js'
import {SceneCamera} from '../../../lib/camera.js'
import {createDirectShowcase} from '../../../lib/rg-direct.js'
import {studioLines} from './studio.js'

export const gymSports=Object.freeze(['taichi','boxing','jog','rope'])
export const gymModels=Object.freeze(['original','songfeng','boxing'])
const wardrobe=[1,2,0,0]

async function openPoses(key,record,read,tracks){
  const bytes=new Uint8Array(await read(key))
  if(bytes.length!==record.bytes||characterTag(bytes)!==record.tag)throw Error('Motion mismatch')
  const result=await WebAssembly.instantiate(bytes,{})
  const w=(result.instance||result).exports
  if(key==='taichi'){
    if(tracks[0].frames!==9450||tracks[0].fps!==30)throw Error('Tai Chi timeline')
    w.init()
    const pose=new Float32Array(336)
    const compact=new Float32Array(w.memory.buffer,w.sample(0),324)
    return (track,frame)=>{
      w.sample(frame)
      for(let j=0;j<27;j++)pose.set(compact.subarray(j*12,j*12+12),misaSlots[j]*12)
      return pose
    }
  }
  let end=0
  for(const track of tracks.slice(1)){
    if(track.offset!==end||!Number.isSafeInteger(track.frames)||track.frames<2||
       !Number.isFinite(track.fps)||track.fps<=0||track.fps>120)throw Error('Motion track')
    end+=track.frames*1344
    if(end>w.memory.buffer.byteLength)throw RangeError('Motion capacity')
  }
  return (track,frame)=>new Float32Array(w.memory.buffer,track.offset+frame*1344,336)
}

// read(id) -> ArrayBuffer or Uint8Array, using the same five bundled files
// in both hosts. Scheduler, scene, sensor, loading and reporting are injectable.
export function createGym(ctx,{meta,read,camera=new SceneCamera(),schedule=createDirectShowcase,
  scene=studioLines(),onChange=()=>{},onSubmit,capacity=2,host}={}){
  if(meta.cast.length!==gymModels.length||meta.cast.some((d,i)=>d.id!==gymModels[i])||
    meta.tracks.length!==gymSports.length||meta.tracks.some((d,i)=>d.id!==gymSports[i]))
    throw Error('Gym catalog')
  const rack=new CharacterRack(meta.cast,d=>read(d.id),{capacity})
  const poses=new Map()
  const scale=meta.scale
  if((scale!==1&&scale!==2)||meta.cast.some(d=>d.scale!==scale))throw Error('Gym scale')
  const image=ctx.createImageData(480*scale,352*scale)
  if(image.data.length!==480*352*4*scale*scale)throw Error('Canvas size')
  let active=null,target={sport:0,model:1},request=0,visible=false,dead=false
  let paused=false,loading=false,error=false,previous=0,time=0,viewState='fixed'
  function status(){
    return {sport:active?.sport,model:active?.model,target:{...target},loading,error,paused,
      visible,mode:camera.mode,view:camera.state,yaw:camera.yaw,time,frame:active?.frame}
  }
  const notify=()=>{if(!dead)onChange(status())}
  function draw(a,actor,t,view){
    const track=a.track
    const frame=Math.floor(t*track.fps+1e-6)%track.frames
    const matrices=a.sample(track,frame)
    const rope=a.sport===3?frame*2*Math.PI/track.frames:-1
    const pixels=actor.frame(matrices,view,{scene,rope})
    a.frame=frame
    return pixels
  }
  function paint(screen,elapsed){
    const dt=Math.max(0,elapsed-previous)
    previous=elapsed
    if(!active||dead||!visible)return
    if(!paused)time=(time+dt)%(active.track.frames/active.track.fps)
    const view=camera.view()
    image.data.set(draw(active,rack.current,time,view))
    screen.putImageData(image,0,0)
    if(view.state!==viewState){viewState=view.state;notify()}
  }
  const loop=schedule(ctx,paint,{host,onSubmit})
  async function select(sport,model=wardrobe[sport]){
    if(dead)return false
    if(!Number.isInteger(sport)||!gymSports[sport]||!Number.isInteger(model)||!gymModels[model])
      throw RangeError('Gym selection')
    const token=++request
    rack.cancel()
    target={sport,model}
    loading=true;error=false;notify()
    if(!visible)return false
    const key=sport?'motion':'taichi'
    const valid=()=>token===request&&visible&&!dead
    try{
      if(!poses.has(key)){
        const job=openPoses(key,meta.files[key],read,meta.tracks).catch(err=>{poses.delete(key);throw err})
        poses.set(key,job)
      }
      const sample=await poses.get(key)
      if(!valid())return false
      const track=meta.tracks[sport]
      const next={sport,model,sample,track}
      const keep=active?.sport===sport
      return await rack.select(gymModels[model],actor=>{
        // Prove the new module, pose and first raster before committing.
        draw(next,actor,keep?time:0,camera.view())
      },()=>{
        active=next
        if(!keep)time=0
        loading=false
        if(!loopStarted){loopStarted=true;loop.show()}
        loop.invalidate()
        notify()
      })
    }catch(err){
      if(!valid())return false
      error=true;loading=false
      notify()
      return false
    }
  }
  let loopStarted=false
  return {
    status,select,
    show(){
      if(dead||visible)return
      visible=true
      camera.show()
      if(active){loopStarted=true;loop.show()}
      if(!active||loading)return select(target.sport,target.model)
      notify()
    },
    hide(){
      if(!visible)return
      ++request;visible=loopStarted=false
      rack.cancel();loop.hide();camera.hide()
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
      time=seconds%(active.track.frames/active.track.fps)
      loop.invalidate();notify()
    },
    dispose(){
      ++request;dead=true;visible=false
      loop.dispose();camera.dispose();rack.dispose();poses.clear()
      active=null
    }
  }
}
