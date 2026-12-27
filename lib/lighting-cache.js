import {workBytes} from './mono3d.js'

// Optional complete 2x passes only. Keep the public renderPose lifecycle:
// begin clears the samples, the cache can restore them, finish resolves
// through the original Wasm. No changes to its default 2x bypass policy.
export function renderSamplePose2x(renderer,cache,frame,state,draw){
  if(typeof draw!=='function')throw TypeError('Pose callback')
  if(!cache||frame?.from)return renderer.renderPose(cache,frame,state,draw,{scale:2})
  let result
  renderer.renderPose(null,frame,state,active=>{
    const buffer=active.storage(2),at=active.scratch
    // RasterCache copies two equally sized word planes verbatim. Split the
    // 4-byte inverse depth + 1-byte intensity workspace into equal halves.
    // They are opaque bits, not a crop or resolved RGBA. Never pass bounds.
    const words=workBytes(2)/8
    const planes={...state,width:480,
      rgba:new Uint32Array(buffer,at,words),
      depth:new Uint32Array(buffer,at+4*words,words)}
    result=cache.draw(frame,planes,()=>{
      if(draw(active)?.then)throw TypeError('Synchronous render required')
    })
  },{scale:2})
  return result
}
