import {horse} from '../../examples/shading-lab/build.mjs'
import {preparePasture} from '../../examples/horse.js'
import {transform} from '../../lib/matrix.js'
import {createStudy} from '../../examples/shading-lab/scene.js'
import {kernel} from './fixture.mjs'

export {horse}
export async function setup(){
  const {instance:{exports:scene}}=await WebAssembly.instantiate(horse,{})
  const room=await preparePasture(scene,kernel)
  return {scene,room,...createStudy(scene,room)}
}

// Match bench.mjs including hoof pitch and simultaneous yaw and roll.
export function camera(view,t){
  return transform(0,0,0,(view===3?.303:0)+.032*Math.sin(3*t),.048*Math.cos(t*2),.025*Math.sin(2.1*t))
}
