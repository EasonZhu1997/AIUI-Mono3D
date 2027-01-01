import {Box3,Vector3} from 'three'
import {loadModel,surface} from '../scene.mjs'
import {check,Problem} from './common.mjs'
import {validate} from './validate.mjs'

function intensity(part,i){
  let value=part.albedo[i]
  const map=part.obj.material.map
  if(map){
    const {width,height,data}=map.image
    const x=Math.max(0,Math.min(width-1,Math.floor(part.uv.getX(i)*width)))
    const y=Math.max(0,Math.min(height-1,Math.floor(part.uv.getY(i)*height)))
    const p=4*(y*width+x)
    value*=.14+.86*(.213*data[p]+.715*data[p+1]+.072*data[p+2])/255
  }
  check(Number.isFinite(value),'Invalid material intensity or UV')
  return Math.min(255,Math.max(24,Math.round(value*255)))
}

function flatten(scene,info,warnings){
  const positions=[],tones=[],triangles=[]
  const bounds=new Box3(),point=new Vector3()
  let bakedOrbit=false
  scene.updateMatrixWorld(true)
  scene.traverseVisible(obj=>{
    if(!obj.isMesh)return
    check(!obj.isInstancedMesh,'Instancing is unsupported')
    const part=surface(obj),{indices}=part
    const det=obj.matrixWorld.determinant()
    check(Number.isFinite(det)&&det!==0,'Singular node transform')
    const base=tones.length
    if(obj.material.map||part.cut){
      bakedOrbit=true
      warnings.add('mesh.bin approximates base color at vertices and is opaque. The orbit uses baked texture and alpha cutoff.')
    }
    for(let i=0;i<part.mesh.count;i++){
      obj.getVertexPosition(i,point).applyMatrix4(obj.matrixWorld)
      check(point.toArray().every(Number.isFinite),'Invalid world position')
      positions.push(point.clone())
      tones.push(intensity(part,i))
    }
    for(let i=0;i<indices.length;i+=3){
      const a=base+indices[i],b=base+indices[i+1],c=base+indices[i+2]
      bounds.expandByPoint(positions[a]).expandByPoint(positions[b]).expandByPoint(positions[c])
      triangles.push(a,det<0?c:b,det<0?b:c)
    }
  })
  check(triangles.length===info.faces*3&&positions.length===info.vertices,'Unexpected scene or triangle count')
  const center=bounds.getCenter(new Vector3()),size=bounds.getSize(new Vector3())
  const scale=1/Math.max(...size.toArray())
  check(Number.isFinite(scale)&&scale>0,'Empty or invalid mesh bounds')
  const vertices=new Float32Array(positions.length*4)
  let low=255,high=0
  positions.forEach((p,i)=>{
    p.sub(center).multiplyScalar(scale).toArray(vertices,i*4)
    vertices[i*4+3]=tones[i]
    low=Math.min(low,tones[i])
    high=Math.max(high,tones[i])
  })
  check(vertices.every(Number.isFinite),'Invalid normalized position')
  const edge1=new Vector3(),edge2=new Vector3()
  let degenerate=0
  for(let i=0;i<triangles.length;i+=3){
    const a=positions[triangles[i]],b=positions[triangles[i+1]],c=positions[triangles[i+2]]
    if(!edge1.subVectors(b,a).cross(edge2.subVectors(c,a)).lengthSq())degenerate++
  }
  check(degenerate<info.faces,'All triangles are degenerate')
  if(degenerate)warnings.add('Zero-area triangles retained and counted in the budget.')
  const indices=Uint16Array.from(triangles)
  const bytes=Buffer.concat([Buffer.from(vertices.buffer),Buffer.from(indices.buffer)])
  return {bytes,meta:{orbit:bakedOrbit?'baked':'live',center:center.toArray(),size:size.toArray(),scale,degenerate,green:[low,high]}}
}

export async function convert(bytes,{preset,budget,allowOver,rest,clip}){
  const info=validate(bytes)
  const {faces,vertices,clips,skins}=info
  check(faces<=10000&&vertices<=65536,faces+' triangles, '+vertices+' vertices. Simplify to ≤10000 triangles and ≤65536 vertices.')
  check(faces<=budget||allowOver,faces+' triangles exceed '+budget+'. Simplify locally or via PolyGen, or pass --allow-over for preview.')
  check(clip===undefined||!rest,'Choose --clip or --rest, not both')
  check(!clips&&!skins||rest||clip!==undefined,
    skins+' skin(s), '+clips+' clip(s). Choose --clip INDEX to bake an action or --rest for the static pose only.')
  check(clip===undefined||clip<clips,'No such clip. A rig alone has no motion. Use --rest for the static pose.')
  const warnings=new Set()
  if(faces>budget)warnings.add('Over budget by '+(faces-budget)+' triangles. No automatic decimation.')
  if(clips||skins)warnings.add('Turntable is the static default pose only. No skeleton or animation in mesh.bin.')
  try{
    const model=await loadModel(bytes)
    check(model.animations.length===clips,'Animation count changed while loading')
    const {bytes:mesh,meta}=flatten(model.scene,info,warnings)
    return {model,mesh,report:{...info,...meta,preset,budget,overBudget:faces>budget,
      layout:'Float32LE XYZ + green, then Uint16LE triangle indices',warnings:[...warnings]}}
  }catch(e){
    if(e instanceof Problem)throw e
    throw new Problem('Invalid GLB mesh, index, transform, skin or embedded texture (PNG/JPEG up to 16 MP)')
  }
}
