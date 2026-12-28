import assert from 'node:assert/strict'
import test from 'node:test'
import {ropeCycle} from '../../examples/characters/misa-gym/rope-cache.js'

const limit=16*1024*1024
function fixture(){
  const pixels=new Uint8ClampedArray(new WebAssembly.Memory({initial:25}).buffer,960000,480*352*4)
  const cache=ropeCycle(limit),actor={descriptor:{abi:1}},view={yaw:0,matrix:[]},pose=new Float32Array(336)
  const get=i=>cache.get(actor,view,i,i,pose)
  const write=i=>cache.save(actor,view,i,i,pose,pixels)
  const save=i=>{assert.equal(get(i),undefined);write(i)}
  return {cache,pixels,get,save}
}

// Exercise the optional scanner only. No actor memory is given to this module.
function hook(t,callback){
  const Native=WebAssembly.Instance
  t.mock.method(WebAssembly,'Instance',function(module){
    const e=new Native(module).exports
    return {exports:callback(e)??e}
  })
}

for(const op of ['clear','stop'])for(const phase of ['construct','pack'])test(
  'a reentrant '+op+' during scanner '+phase+' cannot republish a retired cycle',t=>{
    const {cache,pixels,save}=fixture()
    hook(t,e=>{
      if(phase==='construct')cache[op]()
      else return {memory:e.memory,scan(){cache[op]();return e.scan()}}
    })
    save(0)
    save(1)
    if(phase==='pack')save(2)
    const {bytes,scanner,blocked}=cache.stats()
    assert.equal(bytes,0)
    assert.equal(scanner,null)
    assert.equal(blocked,op==='stop')
    assert.equal(pixels[0],0)
  })

for(const action of ['trap','detach on hit','detach on miss'])test(
  'optional scanner '+action+' retires storage without changing the original frame',t=>{
    const {cache,pixels,save,get}=fixture()
    let memory
    hook(t,e=>{
      memory=e.memory
      if(action==='trap')return {memory,scan(){throw new WebAssembly.RuntimeError('scanner trap')}}
    })
    save(0)
    save(1)
    assert.equal(cache.stats().scanner,'i64')
    pixels[0]=42
    if(action!=='trap')memory.grow(0)
    if(action==='detach on hit')assert.equal(get(1),undefined)
    else save(2)
    assert.equal(cache.stats().bytes,0)
    assert.equal(cache.stats().blocked,true)
    assert.equal(get(1),undefined)
    assert.equal(pixels[0],42)
  })
