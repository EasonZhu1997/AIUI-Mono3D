import test from 'node:test'
import assert from 'node:assert/strict'
import {createLighting} from '../../lib/lighting.js'

const indices=new Uint16Array([0,1,2])
const triangle=()=>new Float32Array([0,0,0,100, 1,0,0,200, 0,2,0,0])
const key=[0,0,3,.75],fill=[0,4,3,.5],back=[0,0,-1,10]
const rig={ambient:.25,lights:[key,fill,back]}

test('normalized independent directional lights, clamping, transparent vertices and winding',()=>{
  const {apply,bytes}=createLighting(3)
  assert.equal(bytes,72)
  for(const [lights,value] of [[[],25],[[key],100],[[fill],55],[rig.lights,130]]){
    const v=triangle()
    apply(v,indices,{ambient:.25,lights})
    assert.deepEqual(v,new Float32Array([0,0,0,value, 1,0,0,Math.min(255,2*value), 0,2,0,0]))
  }
  const v=triangle()
  apply(v,new Uint16Array([2,1,0]),{ambient:0,lights:[key]})
  assert.equal(v[3],1)
  apply(v,new Uint16Array([0,0,0]),{ambient:2,lights:[key]})
  assert.equal(v[3],2)
})

test('area-weighted normals follow the pose and do not leak between calls',()=>{
  const {apply}=createLighting(4),faces=new Uint16Array([0,1,2,0,2,3])
  for(const h of [2,-2,0,2]){
    const v=new Float32Array([...triangle(),0,0,h,100])
    apply(v,faces,{ambient:.5,lights:[[1,0,0,1]]})
    assert.equal(v[3],Math.fround(100*(.5+Math.max(0,h/Math.hypot(1,h)))))
    assert.equal(v[7],100)
    assert.equal(v[15],h>0?150:50)
  }
})

test('two lights retain the sequential sums at a Float32 rounding boundary',()=>{
  const {apply}=createLighting(3)
  const mid=1+2**-24,half=2**-53
  // mid rounds to 1 as a Float32. Adding half twice rounds away each
  // increment in Float64, but grouping the two small terms first does not.
  for(const [ambient,a,b,expected] of [
    [mid,half,half,1],[half,mid,half,1],[half,half,mid,1+2**-23]
  ]){
    const v=triangle()
    v[3]=1
    apply(v,indices,{ambient,lights:[[0,0,1,a],[0,0,1,b]]})
    assert.equal(v[3],expected)
  }
})

test('a light pair tracks mutable meshes, shared storage, rebinding and nested calls',()=>{
  const {apply,bytes}=createLighting(4),memory=new WebAssembly.Memory({initial:1})
  const a=[.85,.33,-.38,1.02],b=[-.82,-.1,-.58,.84],zero=[1,0,0,0]
  assert.equal(bytes,96)
  for(const [at,h,faces] of [[96,2,[0,1,2,0,2,3]],[96,-2,[2,1,0,0,3,2]],
                            [128,0,[0,0,0]],[128,1,[2,1,0]]]){
    const v=new Float32Array(memory.buffer,16,16),ix=new Uint16Array(memory.buffer,at,faces.length)
    v.set([...triangle(),0,0,h,37])
    v[11]=.75
    ix.set(faces)
    a[1]+=h/10
    const expected=v.slice()
    // A zero-power third light selects the general loop.
    apply(expected,ix,{ambient:.47,lights:[a,b,zero]})
    const lights=[a,b]
    Object.defineProperty(lights,1,{get(){
      const nested=triangle()
      apply(nested,indices,{ambient:.25,lights:[key,fill]})
      assert.equal(nested[3],130)
      return b
    }})
    apply(v,ix,{ambient:.47,lights})
    assert.deepEqual(v,expected)
    assert.equal(v[11],.75)
    assert.deepEqual([...ix],faces)
    if(!h)memory.grow(0)
  }
})

test('bad descriptors, aliased data and out-of-range indices cannot partially shade a mesh',()=>{
  assert.throws(()=>createLighting(-1),RangeError)
  const {apply}=createLighting(3),v=triangle()
  for(const lights of [[[0,0,0,1]],[[1,0,1,-1]],[[Infinity,0,0,1]],[[1,2,3]],null])
    assert.throws(()=>apply(v,indices,{ambient:1,lights}),RangeError)
  for(const idx of [new Uint16Array([...indices,2,3,5]),indices.subarray(1),new Uint16Array(v.buffer,0,3)])
    assert.throws(()=>apply(v,idx,rig),RangeError)
  assert.throws(()=>apply(v,indices,{...rig,ambient:NaN}),RangeError)
  assert.throws(()=>apply(new Float32Array(16),indices,rig),RangeError)
  assert.deepEqual(v,triangle())
  v[11]=Infinity
  assert.throws(()=>apply(v,indices,rig),RangeError)
  assert.equal(v[3],100)
})
