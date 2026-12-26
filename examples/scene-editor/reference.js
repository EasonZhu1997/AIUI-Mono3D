// Desktop only. Reuse the comic pass of the original Three.js preview with
// the actual Gym mesh. No second animation, timebase or guessed rig.
export function createReference(canvas,T,makeInker,meshes){
  const context=canvas.getContext('webgl2',{antialias:true,preserveDrawingBuffer:true})
  if(!context)return null
  const renderer=new T.WebGLRenderer({canvas,context})
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-2,2,352/240,-352/240,.1,20)
  camera.position.set(0,1.06,5.6)
  scene.background=new T.Color(0x11251e)
  const ink=makeInker(renderer,camera),models=new Map()
  let current
  function makeModel(groups){
    const root=new T.Group()
    for(const {slot,tone,positions,normals,indices} of groups){
      const mesh=new T.BufferGeometry()
      mesh.setIndex(indices)
      mesh.setAttribute('position',new T.Float32BufferAttribute(positions,3))
      mesh.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
      const color=new T.Color(.02,(tone/255)**1.6,.06)
      const part=new T.Mesh(mesh,new T.MeshBasicMaterial({color,side:T.DoubleSide}))
      part.userData.slot=slot
      part.matrixAutoUpdate=false
      root.add(part)
    }
    return root
  }
  return (id,{pose,view})=>{
    if(!models.has(id))models.set(id,makeModel(meshes[id]))
    const root=models.get(id)
    if(root!==current){
      if(current)scene.remove(current)
      scene.add(root)
      current=root
    }
    root.rotation.y=view.yaw*Math.PI/180
    for(const part of root.children){
      const i=part.userData.slot*12
      part.matrix.set(...pose.subarray(i,i+12),0,0,0,1)
      part.matrixWorldNeedsUpdate=true
    }
    ink(scene,root,true)
  }
}
