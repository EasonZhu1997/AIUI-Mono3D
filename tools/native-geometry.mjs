// Build-time adapters for Ink >= 0.22. The page owns selection, scene lights
// and host routing. A preview uses Ink's fit camera, not the software lens.
import {rings,pose} from '../examples/orbit.js'
import {transform} from '../lib/matrix.js'

const wxss='.m3d-preview{position:absolute;left:32px;top:40px;width:416px;height:272px;}'+
  '.m3d-unavailable{color:#00ff00;font-size:18px;}'
const modelPath='assets/geometry.glb'
const check=(ok,reason)=>{if(!ok)throw new RangeError(reason)}
function fields(data,keys,reason){
  check(data&&typeof data==='object'&&[null,Object.prototype].includes(Object.getPrototypeOf(data))&&
    Object.keys(data).every(k=>keys.includes(k)),reason)
}
function attempt(build){
  try{return build()}catch(error){
    if(!(error instanceof RangeError))throw error
    return {fallback:'wasm',reason:error.message}
  }
}
function preview(type,attributes,options,condition=''){
  fields(options,['fallbackText'],'preview options')
  const {fallbackText='3D unavailable'}=options
  // XML escaping alone does not neutralize Ink data bindings.
  check(typeof fallbackText==='string'&&fallbackText.trim()&&fallbackText.length<=64&&
    !/[{}\x00-\x1f]/.test(fallbackText),'fallback text')
  const text=fallbackText.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replaceAll('"','&quot;').replaceAll("'",'&apos;')
  return '<'+type+condition+' class="m3d-preview" width="416" height="272" stagemode="orbit" '+
    attributes+'><text class="m3d-unavailable">'+text+'</text></'+type+'>'
}
function size(n){
  check(Number.isFinite(n)&&n>=.001&&n<=10000,'geometry dimension')
  return n
}
function vector(v){
  return Array.isArray(v)&&v.length===3&&[v[0],v[1],v[2]].every(n=>Number.isFinite(n)&&Math.abs(n)<=10000)
}
// Geometry dimensions are scene units. Keep points in XYZ, with positive Y
// up and +Z towards the viewer. Never trust Ink's invalid-input defaults.
function primitive(shape,options,select){
  const {type,green=222,tilt=0,yaw=0}=shape??{}
  const keys=['type','green','tilt','yaw']
  check(Number.isInteger(green)&&green>=1&&green<=255,'green intensity')
  check([tilt,yaw].every(a=>Number.isFinite(a)&&Math.abs(a)<=360),'orientation')
  let attributes=''
  switch(type){
    case 'box':
    case 'plane':
      fields(shape,keys.concat('width','height',type==='box'?['depth']:[]),'surface options')
      attributes='geometry-width="'+size(shape.width)+'" geometry-height="'+size(shape.height)+'"'
      if(type==='box')attributes+=' geometry-depth="'+size(shape.depth)+'"'
      break
    case 'point':
    case 'sphere': {
      const field=type==='sphere'?'radius':'size'
      fields(shape,keys.concat(field),'round geometry options')
      attributes=field+'="'+size(shape[field])+'"'
      break
    }
    case 'line': {
      fields(shape,keys.concat('points','width','closed'),'line options')
      const {points,closed=false}=shape
      check(typeof closed==='boolean'&&Array.isArray(points)&&points.length>=(closed?3:2)&&
        points.length<=128,'line count')
      const list=Array.from(points,p=>{
        check(vector(p),'line position')
        return [p[0],p[1],p[2]].map(Math.fround)
      })
      const distinct=new Set(list.map(p=>p.join(',')))
      check(distinct.size>=(closed?3:2),'line extent')
      attributes='points="'+JSON.stringify(list)+'" line-width="'+size(shape.width)+'"'+(closed?' closed':'')
      break
    }
    default: throw new RangeError('unsupported geometry')
  }
  const rotate=tilt||yaw?';-ink-mesh-transform:rotateX('+tilt+'deg) rotateY('+yaw+'deg)':''
  attributes+=' style="color:#00'+green.toString(16).padStart(2,'0')+'00'+rotate+'"'
  const condition=select?' ink:if="{{clip===\''+type+'\'}}"':''
  return preview(type,attributes,options,condition)
}

export function buildNativePrimitive(shape,options={}){
  return attempt(()=>({markup:primitive(shape,options,false),wxss}))
}

// One static loop of examples/tubes.js, sampled in its original pose. The
// full moving gyroscope and its depth lighting stay with the original player.
function orbitLine(){
  const [radius,tube,green]=rings[1],m=pose(1,0)
  const points=Array.from({length:24},(_,i)=>{
    const a=2*Math.PI*i/24,x=radius*Math.cos(a),y=radius*Math.sin(a)
    return [0,4,8].map(j=>m[j]*x+m[j+1]*y)
  })
  return {type:'line',points,width:2*tube,green,closed:true}
}
export function buildNativeGeometry(options={}){
  return attempt(()=>{
    const shapes=[
      // Same dimensions and initial orientation as the native cube example.
      {type:'box',width:.48,height:.48,depth:.48,tilt:-22,yaw:35},
      {type:'sphere',radius:.38,green:190},
      {type:'plane',width:1,height:.6,tilt:35,yaw:-18,green:155},
      orbitLine(),
      {type:'point',size:.19,green:255}
    ]
    const markup=shapes.map(shape=>primitive(shape,options,true)).join('')
    return {markup,wxss,clips:shapes.map(s=>s.type)}
  })
}

