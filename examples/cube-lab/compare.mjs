// A direct bindCube reference on the same clock, RGBA surface and input
// stream as the scene. No imports from this file enter the offline page.
import {readFileSync} from 'node:fs'
import {Clock,plane} from '../../tools/playback-fixtures.mjs'
import {createPlayback} from '../../lib/playback.js'
import {SceneCamera} from '../../lib/camera.js'
import {bindCube} from '../cube.js'
import {openCube} from './scene.js'

export const kernel=readFileSync(new URL('../../assets/mono3d.wasm',import.meta.url))
export const turns=Array.from({length:480},(_,i)=>{
  const x=.032*Math.cos(i*.087),y=.05*Math.sin(i*.049),z=.012*Math.sin(i*.1)
  return [x,y,z,Math.sqrt(1-x*x-y*y-z*z)]
})

export async function comparison(kind,onSubmit){
  const host=new Clock(),ctx=plane()
  if(kind==='scene'){
    const player=await openCube(ctx,kernel,{host,onSubmit})
    player.show()
    return {host,ctx,player}
  }
  const camera=new SceneCamera({simulation:true,clock:()=>host.now()})
  camera.setMode('simulate')
  camera.show()
  const paint=await bindCube(ctx,kernel,2)
  const loop=createPlayback({host,hz:40,continuous:true,onSubmit,
    draw(frame){
      paint(frame.elapsedMs/1000,camera.view().matrix)
      ctx.flush()
    }
  })
  loop.play({count:40,fps:40})
  const player={simulate:q=>camera.simulate(q),stats:loop.stats,
    dispose(){loop.dispose();camera.dispose()}}
  return {host,ctx,player}
}
