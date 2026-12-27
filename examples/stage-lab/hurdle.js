// Five rigid components of a training hurdle in model space. Two feet and
// two uprights share their source geometry, never their writable projection.
function beam(x,y,z,g){
  const vertices=[]
  for(const d of [z,-z])vertices.push(-x,-y,d,g,x,-y,d,g,x,y,d,g,-x,y,d,g)
  const indices=[]
  for(const [a,b,c,d] of [[0,1,2,3],[5,4,7,6],[1,5,6,2],[4,0,3,7],[3,2,6,7],[4,5,1,0]])
    indices.push(a,b,c,a,c,d)
  return {vertices:new Float32Array(vertices),indices:new Uint16Array(indices),solid:indices.length}
}
export function hurdle(){
  const foot=beam(.055,.026,.19,120),post=beam(.024,.29,.024,170)
  return [
    {...foot,offset:[-.38,-.29,0]},{...foot,offset:[.38,-.29,0]},
    {...post,offset:[-.38,0,0]},{...post,offset:[.38,0,0]},
    {...beam(.45,.032,.034,242),offset:[0,.29,0]}
  ]
}