// Small self-contained glTF 2.0 writer. Each accessor starts on a 4-byte
// boundary. Keep one model so overlapping parts share the host depth buffer.
function pack(primitives,accessors,bufferViews,chunks,byteLength){
  const materials=[false,true].map(doubleSided=>({doubleSided,
    pbrMetallicRoughness:{baseColorFactor:[0,1,0,1],metallicFactor:0,roughnessFactor:1}}))
  const doc={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
    meshes:[{primitives}],materials,accessors,bufferViews,buffers:[{byteLength}]}
  const json=Buffer.from(JSON.stringify(doc)),padded=(json.length+3)&~3
  const header=Buffer.alloc(20+padded+8,32)
  header.write('glTF')
  header.writeUInt32LE(2,4)
  header.writeUInt32LE(header.length+byteLength,8)
  header.writeUInt32LE(padded,12)
  header.write('JSON',16)
  json.copy(header,20)
  header.writeUInt32LE(byteLength,20+padded)
  header.writeUInt32LE(0x004e4942,24+padded)
  return Buffer.concat([header,...chunks])
}
function normal(a,b,c){
  const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2]
  const u=c[0]-a[0],v=c[1]-a[1],w=c[2]-a[2]
  const n=[y*w-z*v,z*u-x*w,x*v-y*u],length=Math.hypot(...n)
  check(length>0,'degenerate triangle')
  return n.map(component=>component/length)
}

// Static lib/mesh-batch.js layers, also accepting stage-lab staticMeshes
// offsets. Bound both source work and expanded corners across the model.
function encode(scene){
  fields(scene,['layers'],'unsupported scene or interaction')
  const {layers}=scene
  check(Array.isArray(layers)&&layers.length>0&&layers.length<=64,'layer count')
  const primitives=[],chunks=[],accessors=[],bufferViews=[]
  let sourceCount=0,corners=0,byteLength=0,lit=false
  function add(array,type,bounds){
    const index=bufferViews.length,bytes=Buffer.alloc((array.byteLength+3)&~3)
    const indices=type==='SCALAR'
    for(let i=0;i<array.length;i++){
      if(indices)bytes.writeUInt16LE(array[i],2*i)
      else bytes.writeFloatLE(array[i],4*i)
    }
    chunks.push(bytes)
    bufferViews.push({buffer:0,byteOffset:byteLength,byteLength:array.byteLength,target:indices?34963:34962})
    accessors.push({bufferView:index,componentType:indices?5123:5126,
      count:array.length/(indices?1:type==='VEC3'?3:4),type,...bounds})
    byteLength+=bytes.length
    return index
  }
  for(const layer of layers){
    fields(layer,['mesh','matrix','material'],'unsupported layer or motion')
    const {mesh,matrix=transform(),material}=layer
    fields(mesh,['vertices','indices','solid','offset'],'unsupported mesh or rig')
    const {vertices,indices,solid=0,offset=[0,0,0]}=mesh
    check(vertices instanceof Float32Array&&vertices.length>0&&
      vertices.length%4===0&&indices instanceof Uint16Array&&indices.length>0&&indices.length%3===0&&
      Number.isInteger(solid)&&solid>=0&&solid<=indices.length&&solid%3===0,'mesh format')
    sourceCount+=vertices.length/4
    check(sourceCount<=65536,'scene vertex budget')
    corners+=indices.length
    check(corners<=65535,'scene triangle budget')
    check((Array.isArray(matrix)||matrix instanceof Float32Array||matrix instanceof Float64Array)&&
      matrix.length===12&&Array.from(matrix).every(Number.isFinite)&&vector(offset),'mesh transform')
    check(material===undefined||material instanceof Uint8Array&&material.length===256&&!material[0],
      'unsupported material')
    const points=[]
    for(let i=0;i<vertices.length;i+=4){
      const g=vertices[i+3]
      check(g>=0&&g<=255&&(!material||Number.isInteger(g)),'mesh tone')
      const [x,y,z]=offset.map((n,k)=>Math.fround(vertices[i+k]+n))
      const p=[0,4,8].map(k=>Math.fround(matrix[k]*x+matrix[k+1]*y+matrix[k+2]*z+matrix[k+3]))
      check(vector(p),'mesh position')
      points.push([...p,(material?material[g]:g)/255])
    }
    // Mono3D culls only the solid prefix. Split there without reordering.
    for(const [start,end,side] of [[0,solid,0],[solid,indices.length,1]]){
      if(start===end)continue
      const count=end-start,positions=new Float32Array(count*3),normals=new Float32Array(count*3)
      const colors=new Float32Array(count*4),order=new Uint16Array(count)
      const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
      for(let i=start;i<end;i+=3){
        const triangle=[points[indices[i]],points[indices[i+1]],points[indices[i+2]]]
        check(triangle.every(Boolean),'mesh index')
        const n=normal(...triangle)
        for(let j=0;j<3;j++){
          const p=triangle[j],at=i-start+j
          order[at]=at
          normals.set(n,at*3)
          colors.set([0,p[3],0,1],at*4)
          lit||=p[3]>0
          for(let k=0;k<3;k++){
            positions[at*3+k]=p[k]
            min[k]=Math.min(min[k],p[k])
            max[k]=Math.max(max[k],p[k])
          }
        }
      }
      primitives.push({attributes:{POSITION:add(positions,'VEC3',{min,max}),
        NORMAL:add(normals,'VEC3'),COLOR_0:add(colors,'VEC4')},indices:add(order,'SCALAR'),material:side})
    }
  }
  check(lit,'unlit geometry')
  return pack(primitives,accessors,bufferViews,chunks,byteLength)
}

export function buildNativeMeshScene(scene,options={}){
  return attempt(()=>{
    const markup=preview('model','src="/'+modelPath+'"',options)
    const glb=encode(scene)
    return {markup,wxss,files:{[modelPath]:glb}}
  })
}
