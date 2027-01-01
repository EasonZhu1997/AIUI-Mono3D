// Preflight untrusted bytes BEFORE Three creates typed arrays, follows
// extension loaders, normalizes skin weights or traverses the node graph.
import {check,maxGLB,Problem} from './common.mjs'

const uint=n=>Number.isSafeInteger(n)&&n>=0
function entry(items,i,what){
  check(uint(i)&&items?.[i]&&typeof items[i]==='object','Bad '+what+' reference')
  return items[i]
}

export function container(bytes){
  check(bytes.length>=28&&bytes.length<=maxGLB&&bytes.readUInt32LE(0)===0x46546c67&&
    bytes.readUInt32LE(4)===2&&bytes.readUInt32LE(8)===bytes.length,'Expected a complete binary glTF 2.0 (max 64 MiB)')
  const len=bytes.readUInt32LE(12),start=28+len
  check(len<=8*1024*1024&&len%4===0&&start<=bytes.length&&bytes.readUInt32LE(16)===0x4e4f534a&&
    bytes.readUInt32LE(start-4)===0x004e4942&&bytes.readUInt32LE(start-8)===bytes.length-start&&
    bytes.length%4===0,'Expected one JSON (max 8 MiB) and one BIN chunk')
  let doc
  try{doc=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(20,start-8)))}
  catch{throw new Problem('Invalid GLB JSON')}
  check(doc?.asset?.version==='2.0'&&Array.isArray(doc.buffers)&&doc.buffers.length===1&&
    Array.isArray(doc.images??[])&&[...doc.buffers,...doc.images??[]].every(x=>x&&x.uri===undefined),
    'Use GLB 2.0 with one embedded buffer and no external resources or data URIs')
  const size=doc.buffers[0].byteLength
  check(uint(size)&&bytes.length-start-size>=0&&bytes.length-start-size<=3,'Invalid GLB buffer length')
  return {doc,start,size}
}

