import test from 'node:test'
import assert from 'node:assert/strict'
import {Clock} from './playback-fixtures.mjs'
import {createDirectShowcase} from '../lib/rg-direct.js'
import {createShowcase} from '../lib/showcase.js'
import {createPlaybackTrace} from '../lib/playback-trace.js'
import {sha256,webReader} from '../lib/asset-io.js'

test('direct deadlines fall back to a paired timer on the native performance clock and reject stale wakes',()=>{
  const frames=[],sent=[],cleared=[],errors=[]
  let timer=null
  const perf={at:1000,now(){assert(this===perf);return this.at}}
  const host={performance:perf,requestAnimationFrame:assert.fail,
    setTimeout(fn,delay){
      assert(this===host)
      assert.equal(timer,null)
      timer={fn,delay}
      return 0
    },
    clearTimeout(id){assert(this===host);cleared.push(id);timer=null}}
  const p=createDirectShowcase({},(_,seconds)=>frames.push(seconds),{
    host,onSubmit:(at,id)=>sent.push([at,id]),onError:e=>errors.push(e.message)})
  try{
    p.show()
    assert.deepEqual(sent,[[1000,1]])
    assert.equal(timer.delay,21)
    const first=timer.fn
    timer=null
    perf.at=1021
    first()
    assert.deepEqual(sent,[[1000,1],[1021,2]])
    assert.deepEqual(frames,[0,.021])
    const stale=timer.fn
    host.clearTimeout=assert.fail
    p.hide()
    assert.deepEqual(cleared,[0])
    assert.equal(timer,null)
    perf.at=5021
    stale()
    assert.equal(sent.length,2)
    p.show()
    assert.deepEqual(sent.at(-1),[5021,3])
    assert.deepEqual(frames,[0,.021,.021])
    const fresh=timer
    stale()
    assert(timer===fresh)
    assert.deepEqual(errors,[])
  }finally{p.dispose()}
  assert.deepEqual(cleared,[0,0])
  assert.equal(timer,null)
})

test('an uncancellable animation request cannot cross a timed direct mount',()=>{
  for(const paired of [false,true]){
    const host=new Clock(),actions=[],frames=[]
    host.requestAnimationFrame=fn=>{host.raf=fn;actions.push('request');return 0}
    host.cancelAnimationFrame=paired?id=>{actions.push(id);host.raf=null}:undefined
    const p=createDirectShowcase({},(_,t)=>frames.push(t),{host})
    p.show()
    assert.deepEqual(actions,paired?['request']:[])
    const queued=host.raf,old=host.timer.fn
    host.cancelAnimationFrame=assert.fail
    p.hide()
    assert.deepEqual(actions,paired?['request',0]:[])
    assert(!host.raf&&!host.timer)
    const calls=frames.length
    old();queued?.()
    assert.equal(frames.length,calls)
    p.dispose()
  }
})

test('a trace measures only an approved upload and never turns a denied hook into a submission',()=>{
  for(const timed of [true,false])for(const enabled of [true,false]){
    let now=0,reads=0,submits=0,puts=0
    const ctx=Object.freeze({
      putImageData(){assert(this===ctx);now+=3;puts++},
      get flush(){
        reads++
        return function(){assert(this===ctx);now+=2;submits++}
      }
    })
    const trace=createPlaybackTrace({now:()=>now})
    const wrapped=trace.surface(ctx,timed,{flush:enabled})
    wrapped.putImageData({},0,0)
    wrapped.flush?.()
    const summary=trace.snapshot().summary
    assert.equal(puts,1)
    assert.equal(submits,+enabled)
    assert.equal(reads,enabled?1+Number(timed):0)
    assert.equal(summary.upload.totalMs,3)
    assert.equal(summary.flush.count,Number(timed&&enabled))
    assert.equal(summary.flush.totalMs,timed&&enabled?2:0)
    trace.stop()
  }
})

test('no-reader fallback validates decoded bytes and fails closed before a required stream',async()=>{
  const sample=Uint8Array.of(1,2,3),part={sha256:await sha256(sample),bytes:3,encoding:'identity'}
  const modes=[]
  let buffered=0
  const read=(bytes,requireStream=false)=>webReader('offline',{requireStream,onMode:(...v)=>modes.push(v),
    fetch:async()=>({status:200,body:{},arrayBuffer(){buffered++;return bytes.buffer}})})
  await assert.rejects(read(sample,true)(part),/stream unavailable/)
  assert.equal(buffered,0)
  assert.deepEqual(await read(sample)(part),sample)
  await assert.rejects(read(sample.slice(0,2))(part),/short chunk/)
  await assert.rejects(read(Uint8Array.of(1,2,3,4))(part),/oversized chunk/)
  await assert.rejects(read(Uint8Array.of(1,2,4))(part),/SHA-256/)
  assert.deepEqual(modes,Array(4).fill(['buffered','no-reader']))
  assert.equal(buffered,4)
})

test('a masked WebView blits from the real first spare without reading pattern or passing options',()=>{
  const host=new Clock(),tiles=[],args=[],blits=[],denied=[]
  const context=()=>({save(){},restore(){},setTransform(){},clearRect(){},beginPath(){},flush(){}})
  const page=context()
  Object.defineProperty(page,'createPattern',{get(){denied.push('getter');throw Error('denied')}})
  page.drawImage=function(tile,x,y){assert(this===page);blits.push([tile,x,y])}
  host.probeContext=()=>({desynchronized:false,createPattern:false})
  host.createCanvas=()=>{
    const ctx=context(),tile={getContext(...a){args.push(a);return ctx}}
    tiles.push(tile)
    return tile
  }
  const p=createShowcase(Object.seal(page),()=>{},{host})
  try{
    p.show()
    for(const t of [0,17]){host.pulse(t);host.wake()}
    assert.deepEqual(args,[['2d'],['2d']])
    assert.deepEqual(denied,[])
    assert.equal(blits.length,1)
    assert(blits[0][0]===tiles[0])
    assert.deepEqual(blits[0].slice(1),[0,0])
    assert.equal(p.stats().mode,'buffered')
  }finally{p.dispose()}
})
