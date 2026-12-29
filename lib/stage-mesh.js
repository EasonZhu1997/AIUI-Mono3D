// Optional world-space Stage adapter. Plug draw into createPlayback with
// continuous:true. One camera, one Mono3D pass, one synchronous canvas put.
// No changes to the layered ABI 1 Stage, its motion reader or its controls.
import {createMeshBatch,characterMesh,meshStageBatch} from './mesh-batch.js'
import {meshPrefix} from './mesh-prefix.js'
import {bindSubmission} from './host-capabilities.js'
import {pixelBytes} from './mono3d.js'

export {createMeshBatch,characterMesh}

function unsupportedLayer(layer,camera,capacity,limit){
  if(!layer?.mesh||layer.actor||layer.asset||layer.mesh.abi!=null)return 'pixel-layer'
  if(layer.camera!=null&&layer.camera!==camera||layer.focal!=null)return 'camera'
  if(layer.crop!=null||layer.viewport!=null||layer.transform!=null||layer.anchor!=null||layer.z!=null)
    return 'screen-layer'
  if(layer.material!=null&&!(layer.material instanceof Uint8Array))return 'material'
  const {vertices,indices}=layer.mesh
  if(vertices?.byteLength+indices?.byteLength>capacity)return 'arena'
  if(vertices?.length>4*limit)return 'lighting'
  if(Object.keys(layer).some(k=>!['mesh','camera','matrix','material','track','offsetMs'].includes(k)))
    return 'layer'
}

function foreignView(view){
  return !view||typeof view!=='object'||Object.keys(view).some(k=>k!=='matrix'&&k!=='focal')
}

export function createMeshStage(ctx,{renderer,layers,camera,start,end,batch,maxBatchBytes,scale=1,host,
                                    pass=renderer,lighting,outline,prefixCache,fallback,...other}={}){
  if(!Array.isArray(layers)||!layers.length||!camera||![1,2].includes(scale))
    throw RangeError('Mesh stage')
  const limit=lighting?pass?.capacity??65536:65536
  for(const layer of layers){
    const reason=Object.keys(other).length?'stage':
      typeof camera!=='function'&&foreignView(camera)?'camera':unsupportedLayer(layer,camera,end-start,limit)
    // Incompatible viewports need the original owner to render the WHOLE
    // frame. Never paint a partial depth buffer and then splice in pixels.
    if(reason){
      if(typeof fallback==='function')return fallback(reason)
      throw RangeError('Mesh stage needs fallback: '+reason)
    }
  }
  if(typeof pass?.renderPose!=='function'||pass===renderer&&(lighting!=null||outline!=null))
    throw TypeError('Mesh stage pass')
  let {allowed,submit}=bindSubmission(ctx,host,{upload:true,live:true})
  if(!allowed||typeof ctx?.putImageData!=='function'||typeof ctx.createImageData!=='function')
    throw TypeError('Mesh stage canvas')
  let tracks=Array.from(layers,({mesh,track,offsetMs=0})=>{
    if(!mesh.slots&&!track)return null
    if(!mesh.slots||!Number.isSafeInteger(track?.count)||track.count<1||!(track.fps>0&&track.fps<=1000)||
       !Number.isFinite(track.fps)||typeof track.sample!=='function'||!Number.isFinite(offsetMs)||offsetMs<0)
      throw RangeError('Mesh stage track')
    return {sample:track.sample.bind(track),count:track.count,fps:track.fps,offsetMs}
  })
  const prefix=prefixCache===undefined?null:meshPrefix(prefixCache,tracks,scale,pass,renderer)
  const group=meshStageBatch(renderer,layers.map(({mesh,material,matrix})=>({mesh,material,matrix})),
    {start,end,batch,maxBatchBytes,maxBatchVertices:limit},prefix)
  let poses=[],rows=[],last=[],image,puts=0,frames=0,busy=false,dead=false,revision=0
  function draw(frame){
    if(dead)return false
    if(busy)throw Error('Nested mesh stage')
    const token=revision
    busy=true
    try{
      const ms=frame.elapsedMs
      if(!Number.isFinite(ms)||ms<0||frame.from)throw RangeError('Mesh stage time or blend')
      if(revision!==token)return false
      const view=typeof camera==='function'?camera(frame):camera
      if(revision!==token)return false
      if(foreignView(view))throw RangeError('Mesh stage camera')
      const {matrix,focal}=view
      if(revision!==token)return false
      for(let i=0;i<tracks.length;i++){
        const t=tracks[i]
        if(!t)continue
        const row=Math.floor((ms+t.offsetMs)*t.fps/1000+1e-6)%t.count
        if(!Number.isSafeInteger(row))throw RangeError('Mesh stage time')
        rows[i]=row
        const pose=t.sample(row)
        if(revision!==token)return false
        // A sampler can reuse the same decoder scratch for another layer.
        // Keep only this row, never a view pinning its complete motion file.
        if(!(pose instanceof Float32Array)||pose.length!==336)throw RangeError('Mesh stage row')
        poses[i]??=new Float32Array(336)
        poses[i].set(pose)
      }
      let painted=false
      pass.renderPose(null,frame,null,target=>{
        if(revision!==token)return
        if(painted)throw Error('Repeated mesh stage draw')
        group.draw(prefix?.projection(matrix)??matrix,focal,target,poses)
        painted=true
      },{scale,focal,lighting,outline})
      if(revision!==token)return false
      if(!painted)throw Error('Synchronous mesh stage pass required')
      if(!image){
        const next=ctx.createImageData(480,352)
        if(revision!==token)return false
        if(next?.data?.byteLength!==pixelBytes||next.data.BYTES_PER_ELEMENT!==1||
           (next.width??next.w??480)!==480||(next.height??next.h??352)!==352)
          throw RangeError('Mesh stage ImageData')
        if(revision!==token)return false
        image=next
      }
      const data=image.data
      if(revision!==token)return false
      data.set(renderer.pixels)
      if(revision!==token)return false
      ctx.putImageData(image,0,0)
      puts++
      if(revision!==token)return false
      submit?.()
      if(revision!==token)return false
      frames++
      const prior=last
      last=rows
      rows=prior
      return true
    }finally{busy=false}
  }
  return {draw,
    stats:()=>({frames,puts,scale,rows:last.slice(),batch:group.stats(),disposed:dead,
      ...prefix&&{prefix:prefix.stats()},
      imageBytes:image?.data.byteLength??0,wasmBytes:renderer?.memory.buffer.byteLength??0,
      poseBytes:poses?.reduce((n,p)=>n+(p?.byteLength??0),0)??0}),
    pressure(){
      if(dead)return
      revision++
      image=null
      poses=[]
      prefix?.release()
      group.pressure()
    },
    dispose(){
      if(dead)return
      dead=true
      revision++
      prefix?.release()
      group.dispose()
      submit=image=poses=tracks=camera=pass=renderer=ctx=lighting=outline=null
    }}
}
