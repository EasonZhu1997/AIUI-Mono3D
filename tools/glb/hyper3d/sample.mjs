// Original MIT fixture. A small survey robot made entirely from prismatic
// parts. No downloaded geometry, images, fonts or generated cloud content.
export function sample(){
  const doc={asset:{version:'2.0',generator:'Mono3D Surveyor (MIT)'},scene:0,
    scenes:[{nodes:[0]}],nodes:[{children:[],translation:[2,1,-3]}],
    buffers:[],bufferViews:[],accessors:[],meshes:[],materials:[]}
  const chunks=[]
  let offset=0
  function add(array,type,range){
    const bytes=Buffer.from(array.buffer)
    const pad=(4-bytes.length%4)%4
    chunks.push(bytes,Buffer.alloc(pad))
    const bufferView=doc.bufferViews.push({buffer:0,byteOffset:offset,byteLength:bytes.length})-1
    offset+=bytes.length+pad
    return doc.accessors.push({bufferView,type,count:type==='SCALAR'?array.length:array.length/3,
      componentType:type==='SCALAR'?5123:5126,...range})-1
  }
  function part(x,y,z,w,h,d,grey,corner=0,rotation=0){
    const a=w/2,b=h/2,c=corner
    const outline=c?[[-a+c,-b],[a-c,-b],[a,-b+c],[a,b-c],[a-c,b],[-a+c,b],[-a,b-c],[-a,-b+c]]:
      [[-a,-b],[a,-b],[a,b],[-a,b]]
    const n=outline.length,points=[],faces=[]
    // Split the side walls for hard normals.
    for(const z of [d/2,-d/2])for(const [x,y] of outline)points.push(x,y,z)
    for(let i=1;i<n-1;i++)faces.push(0,i,i+1,n,n+i+1,n+i)
    for(let i=0;i<n;i++){
      const p=points.length/3,l=outline[i],r=outline[(i+1)%n]
      points.push(...l,d/2,...l,-d/2,...r,-d/2,...r,d/2)
      faces.push(p,p+1,p+2,p,p+2,p+3)
    }
    const POSITION=add(Float32Array.from(points),'VEC3',{min:[-a,-b,-d/2].map(Math.fround),max:[a,b,d/2].map(Math.fround)})
    const indices=add(Uint16Array.from(faces),'SCALAR')
    const material=doc.materials.push({pbrMetallicRoughness:{baseColorFactor:[grey,grey,grey,1]}})-1
    const mesh=doc.meshes.push({primitives:[{attributes:{POSITION},indices,material}]})-1
    doc.nodes[0].children.push(doc.nodes.push({mesh,translation:[x,y,z],
      rotation:[0,0,Math.sin(rotation/2),Math.cos(rotation/2)]})-1)
  }
  part(0,.52,0,1.72,1.03,1.02,.83,.18)
  part(0,.52,.516,1.47,.74,.08,.006,.14)
  part(0,.36,.57,.23,.046,.04,.67)
  part(0,-.51,0,1.08,.87,.78,.54,.13)
  part(0,-.43,.405,.55,.26,.05,.06)
  part(-.08,-.43,.44,.27,.095,.03,.98)
  for(const side of [-1,1]){
    part(side*.37,.59,.57,.125,.25,.04,1)
    part(side*.91,.53,0,.18,.46,.53,.27)
    part(side*.735,-.48,0,.285,.61,.46,.74,0,side*.24)
    part(side*.325,-1.095,.087,.49,.29,.83,.32)
  }
  part(-.37,1.22,0,.072,.42,.075,.47,0,.22)
  part(-.42,1.45,0,.21,.21,.21,1,.056)
  part(0,-.42,-.47,.75,.61,.29,.19)
  doc.buffers.push({byteLength:offset})
  const bytes=Buffer.from(JSON.stringify(doc))
  const json=Buffer.concat([bytes,Buffer.alloc((4-bytes.length%4)%4,32)])
  const words=(...args)=>Buffer.from(Uint32Array.from(args).buffer)
  return Buffer.concat([words(0x46546c67,2,28+json.length+offset,json.length,0x4e4f534a),
    json,words(offset,0x004e4942),...chunks])
}