export function validate(bytes){
  const {doc,start,size}=container(bytes)
  for(const key of ['bufferViews','accessors','meshes','nodes','scenes','materials','textures','skins','animations'])
    check(Array.isArray(doc[key]??[]),'Expected GLB arrays')
  const {bufferViews,accessors,meshes,nodes,scenes,skins=[],animations=[]}=doc
  check(nodes?.length&&nodes.length<=4096&&meshes?.length&&scenes?.length===1&&
    (doc.scene??0)===0,'Export one populated scene with at most 4096 nodes')
  check((doc.extensionsRequired??[]).concat(doc.extensionsUsed??[]).every(x=>
    ['KHR_materials_unlit','KHR_mesh_quantization'].includes(x)),
    'Unsupported extension. Export uncompressed GLB without Draco, meshopt, KTX2 or instancing')
  const view=i=>entry(bufferViews,i,'bufferView')
  const acc=i=>entry(accessors,i,'accessor')
  for(const b of bufferViews){
    const offset=b.byteOffset??0,stride=b.byteStride
    check(b.buffer===0&&uint(offset)&&uint(b.byteLength)&&b.byteLength>0&&offset+b.byteLength<=size&&
      (stride===undefined||uint(stride)&&stride>=4&&stride<=252&&stride%4===0),'Invalid bufferView range or stride')
    check(!b.extensions,'Compressed buffer views (meshopt) are unsupported')
  }
  for(const img of doc.images??[]){
    view(img.bufferView)
    check(['image/png','image/jpeg'].includes(img.mimeType),'Use embedded PNG or JPEG textures')
  }
  check((doc.textures?.length??0)<=8,'Pack at most eight textures per GLB')
  for(const texture of doc.textures??[]){
    entry(doc.images,texture.source,'image')
    check(!texture.extensions,'Compressed textures are unsupported')
  }
  const width={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4}
  const components={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}
  const data=new DataView(bytes.buffer,bytes.byteOffset+start,size)
  let total=0
  for(const a of accessors){
    check(!a.sparse&&a.bufferView!==undefined,'Sparse or implicit accessors are unsupported')
    const b=view(a.bufferView),offset=a.byteOffset??0,base=(b.byteOffset??0)+offset
    const w=width[a.componentType],len=components[a.type]*w,stride=b.byteStride??len
    check(uint(a.componentType)&&uint(len)&&uint(a.count)&&a.count>0&&uint(offset)&&
      base%w===0&&offset%w===0&&len<=stride&&offset+(a.count-1)*stride+len<=b.byteLength,
      'Invalid accessor type, alignment or range')
    total+=a.count*len
    check(total<=128*1024*1024,'Too many expanded accessor bytes')
    if(a.componentType===5126){
      for(let i=0;i<a.count;i++)for(let k=0;k<len;k+=4)
        check(Number.isFinite(data.getFloat32(base+i*stride+k,true)),'Non-finite GLB value')
    }
  }

  function component(a,i,k=0){
    const b=view(a.bufferView),w=width[a.componentType]
    const at=(b.byteOffset??0)+(a.byteOffset??0)+i*(b.byteStride??w*components[a.type])+k*w
    if(a.componentType===5126)return data.getFloat32(at,true)
    const n=w===1?data.getUint8(at):w===2?data.getUint16(at,true):data.getUint32(at,true)
    return a.normalized?n/(w===1?255:65535):n
  }
  const root=entry(scenes,0,'scene')
  const seen=new Set()
  let faces=0,vertices=0,skinned=0
  function visit(index,depth){
    const node=entry(nodes,index,'node')
    check(!seen.has(index)&&depth<=128,'Repeated node, cyclic or too deep scene')
    seen.add(index)
    check(!node.extensions,'Node extensions and instancing are unsupported')
    for(const [name,length] of Object.entries({matrix:16,rotation:4,scale:3,translation:3})){
      const value=node[name]
      if(value!==undefined)check(Array.isArray(value)&&value.length===length&&value.every(Number.isFinite),
        'Invalid node transform')
    }
    if(node.rotation)check(Math.abs(Math.hypot(...node.rotation)-1)<.001,'Invalid node quaternion')
    if(node.matrix)check(!node.rotation&&!node.translation&&!node.scale&&node.matrix[3]===0&&node.matrix[7]===0&&
      node.matrix[11]===0&&node.matrix[15]===1,'Invalid affine node matrix or mixed TRS')
    const skin=node.skin===undefined?null:entry(skins,node.skin,'skin')
    if(skin){
      check(node.mesh!==undefined,'Skin without a mesh')
      skinned++
    }
    if(node.mesh!==undefined){
      for(const p of entry(meshes,node.mesh,'mesh').primitives){
        check(!p.extensions,'Unsupported primitive extension, including Draco compression')
        check((p.mode??4)===4,'Only TRIANGLES (mode 4) are supported. Triangulate lines, strips or fans first')
        check(!p.targets?.length,'Morph targets are not supported by this preview. Use npm run bake:glb')
        const attr=p.attributes,position=acc(attr.POSITION)
        check(position.type==='VEC3'&&[5120,5121,5122,5123,5126].includes(position.componentType),
          'Expected VEC3 positions')
        for(const [key,id] of Object.entries(attr)){
          check(acc(id).count===position.count,'Mismatched vertex attribute count')
          check(!/^(JOINTS|WEIGHTS)_(?!0$)/.test(key),'Only four joint influences per vertex are supported')
        }
        if(attr.COLOR_0!==undefined){
          const color=acc(attr.COLOR_0)
          check(['VEC3','VEC4'].includes(color.type)&&(color.componentType===5126||
            [5121,5123].includes(color.componentType)&&color.normalized),'Invalid vertex colors')
        }
        if(attr.TEXCOORD_0!==undefined)check(acc(attr.TEXCOORD_0).type==='VEC2','Invalid UVs')
        if(p.material!==undefined){
          const mat=entry(doc.materials,p.material,'material')
          const factor=mat.pbrMetallicRoughness?.baseColorFactor
          check(!factor||Array.isArray(factor)&&factor.length===4&&factor.every(x=>Number.isFinite(x)&&x>=0&&x<=1),
            'Invalid material base color')
          const texture=mat.pbrMetallicRoughness?.baseColorTexture
          if(texture){
            entry(doc.textures,texture.index,'texture')
            check((texture.texCoord??0)===0&&attr.TEXCOORD_0!==undefined&&!texture.extensions,
              'Expected base color UV set 0 without texture transforms')
          }
        }
        if(skin||attr.JOINTS_0!==undefined||attr.WEIGHTS_0!==undefined){
          check(skin&&attr.JOINTS_0!==undefined&&attr.WEIGHTS_0!==undefined,'Incomplete skin or joint weights')
          const joints=acc(attr.JOINTS_0),weights=acc(attr.WEIGHTS_0)
          check(joints.type==='VEC4'&&[5121,5123].includes(joints.componentType)&&!joints.normalized&&
            weights.type==='VEC4'&&(weights.componentType===5126||[5121,5123].includes(weights.componentType)&&weights.normalized),
            'Unsupported skin layout')
          // Three normalizes weights in place, replacing an all-zero row
          // with a full attachment to joint zero. Reject that before load.
          check(position.count<=65536,'Too many skinned vertices')
          for(let i=0;i<position.count;i++){
            let sum=0
            for(let k=0;k<4;k++){
              const weight=component(weights,i,k)
              check(component(joints,i,k)<skin.joints.length&&weight>=0&&weight<=1,'Invalid joint index or weight')
              sum+=weight
            }
            check(Math.abs(sum-1)<.02,'Invalid skin weight sum')
          }
        }
        let length=position.count
        if(p.indices!==undefined){
          const ix=acc(p.indices)
          check(ix.type==='SCALAR'&&[5121,5123,5125].includes(ix.componentType)&&!ix.normalized&&
            !view(ix.bufferView).byteStride,'Expected unsigned scalar triangle indices')
          length=ix.count
        }
        check(length%3===0,'Incomplete triangle')
        vertices+=position.count
        faces+=length/3
      }
    }
    for(const child of node.children??[])visit(child,depth+1)
  }
  for(const index of root.nodes)visit(index,0)
  check(faces>0,'No triangle mesh')
  for(const skin of skins){
    check(skin.joints.length>0&&skin.joints.every(j=>seen.has(j))&&new Set(skin.joints).size===skin.joints.length,
      'Invalid or detached skin joints')
    if(skin.inverseBindMatrices!==undefined){
      const a=acc(skin.inverseBindMatrices)
      check(a.type==='MAT4'&&a.componentType===5126&&a.count===skin.joints.length,'Invalid inverse bind matrices')
    }
  }
  const checkedTimes=new Set()
  for(const clip of animations){
    check(clip.channels?.length,'Empty animation')
    const targets=new Set()
    for(const {target,sampler} of clip.channels){
      const s=entry(clip.samplers,sampler,'animation sampler')
      const time=acc(s.input),values=acc(s.output)
      const key=target.node+'-'+target.path
      check(!targets.has(key)&&seen.has(target.node)&&!nodes[target.node].matrix&&
        ['translation','rotation','scale'].includes(target.path)&&
        ['LINEAR','STEP','CUBICSPLINE'].includes(s.interpolation??'LINEAR')&&
        time.type==='SCALAR'&&time.componentType===5126&&values.componentType===5126&&
        values.type===(target.path==='rotation'?'VEC4':'VEC3')&&
        values.count===time.count*(s.interpolation==='CUBICSPLINE'?3:1),'Unsupported animation track')
      targets.add(key)
      if(!checkedTimes.has(time)){
        let last=-1
        for(let i=0;i<time.count;i++){
          const tick=component(time,i)
          check(tick>=0&&tick>last,'Animation times must be nonnegative and increasing')
          last=tick
        }
        checkedTimes.add(time)
      }
    }
  }
  return {faces,vertices,skinned,skins:skins.length,clips:animations.length}
}
