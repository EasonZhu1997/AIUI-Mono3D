import {createLighting} from '../../lib/lighting.js'
import {drawDepthSegment} from '../../lib/lighting-lines.js'
import {depthOutline} from '../../lib/outline.js'
import {transform} from '../../lib/matrix.js'
import {stations,lens,horseView,motion} from '../horse.js'

export const views=[stations[0],stations[1],stations[2],stations[1]]
export const lights=[[.85,.33,-.38,1.02],[-.82,-.1,-.58,.84]]
export const effects={key:true,fill:true,outline:true,line:true,offset:0}
const straight=transform()

// The endpoints stay on two fixed camera rays while their distances
// change. A shift in the visible cut is therefore due to depth alone.
export function probe(view,offset){
  const d=[8.25,4.1,2.35,4.35][view],z=d*(1+offset)
  const ray=(x,y,d)=>[(x-240)*d/lens,(176-y)*d/lens,-d]
  return {from:ray(52,206,z-d*.16),to:ray(428,116,z+d*.16),width:d*4/lens,green:220}
}

export function createStudy(scene,room){
  const {mesh,renderer}=room,lighting=createLighting(mesh.count)
  function draw(camera,view,t,{key,fill,outline,line,offset=0},rasterOnly=false){
    mesh.vertices=scene.pose(...motion(t))
    if(key||fill){
      const buffer=scene.memory.buffer
      lighting.apply(new Float32Array(buffer,mesh.vertices,4*mesh.count),
        new Uint16Array(buffer,mesh.indices,mesh.length),
        {ambient:.47,lights:key&&fill?lights:[lights[key?0:1]]})
    }
    renderer.draw(mesh,horseView(camera,views[view]),lens)
    // The horse's projected vertices are disposable until the next pose().
    if(line)drawDepthSegment(renderer,{vertices:mesh.vertices,...probe(view,offset)},straight,lens)
    if(outline)depthOutline(renderer,{jump:.025,rasterOnly})
  }
  function frame(camera,view,t,scale,options){
    if(!options)return room.frame(camera,views[view],t,scale)
    renderer.begin(scale)
    // We own this full pass, including the clear. A standalone draw()
    // may instead share its output with other, non-raster writers.
    draw(camera,view,t,options,true)
    return renderer.finish()
  }
  return {draw,frame,normalBytes:lighting.bytes}
}
