// A second scene adapter. The existing cube owns the mesh and the stock Wasm
// pass. The scene supplies one camera, one clock and semantic input.
import {makeCube} from '../cube.js'
import {defineScene,createMono3DPlayer} from '../../lib/scene.js'
import {createPlayback} from '../../lib/playback.js'
import {submitContext} from '../../lib/host-capabilities.js'

export const cubeFaces=[
  {id:'+Z',name:'正面',green:222}, {id:'-Z',name:'背面',green:132},
  {id:'+X',name:'右面',green:155}, {id:'-X',name:'左面',green:101},
  {id:'+Y',name:'顶面',green:255}, {id:'-Y',name:'底面',green:80}
]
export const cubeScene=defineScene({
  camera:{mode:'simulate'},layers:[{asset:'cube',clip:'turn'}],
  hotspots:cubeFaces.map(({id})=>({id,x:0,y:0,width:480,height:352,dwellMs:650}))
})

// Only this flat-shaded mesh has six unique, constant green values. Use
// the depth-tested visible surface, never a second render or a canvas read.
// Exclude mixed 2x edge samples, including blends that resemble a face.
export function pickFace(bytes,x,y){
  if(!bytes||!(x>=1&&x<479&&y>=1&&y<351))return null
  const offset=(Math.floor(y)*480+Math.floor(x))*4
  const g=bytes[offset+1]
  if(!g)return null
  for(let row=offset-1920;row<=offset+1920;row+=1920)
    for(let p=row-4;p<=row+4;p+=4)
      if(bytes[p+1]!==g||bytes[p+3]!==255)return null
  for(const face of cubeFaces)if(face.green===g)return face.id
  return null
}

export async function openCube(ctx,bytes,{scene=cubeScene,host,events,sensor,
    onConfirm,onBack,onSubmit,onError}={}){
  let draw=await makeCube(bytes,2),published=null
  return createMono3DPlayer(ctx,{scene,host,events,sensor,onConfirm,onBack,
    pick:(x,y)=>pickFace(published,x,y),
    mount(surface,{camera,layer,host,onView}){
      if(layer.asset!=='cube'||layer.clip!=='turn')throw RangeError('Unknown cube layer')
      const image=surface.createImageData(480,352)
      const dst=new Uint8Array(image.data.buffer,image.data.byteOffset,image.data.byteLength)
      let started=false,view
      const loop=createPlayback({host,hz:40,continuous:true,onError,
        draw(frame){
          // Pausing on a tap must hold the exact selected surface.
          if(camera.paused&&published)return {unchanged:true}
          published=null
          view=camera.view()
          dst.set(draw(frame.elapsedMs/1000+view.yaw*Math.PI/108,view.matrix))
          surface.putImageData(image,0,0)
          submitContext(surface)
          published=dst
        },
        onSubmit(frame,info){
          // A confirmation can synchronously pause, hide or dispose the scene.
          onView?.(view,frame)
          if(camera.visible&&!camera.disposed)onSubmit?.(frame,info)
        }
      })
      return {
        show(){
          if(camera.visible)return
          camera.show()
          if(started)loop.show()
          else{started=true;loop.play({count:40,fps:40})}
        },
        hide(){if(camera.visible){loop.hide();camera.hide()}},
        pause(value){camera.pause(value);loop.setPaused(value)},
        simulate:q=>camera.simulate(q),
        recenter(){camera.recenter();if(!camera.paused)loop.invalidate()},
        setLowPower:loop.setLowPower,stats:loop.stats,
        dispose(){loop.dispose();camera.dispose();published=draw=null}
      }
    }
  })
}
