import {defineScene,createMono3DPlayer} from '../../lib/scene.js'
import {createGym} from '../characters/misa-gym/gym.js'
import {markClip,eventsBetween} from '../../tools/authoring/markers.js'

// Only accept what the editor can actually replay. No URLs, scripts, hidden
// interaction regions, module bytes or extra playback fields in scene JSON.
export function editorScene(data,meta){
  const scene=defineScene(data)
  const {asset,clip}=scene.layers[0]
  if(scene.camera.mode!=='fixed'||scene.hotspots.length||scene.triggers?.length||scene.markers||
     !meta.cast.some(d=>d.id===asset)||!meta.tracks.some(t=>t.id===clip))
    throw RangeError('Unsupported editor scene')
  return scene
}

// The actual Gym player owns CPU rendering and the only clock. onView taps
// its submitted pose, including the exact camera used for that submission.
export async function openScene(ctx,data,{meta,read,host,events=[],onFrame,onError}){
  let scene=editorScene(data,meta)
  const track=meta.tracks.find(t=>t.id===scene.layers[0].clip)
  const markers=markClip({count:track.frames,fps:track.fps},events)
  let gym,frame,offset=0,cursor=null,ready=false
  function update(view,sample){
    const now=offset+sample.elapsedMs
    const hits=[...eventsBetween(markers,cursor,now)]
    cursor=now
    frame={view,row:sample.row,pose:sample.poseKey,hits}
    if(ready)onFrame?.(frame)
  }
  const player=createMono3DPlayer(ctx,{scene,host,mount:(c,options)=>{
    gym=createGym(c,{...options,meta,read,onView:update,onError})
    return gym
  }})
  try{
    player.setPaused(true)
    if(!await player.show()||!frame)throw Error('Cannot preview scene')
    ready=true
  }catch(error){
    await player.dispose()
    throw error
  }
  return {
    player,track,markers,
    get scene(){return scene},
    get frame(){return frame},
    rotate(yaw){
      scene=editorScene({...scene,camera:{mode:'fixed',yaw}},meta)
      gym.rotate(yaw)
    },
    seek(row){
      if(!Number.isInteger(row)||row<0||row>=track.frames)throw RangeError('Source row')
      // Jumping to a pose must not fire all intervening markers.
      offset=cursor=row*1000/track.fps
      gym.seek(row/track.fps)
    }
  }
}
