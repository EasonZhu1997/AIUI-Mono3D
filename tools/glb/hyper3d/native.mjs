import {opaqueInkMaterials} from '../../../lib/ink-renderer.js'
import {targetRenderer} from '../../ink-target.mjs'
import {inkModel} from '../../ink-project.mjs'
import {container} from './validate.mjs'
import {Problem} from './common.mjs'

// Only called after the normal converter has validated all ranges, scene
// references, skin weights, indices, animation times and the face budget.
export function importRoute(bytes,{renderer,ink,clip,available,renderingEnabled,assetReady}){
  const {doc}=container(bytes)
  const requirements={
    // The original command promises the software turntable and baked rows.
    exactLighting:renderer===undefined&&ink===undefined,
    material:!opaqueInkMaterials(doc.materials)||(doc.materials??[]).some(m=>m.extensions||
      m.emissiveTexture||m.emissiveFactor?.some(x=>x))||!!doc.extensionsUsed?.length,
    interpolation:doc.animations?.[clip]?.samplers.some(s=>s.interpolation==='CUBICSPLINE')
  }
  try{return targetRenderer({scene:'model',renderer,ink,available,renderingEnabled,assetReady,requirements})}
  catch(error){
    if(/stable Ink|rendering-disabled/.test(error.message))throw new Problem(error.message)
    throw new Problem('Unsupported target, material or clip. Use --renderer wasm with stable Ink 0.20+ for exact imports.')
  }
}

// Preserve BIN, textures, inverse bind matrices and original node indices.
// Name only the exported animation. Untrusted names and extras never reach
// a page, log or manifest. This is a local preview, not a data scrubber.
export function importedModel(bytes,center,clip){
  const {doc,start}=container(bytes)
  const chunks=[bytes.subarray(start)]
  let length=chunks[0].length
  function add(type,values,range){
    const data=Buffer.from(Float32Array.from(values).buffer)
    const bufferView=doc.bufferViews.push({buffer:0,byteOffset:length,byteLength:data.length})-1
    chunks.push(data)
    length+=data.length
    return doc.accessors.push({type,bufferView,count:5,componentType:5126,...range})-1
  }
  if(clip!==undefined)doc.animations=[doc.animations[clip]]
  else{
    // Ten seconds around the measured bounds centre. Include an explicit
    // quarter-turn at each key to avoid shortest-arc quaternion ambiguity.
    const scene=doc.scenes[0]
    const pivot=doc.nodes.push({children:scene.nodes,translation:center.map(v=>-v)})-1
    const node=doc.nodes.push({children:[pivot]})-1
    scene.nodes=[node]
    const input=add('SCALAR',[0,2.5,5,7.5,10],{min:[0],max:[10]})
    const output=add('VEC4',[0,1,2,3,4].flatMap(i=>[0,Math.sin(i*Math.PI/4),0,Math.cos(i*Math.PI/4)]))
    doc.animations=[{channels:[{sampler:0,target:{node,path:'rotation'}}],samplers:[{input,output,interpolation:'LINEAR'}]}]
  }
  doc.buffers[0].byteLength=length
  const name=clip===undefined?'Orbit':'Clip'+clip
  doc.animations[0].name=name
  const animation=doc.animations[0]
  const body=Buffer.from(JSON.stringify(doc,function(k,v){
    if(k==='name'&&this!==animation)return
    return ['extras','generator'].includes(k)?undefined:v
  }))
  const json=Buffer.concat([body,Buffer.alloc(-body.length&3,32)])
  const words=(...numbers)=>Buffer.from(Uint32Array.from(numbers).buffer)
  const result=Buffer.concat([words(0x46546c67,2,28+json.length+length,json.length,0x4e4f534a),
    json,words(length,0x004e4942),...chunks])
  inkModel(result)
  return result
}
