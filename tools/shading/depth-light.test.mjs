import test from 'node:test'
import assert from 'node:assert/strict'
import {createLighting} from '../../lib/lighting.js'
import {transform} from '../../lib/matrix.js'
import {fixture} from './fixture.mjs'

const shader=createLighting(3)
const mesh={vertices:4096,count:3,indices:8192,length:3}
const source=[-.5,-.5,0,100, .5,-.5,0,100, 0,.5,0,100]
const rig={shader,ambient:.25,lights:[[0,0,1,.5],[0,4,3,.5]]}
function pose(r){
  const v=new Float32Array(r.memory.buffer,mesh.vertices,12)
  v.set(source)
  new Uint16Array(r.memory.buffer,mesh.indices,3).set([0,1,2])
  return v
}

for(const scale of [1,2])test('optional draw shader follows eye rotation, scale and mirrored winding at '+scale+'x',async()=>{
  const r=await fixture()
  for(const [matrix,space,want] of [
    [transform(0,0,-2),'model',105],
    [transform(0,0,-2,0,Math.PI/3),'model',105],
    [transform(0,0,-2,0,Math.PI/3),'eye',65],
    [[1,0,0,0, 0,2,0,0, 0,-1,3,-2],'eye',25+100/Math.sqrt(5)+100/Math.sqrt(5)],
    [[-1,0,0,0, 0,1,0,0, 0,0,1,-2],'eye',25],
    [transform(0,0,-2),null,100]
  ]){
    r.begin(scale)
    const v=pose(r)
    r.draw(mesh,matrix,256,space?{...rig,space}:undefined)
    assert.equal(v[3],Math.fround(want))
    assert(r.finish()>0)
    assert.equal(r.pixels[4*(176*480+240)+1],Math.trunc(Math.fround(want)))
    r.memory.grow(0)
  }
})

test('projection, mesh and lighting errors never apply half a shader',async()=>{
  const r=await fixture(),m=transform(0,0,-2)
  r.begin()
  for(const [changes,lighting] of [[{},rig],[{indices:4104},rig],[{vertices:r.out},rig],
    [{},{...rig,space:'view'}],[{},{...rig,lights:[[1,0,0,-1]]}]]){
    const v=pose(r),lens=lighting===rig&&!Object.keys(changes).length?0:256
    assert.throws(()=>r.draw({...mesh,...changes},m,lens,lighting),RangeError)
    assert.deepEqual([...v],source)
  }
  assert.equal(r.finish(),0)
})

test('dual lighting uses all 16 index bits and rejects a truncated pose before shading',()=>{
  const last=65535,n=last+1,{apply,bytes}=createLighting(n)
  assert.equal(bytes,n*24)
  const src=new Float32Array(n*4),ix=new Uint16Array([0,1,2,0,1,last])
  src.set([0,0,0,100, 1,0,0,100, 0,1,0,.75])
  src.set([0,1,0,100],last*4)
  const short=src.subarray(0,last*4)
  assert.throws(()=>apply(short,ix,rig),/lighting index/)
  assert.equal(short[3],100)
  for(const space of ['model','eye']){
    const m=transform(0,0,-2,0,Math.PI/3),v=src.slice(),expected=src.slice()
    apply(expected,ix,{...rig,space,lights:[...rig.lights,[1,0,0,0]]},m)
    apply(v,ix,{...rig,space},m)
    assert.deepEqual(v,expected)
    assert.equal(v[last*4+3],space==='eye'?65:105)
    assert.equal(v[11],.75)
  }
})
