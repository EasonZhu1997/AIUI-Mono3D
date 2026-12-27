import test from 'node:test'
import {createPlayback} from '../lib/playback.js'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Clock,plane} from './playback-fixtures.mjs'
import {createQualityEye} from '../lib/quality-eye.js'

const bytes=readFileSync(new URL('../examples/characters/misa-eye-v3/r2.wasm',import.meta.url))
const profile={character:'eye-v3',kernel:'r2',hz:40}
function fixture(t){
  const host=new Clock(),frames=[],angles=[],errors=[]
  const p=createQualityEye(plane(),{profile,host,ownsSurface:true,read:()=>bytes,view:{turn:1},
    onSubmit(f){frames.push(f.clip.id);angles.push(f.yaw)},onError:e=>errors.push(e.message)})
  t.after(()=>p.dispose())
  p.play(0)
  host.nowMs=100
  return {host,p,frames,angles,errors}
}

for(const method of ['now','clearTimeout','cancelAnimationFrame','clip']){
  test('only the newer motion survives a selection from '+method,t=>{
    const {host,p,frames,angles,errors}=fixture(t)
    let nested,source=1
    const cut=()=>{if(nested===undefined)nested=p.play(6)}
    if(method==='clip')source={get id(){cut();return 1}}
    else{
      const fn=host[method]
      host[method]=function(...args){
        host[method]=fn
        const result=fn.apply(host,args)
        cut()
        return result
      }
    }
    assert(!p.play(source))
    assert(nested)
    assert.deepEqual(errors,[])
    assert.deepEqual(frames,[0,6])
    assert.deepEqual(angles,[0,.1])
    host.wake()
    assert.deepEqual(frames,[0,6,6])
    assert(host.timer&&host.raf)
  })
}

for(const method of ['setTimeout','requestAnimationFrame']){
  test('dispose during '+method+' registration retires even a late zero handle',t=>{
    const {host,p,errors}=fixture(t)
    const register=host[method]
    host[method]=function(...args){
      host[method]=register
      p.dispose()
      return register.apply(host,args)
    }
    assert(!p.play(1))
    assert.equal(p.stats().state,'disposed')
    assert.deepEqual(errors,[])
    assert(!host.timer&&!host.raf)
  })
}

test('hide while cancelling a timer preserves the existing clip on resume',t=>{
  const {host,p,frames,angles}=fixture(t)
  const clear=host.clearTimeout
  host.clearTimeout=function(id){
    host.clearTimeout=clear
    clear.call(host,id)
    p.hide()
  }
  assert(!p.play(1))
  assert(!host.raf&&!host.timer)
  p.show()
  assert.deepEqual(frames,[0,0])
  assert.deepEqual(angles,[0,.1])
})

const looping={id:0,count:60,fps:60}
test('a clock reading returned after reselection cannot roll back the new timeline',t=>{
  const host=new Clock(),rows=[]
  const p=createPlayback({host,hz:40,draw:f=>{rows.push([f.clip.id,f.elapsedMs])}})
  t.after(()=>p.dispose())
  p.play(looping)
  host.nowMs=100
  host.now=function(){
    delete host.now
    const sample=this.nowMs
    this.nowMs+=80
    p.play({...looping,id:1})
    return sample
  }
  p.play({...looping,id:2})
  assert.equal(p.elapsedMs,0)
  host.wake()
  assert.deepEqual(rows,[[0,0],[1,0],[1,25]])
  assert.equal(p.hz,40)
})

for(const point of ['retry','warm','idle','end','pacer']){
  test('reselection in the '+point+' clock sample leaves the newer handles and budget intact',t=>{
    const host=new Clock(),rows=[]
    function replace(){
      delete host.now
      p.play({...looping,id:1})
      return host.nowMs
    }
    const p=createPlayback({host,hz:40,adaptive:point==='pacer',onDemand:point==='idle',
      sustainedLoad:point==='end'||point==='idle',
      draw(f){
        rows.push(f.clip.id)
        if(f.clip.id===0&&point==='retry'){host.now=replace;throw Error('retry')}
        return {hit:true}
      },warm(){if(point==='warm')host.now=replace},
      onSubmit(f){
        if(f.clip.id!==0)return
        if(point==='idle'||point==='pacer'||(point==='end'&&f.ended))host.now=replace
      }})
    t.after(()=>p.dispose())
    p.play({...looping,count:point==='idle'?1:60,loop:point!=='end',durationMs:point==='end'?25:1000})
    if(point==='end'||point==='warm')host.wake()
    assert.equal(rows.at(-1),1)
    assert.equal(p.stats().state,'running')
    assert(host.timer&&host.raf)
    host.wake()
    assert.equal(rows.at(-1),1)
    assert.equal(p.hz,40)
  })
}
