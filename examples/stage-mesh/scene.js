import {characterMesh} from '../../lib/stage-mesh.js'
import {transform} from '../../lib/matrix.js'

// Hello and Jog are the original eye-v3 rows, expanded once to 28 slots by
// the offline builder. Placement is a world-space part of each rigid pose.
export function trainingPair(groups,hello,jog,{actors=2,distance=.53,yaw=0}={}){
  const mesh=characterMesh(groups),material=Uint8Array.from({length:256},(_,i)=>i)
  const camera={matrix:transform(0,-1,-5.6,0,yaw),focal:815}
  function actor(source,x,z){
    const placed=new Float32Array(336)
    const track={fps:60,count:150,sample(row){
      placed.set(source.subarray(336*row,336*(row+1)))
      for(let k=0;k<336;k+=12){
        placed[k+3]+=x
        placed[k+11]+=z
      }
      return placed
    }}
    return {mesh,track,material}
  }
  const layers=actors===1?[actor(hello,0,0)]:
    [actor(hello,-distance,-.18),actor(jog,distance,.18)]
  return {camera,layers}
}
