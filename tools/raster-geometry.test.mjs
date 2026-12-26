import test from 'node:test'
import assert from 'node:assert/strict'
import {createTubes} from '../lib/tubes.js'
import {reducePatch} from '../lib/lod.js'
import {createSpatialLayer} from '../lib/spatial.js'
import {transform} from '../lib/matrix.js'

test('a closed two-face collapse cannot pass an odd target',()=>{
  const vertices=[1,1,1,-1,-1,1,-1,1,-1,1,-1,-1]
  const faces=[0,1,2,0,3,1,0,2,3,1,3,2]
  assert.equal(reducePatch(vertices,faces,3).indices.length/3,4)
  assert.equal(reducePatch(vertices,faces,2).indices.length/3,2)
  assert.equal(reducePatch(vertices,faces,5).indices.length/3,4)
})

test('offline LOD preserves pins, orientation and direct source roots on a regular patch',()=>{
  const n=20,xyz=[],faces=[],locked=[0,n-1,n*n-n,n*n-1]
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const k=n*y+x
    xyz.push(x,y,.001*Math.cos(x+y))
    if(x&&y)faces.push(k-n-1,k-n,k,k-n-1,k,k-1)
  }
  const points=Float32Array.from(xyz),input=Uint16Array.from(faces)
  for(const target of [600,361,100]){
    const result=reducePatch(points,input,target,{locked})
    const {indices,sources,root}=result
    assert.equal(indices.length/3,target)
    assert.deepEqual(result,reducePatch(points,input,target,{locked}))
    for(const pin of locked)assert.equal(root[pin],pin)
    for(const v of root)assert.equal(root[v],v)
    const mapped=[]
    for(let i=0;i<faces.length;i+=3){
      const a=root[faces[i]],b=root[faces[i+1]],c=root[faces[i+2]]
      if(a===b||a===c||b===c)continue
      mapped.push(a,b,c)
      const dx=v=>xyz[v*3]-xyz[a*3],dy=v=>xyz[v*3+1]-xyz[a*3+1]
      assert(dx(b)*dy(c)>dx(c)*dy(b))
    }
    assert.deepEqual(indices.map(i=>sources[i]),mapped)
    assert.deepEqual(Array.from(input),faces)
  }
})

test('stale edge candidates do not cross targets or merge disconnected components',()=>{
  const xyz=[0,0,0,1,0,0,1,1,0,0,1,0, 0,0,0,1,0,0,1,1,0,0,1,0]
  const faces=[0,1,2,0,2,3,4,5,6,4,6,7]
  for(const target of [1,2,3,4]){
    const {root,indices}=reducePatch(xyz,faces,target,{locked:[0,4]})
    assert(indices.length/3>=target&&indices.length<=faces.length)
    assert(root.every((v,i)=>Math.floor(i/4)===Math.floor(v/4)))
  }
  assert.throws(()=>reducePatch(xyz,faces,1,{locked:[8]}),/index/)
  assert.throws(()=>reducePatch(xyz,faces,1,{edgeWeight:Infinity}),/target/)
})

test('invalid paths or capacity failures never partially append to committed geometry',()=>{
  const m=transform(),path=[0,0,-2,.05,0,-2],ctx={
    save(){},restore(){},stroke(){},beginPath(){},moveTo(){},lineTo(){}
  }
  const t=createTubes(2,250)
  t.path(path,m,.1)
  for(const x of [NaN,Infinity,-Infinity]){
    assert.throws(()=>t.path([...path,.1,x,-2],m,.1),/point/)
    assert.throws(()=>t.path(path,[...m.slice(0,11),x],.1),/matrix/)
    assert.throws(()=>t.path(path,m,x),/path/)
    assert.equal(t.draw(ctx),1)
  }
  assert.throws(()=>t.path([...path,.1,.1,-2],m,.1),/capacity/)
  assert.throws(()=>t.path(path,m,.1,125,true),/capacity/)
  assert.equal(t.draw(ctx),1)
  t.path(path,m,.1)
  assert.equal(t.draw(ctx),2)
})

test('3DoF lookahead recovers explicitly, forgets stale spares and skips stationary views',()=>{
  const width=200,height=256,tileBytes=4*width*height
  let submissions=0,allocations=0,fail=false
  const ctx={clearRect(){},drawImage(){},save(){},restore(){},createPattern(){return {}},
    setTransform(){},fillRect(){},flush(){submissions++}}
  const layer=createSpatialLayer(ctx,{x:20,y:20,width,height},{
    view:()=>transform(0,0,0,0,.12),
    surface(){
      allocations++
      if(fail)throw Error('spare unavailable')
      return {getContext:()=>({putImageData(){},flush(){}})}
    }
  })
  layer.upload({})
  layer.compose();layer.compose()
  assert.equal(submissions,1)
  layer.prepare({},1)
  assert.equal(layer.stats().bytes,2*tileBytes)
  layer.pressure()
  assert.equal(layer.stats().bytes,0)
  assert(layer.stats().blocked)
  assert(!layer.use(1))
  layer.prepare({},2)
  assert.equal(allocations,2)
  assert(layer.resume())
  fail=true
  for(let i=0;i<10;i++)layer.prepare({},3)
  assert.equal(allocations,3)
  assert.match(layer.stats().lastError,/spare/)
  fail=false
  assert(layer.resume())
  layer.prepare({},4)
  assert(layer.use(4))
  layer.compose()
  assert.equal(submissions,2)
  assert.equal(layer.stats().peak,2*tileBytes)
  layer.dispose();layer.dispose()
  assert(layer.stats().disposed&&!layer.resume())
  assert.equal(layer.stats().bytes,0)
  layer.upload({});layer.compose()
  assert.equal(submissions,2)
})
