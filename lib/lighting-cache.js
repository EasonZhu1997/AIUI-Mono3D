// Compatibility entry for callers of the original 2x helper.
export function renderSamplePose2x(renderer,cache,frame,state,draw){
  return renderer.renderPose(cache,frame,state,draw,{scale:2,cacheSamples:true})
}
