import test from 'node:test'
import assert from 'node:assert/strict'
import {hurdle} from '../examples/stage-lab/hurdle.js'
import {rings} from '../examples/orbit.js'
import {transform} from '../lib/matrix.js'
import {auditGlb,parseGlb} from './glb-audit.mjs'
import {buildNativeGeometry,buildNativePrimitive,buildNativeMeshScene} from './native-geometry.mjs'

function fallback(result){
  assert.equal(result.fallback,'wasm')
  assert.ok(result.reason)
  for(const key of ['markup','wxss','files'])assert.ok(!(key in result))
}
test('Ink gallery is selected by clip, centered with two clear control bands',()=>{
  const demo=buildNativeGeometry()
  assert.deepEqual(demo.clips,['box','sphere','plane','line','point'])
  for(const type of demo.clips){
    assert.ok(demo.markup.includes('<'+type+' ink:if="{{clip===\''+type+'\'}}"'))
    assert.ok(demo.markup.includes('</text></'+type+'>'))
  }
  assert.equal(demo.markup.match(/stagemode="orbit"/g).length,5)
  assert.equal(demo.markup.match(/color:#00[\da-f]{2}00/g).length,5)
  assert.match(demo.markup,/geometry-width="0.48" geometry-height="0.48" geometry-depth="0.48"/)
  assert.match(demo.markup,/-ink-mesh-transform:rotateX\(-22deg\) rotateY\(35deg\)/)
  assert.match(demo.wxss,/left:32px;top:40px;width:416px;height:272px;/)
  assert.doesNotMatch(demo.wxss,/:root|url\(/)
  assert.doesNotMatch(demo.markup,/src=|<canvas|<script/)
  const points=JSON.parse(demo.markup.match(/points="([^"]+)"/)[1])
  assert.equal(points.length,24)
  assert.ok(points.every(p=>Math.abs(Math.hypot(...p)-rings[1][0])<1e-6))
  assert.ok(points.some(p=>p[2]>.01)&&points.some(p=>p[2]<-.01))
  assert.ok(demo.markup.includes('line-width="'+2*rings[1][1]+'" closed'))
})

test('standalone primitive validates dimensions, line point count, and XYZ before serialization',()=>{
  const shape={type:'line',points:[[0,1,-2],[1,-1,2]],width:.001,green:9}
  const {markup}=buildNativePrimitive(shape)
  assert.match(markup,/points="\[\[0,1,-2\],\[1,-1,2\]\]" line-width="0.001"/)
  assert.match(markup,/color:#000900/)
  assert.doesNotMatch(markup,/ink:if|closed/)
  const points=Array.from({length:128},(_,i)=>[i,-i,10000])
  assert.ok(buildNativePrimitive({...shape,points,closed:true,width:10000}).markup)
  for(const patch of [
    {type:'torus'},{width:0},{width:.0009},{width:10001},{green:256},{yaw:NaN},
    {closed:true},{points:[]},{points:points.concat([[0,0,0]])},
    {points:[[1,1,1],[1,1,1]]},{points:[[0,0,0],[0,0,Infinity]]},
    {points:[[0,0,0],[10001,0,0]]},{points:[[0,0,0],['0',1,2]]},
    {material:'glass'},{bindtap:'capture'},{pickFace:true}
  ])fallback(buildNativePrimitive({...shape,...patch}))
  fallback(buildNativePrimitive({type:'plane',width:1,height:1,depth:1}))
  fallback(buildNativePrimitive({type:'sphere',radius:-1}))
  fallback(buildNativePrimitive({type:'box',width:1,height:1}))
  fallback(buildNativePrimitive({type:'point',size:'7" />'}))
})

test('no arbitrary templates, URLs, binding injection, or accidental scene substitution',()=>{
  const {markup}=buildNativeGeometry({fallbackText:'<x> & "test"'})
  assert.ok(markup.includes('&lt;x&gt; &amp; &quot;test&quot;'))
  assert.doesNotMatch(markup,/<x>/)
  for(const fallbackText of ['{{clip}}','\u0000','   ','g'.repeat(65),null])
    fallback(buildNativeGeometry({fallbackText}))
  fallback(buildNativeGeometry({scene:'horse'}))
  fallback(buildNativeMeshScene({layers:[{mesh:hurdle()[0]}]},{src:'../../private.glb'}))
})

// Decode the actual binary, including any padding between consecutive views.
function read({json,bin},i){
  const a=json.accessors[i],view=json.bufferViews[a.bufferView]
  assert.equal(view.byteOffset%4,0)
  assert.ok(view.byteOffset+view.byteLength<=bin.length)
  const step=a.componentType===5126?4:2
  return Array.from({length:view.byteLength/step},(_,k)=>step===4?
    bin.readFloatLE(view.byteOffset+k*step):bin.readUInt16LE(view.byteOffset+k*step))
}
test('five real training hurdle parts share one self-contained native model and keep XYZ and tones',()=>{
  const layers=hurdle().map(mesh=>({mesh}))
  const {files,markup}=buildNativeMeshScene({layers})
  assert.deepEqual(Object.keys(files),['assets/geometry.glb'])
  assert.match(markup,/^<model [^>]*src="\/assets\/geometry.glb"/)
  const glb=files['assets/geometry.glb'],audit=auditGlb(glb),doc=parseGlb(glb)
  assert.equal(audit.ok,true)
  assert.deepEqual(audit.warn,[])
  assert.equal(audit.info.triangles,60)
  assert.equal(audit.info.primitives,5)
  assert.equal(doc.json.buffers[0].byteLength,doc.bin.length)
  const primitives=doc.json.meshes[0].primitives
  for(const [i,{attributes,material,indices}] of primitives.entries()){
    const {mesh}=layers[i],xyz=read(doc,attributes.POSITION),color=read(doc,attributes.COLOR_0)
    assert.equal(doc.json.materials[material].doubleSided,false)
    assert.equal(read(doc,indices).length,mesh.indices.length)
    for(const [j,src] of mesh.indices.entries()){
      const want=mesh.offset.map((d,k)=>Math.fround(mesh.vertices[src*4+k]+d))
      assert.deepEqual(xyz.slice(3*j,3*j+3),want)
      assert.deepEqual(color.slice(4*j,4*j+4),[0,Math.fround(mesh.vertices[src*4+3]/255),0,1])
    }
  }
  layers[0].mesh.vertices.fill(0)
  assert.deepEqual(glb,buildNativeMeshScene({layers:hurdle().map(mesh=>({mesh}))}).files['assets/geometry.glb'])
})
test('static row-major matrix, green LUT, face normals and mixed culling in submission order',()=>{
  const mesh={vertices:new Float32Array([0,0,0,1, 1,0,0,2, 0,1,0,3, 1,1,0,4]),
    indices:new Uint16Array([0,1,2, 1,3,2]),solid:3}
  const material=new Uint8Array(256)
  material.set([64,128,192,255],1)
  const layer={mesh,material,matrix:transform(1,2,-3,0,0,0,2)}
  const doc=parseGlb(buildNativeMeshScene({layers:[layer]}).files['assets/geometry.glb'])
  const [a,b]=doc.json.meshes[0].primitives
  assert.deepEqual([a,b].map(p=>doc.json.materials[p.material].doubleSided),[false,true])
  assert.deepEqual(read(doc,a.attributes.POSITION),[1,2,-3,3,2,-3,1,4,-3])
  assert.deepEqual(read(doc,b.attributes.POSITION),[3,2,-3,3,4,-3,1,4,-3])
  assert.deepEqual(read(doc,a.attributes.NORMAL).slice(0,3),[0,0,1])
  assert.deepEqual(read(doc,b.attributes.COLOR_0).slice(4,8),[0,1,0,1])
})
test('all layers fall back together for incompatible scenes, malformed data or excess size',()=>{
  const mesh=hurdle()[0]
  for(const bad of [{mesh,track:{}},{mesh,material:{alpha:.4}},{mesh,matrix:transform(NaN)},
    {mesh,viewport:{}},{asset:'character'},{mesh:{...mesh,slots:[]}},
    {mesh:{...mesh,offset:[1,2]}},{mesh:{...mesh,solid:4}},
    {mesh:{...mesh,indices:new Uint16Array([0,1,60]),solid:3}},
    {mesh:{...mesh,indices:new Uint16Array([1,1,1]),solid:0}},
    {mesh:{...mesh,indices:new Uint16Array(65535)}},
    {mesh:{...mesh,vertices:new Float32Array(65536*4)}}])
    fallback(buildNativeMeshScene({layers:[{mesh},bad]}))
  for(const scene of [null,{layers:[]},{layers:Array(65).fill({mesh})},
    {layers:[{mesh}],hotspots:[]},{layers:[{mesh}],camera:{mode:'head'}},
    {layers:[{mesh}],lighting:'outline'},{layers:[{mesh}],markers:[]}])
    fallback(buildNativeMeshScene(scene))
  mesh.vertices[3]=NaN
  fallback(buildNativeMeshScene({layers:[{mesh}]}))
})
test('largest allowed triangle list stays inside the 16-bit index and output budgets',()=>{
  const mesh=hurdle()[0]
  const indices=Uint16Array.from({length:65535},(_,i)=>mesh.indices[i%3])
  const {files}=buildNativeMeshScene({layers:[{mesh:{...mesh,indices,solid:indices.length}}]})
  const bytes=files['assets/geometry.glb'],doc=parseGlb(bytes)
  assert.ok(bytes.length<3*1024*1024)
  const primitive=doc.json.meshes[0].primitives[0]
  assert.equal(read(doc,primitive.indices).at(-1),65534)
  assert.equal(auditGlb(bytes).info.triangles,21845)
})
