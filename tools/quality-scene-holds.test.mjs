import test from 'node:test'
import assert from 'node:assert/strict'
import {createPlayback} from '../lib/playback.js'
import {createMono3DPlayer} from '../lib/scene.js'
import {createGym} from '../examples/characters/misa-gym/gym.js'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {Clock,plane} from './playback-fixtures.mjs'

test('onHold only covers a skipped repeat, never a retry, unchanged draw or stale callback',()=>{
  const host=new Clock(),seen=[],errors=[],clip={count:10,fps:40,poseKey:()=>1}
  let attempts=0
  const p=createPlayback({host,hz:40,
    draw(){
      attempts++
      if(attempts===1)return false
      return {unchanged:true}
    },
    onHold(frame){
      seen.push(frame.row)
      if(seen.length===1)throw Error('observer')
      p.dispose()
    },
    onError:(e,s)=>errors.push([e.message,s.phase,s.consecutive,s.fatal])})
  p.play(clip)
  host.wake()
  assert.equal(p.stats().unchanged,1)
  assert.equal(p.stats().submissions,0)
  assert.deepEqual(seen,[])
  host.wake()
  assert.deepEqual(errors,[['observer','onHold',0,false]])
  const stale=host.timer.fn
  host.wake()
  stale()
  // Playback anchors source time at the first successful retry.
  assert.deepEqual(seen,[1,2])
  assert.equal(p.stats().skipped,2)
  assert.equal(attempts,2)
  assert(!host.timer&&!host.raf)
})

test('a new play owns the next deadline even when a skipped-frame observer throws',()=>{
  const host=new Clock(),rows=[]
  const p=createPlayback({host,hz:40,draw:f=>{rows.push([f.clip.id,f.row])},
    onHold(){p.play({id:'new',count:8,fps:40});throw Error('stale hold')}})
  p.play({id:'old',count:8,fps:40,poseKey:()=>1})
  const stale=host.timer.fn
  host.wake();stale();host.wake()
  assert.deepEqual(rows,[['old',0],['new',0],['new',1]])
  assert.equal(p.stats().errors,0)
  p.dispose()
  assert(!host.timer&&!host.raf)
})

const scene={
  camera:{mode:'simulate'},layers:[{asset:'songfeng',clip:'taichi'}],
  hotspots:[{id:0,x:220,y:156,width:40,height:40,dwellMs:24}],
  markers:[{clip:'taichi',id:'begin',row:0},{clip:'taichi',id:'step',row:1},
           {clip:'jog',id:'begin',row:0}],
  triggers:[{from:'taichi',marker:'step',clip:'jog'},{key:'Enter',clip:'taichi'}]
}

test('real adaptive Gym holds, lost uploads and retained zero turns keep one input and source cursor',async t=>{
  const {meta,files}=gymAssets(),read=id=>files[id]
  async function run(surface){
    const ctx=plane(),host=new Clock(),marks=[],cuts=[],errors=[],dwell=[]
    const original=ctx.putImageData
    let g,selected,lost=false
    ctx.putImageData=(...args)=>{
      if(lost){lost=false;throw Error('upload')}
      original.apply(ctx,args)
    }
    const p=createMono3DPlayer(ctx,{host,scene,onConfirm:()=>dwell.push(host.nowMs),
      onEvent(e){
        if(e.type==='marker')marks.push(e.clip+'.'+e.id)
        if(e.type==='select')cuts.push(e.source)
      },
      mount(ctx,options){
        g=createGym(ctx,{...options,surface,meta,read,adaptive:true,
          onError:(e,s)=>errors.push([e.message,s.phase,s.consecutive,s.fatal])})
        return {...g,selectClip:id=>selected=g.selectClip(id)}
      }})
    t.after(()=>p.dispose())
    assert(await p.show())
    assert.equal(host.timer.at,24)
    host.wake()
    assert.equal(g.stats().skipped,1)
    assert.equal(ctx.flushes,1)
    assert.deepEqual(dwell,[24])
    assert.deepEqual(marks,['taichi.begin'])
    lost=true
    host.wake()
    assert.deepEqual(errors,[['upload','draw',1,false]])
    assert.deepEqual(marks,['taichi.begin'])
    assert(!selected)
    host.wake()
    assert(await selected)
    assert.deepEqual(marks,['taichi.begin','taichi.step','jog.begin'])
    assert.deepEqual(cuts,['marker'])
    assert.equal(g.status().sport,2)
    p.setPaused(true)
    const before=ctx.flushes,held=Buffer.from(ctx.bytes),heldMarks=marks.slice()
    for(let i=0;i<4;i++){
      p.recenter()
      p.simulate([0,0,0,1])
      g.rotate(0)
      host.advance(host.nowMs+100)
    }
    assert.equal(p.focus,null)
    assert.deepEqual(marks,heldMarks)
    assert.deepEqual(dwell,[24])
    assert(held.equals(Buffer.from(ctx.bytes.buffer)))
    const pausedUploads=ctx.flushes-before
    if(surface&&g.invalidate)assert.equal(pausedUploads,0)
    else assert.equal(pausedUploads,12)
    p.setPaused(false)
    host.advance(host.nowMs+100)
    assert.equal(dwell.length,2)
    const stale=host.timer.fn
    p.hide()
    host.advance(host.nowMs+1000)
    stale()
    assert.deepEqual(marks,heldMarks)
    await p.show()
    host.advance(host.nowMs+100)
    assert.equal(dwell.length,3)
    assert.deepEqual(marks,heldMarks)
    assert(p.dispatch('key','Enter'))
    assert(await selected)
    assert.deepEqual(cuts,['marker','Enter'])
    assert.deepEqual(marks,[...heldMarks,'taichi.begin'])
    assert.equal(g.stats().submissions,ctx.flushes)
    assert.equal(g.stats().errors,1)
    const {unchanged,skipped}=g.stats()
    t.diagnostic(JSON.stringify({retained:!!surface,pausedUploads,unchanged,skipped,marks,dwell,errors}))
    await p.dispose()
    stale()
    assert(!host.timer&&!host.raf)
    return {cuts,marks,dwell,errors,held}
  }
  assert.deepEqual(await run({exclusive:true,retained:true}),await run())
})
