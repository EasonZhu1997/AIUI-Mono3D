// Variant 2 of the review's P0-A: the same 48 Hz timed measurement page with
// only the scheduler swapped for the direct RAF loop. A 60 Hz display pulse
// and the timers drive both arms; every submitted canvas must equal the stock
// kernel's render of the row and yaw that the page reports.
import test from 'node:test'
import assert from 'node:assert/strict'
import {source} from './ink-scenes/sources.mjs'
import {mountPage} from './ink-scenes/verify.mjs'
import {limit} from './ink-scenes/codec.mjs'
import {color} from './raster-transfer-fixtures.mjs'

const epoch=1800000000000
export async function drive(spec,{costMs=0,seconds=84.5,verify=true}={}){
  const ref=new WebAssembly.Instance(new WebAssembly.Module(spec.original)).exports
  ref.init()
  const page=await mountPage(spec,false,{epoch})
  const {app,host,ctx,log}=page,times={side:[],turn:[]},rows=[]
  let flushes=ctx.flushes,checked=0
  const flush=ctx.flush.bind(ctx)
  ctx.flush=()=>{host.nowMs+=costMs;flush()}
  const check=()=>{
    if(ctx.flushes===flushes)return
    flushes=ctx.flushes
    const ms=app.loop.stats().elapsedMs,row=900+Math.floor(ms*60/1000+1e-6)%150
    if(verify){
      ref.render(row,Math.cos(app.yaw),Math.sin(app.yaw),1,0,.95,480,352)
      assert(Buffer.from(ctx.bytes).equals(color(ref)),'canvas at '+host.nowMs+' ms')
    }
    checked++
    ;(host.nowMs>=42000?times.turn:times.side).push(host.nowMs)
  }
  try{
    for(let t=0;t<seconds*1000&&app.loop;t+=1000/60){
      while(host.timer&&host.timer.at<=t){host.wake();check()}
      if(host.nowMs<t)host.nowMs=t
      if(host.raf){host.pulse(Math.max(t,host.nowMs));check()}
    }
    const rate=xs=>xs.length>2?1000*(xs.length-2)/(xs.at(-1)-xs[1]):0
    const lines=log.filter(l=>String(l).startsWith('M3RG1_'))
    return {checked,sideHz:rate(times.side),turnHz:rate(times.turn),lines,
      errors:log.filter(l=>String(l).startsWith('error')),finished:lines.some(l=>l.includes('"finish"'))}
  }finally{app.onHide?.();app.onUnload?.()}
}

test('direct-scheduled variant: same poses, a finished meter, and the original page stays unchanged',async t=>{
  const a=await source('eye-r2',{measurement:{tag:'EYER248A1',reference48:true}})
  const c=await source('eye-r2',{measurement:{tag:'EYER248C2',reference48:true,shell:{direct:true}}})
  const plain=await source('eye-r2',{measurement:{tag:'EYER248A1',reference48:true}})
  assert.equal(a.page,plain.page)
  // The page is minified; the scheduler leaves its profile tag behind.
  assert(!a.page.includes('scheduler:'))
  assert(c.page.includes('scheduler:'))
  assert(Buffer.byteLength(c.page)<=limit,String(Buffer.byteLength(c.page)))
  const base=await drive(a),direct=await drive(c)
  t.diagnostic(JSON.stringify({bytes:Buffer.byteLength(c.page),base:{checked:base.checked,sideHz:base.sideHz,turnHz:base.turnHz},
    direct:{checked:direct.checked,sideHz:direct.sideHz,turnHz:direct.turnHz}}))
  assert.deepEqual([base.errors,direct.errors],[[],[]])
  assert(base.finished&&direct.finished)
  assert(direct.checked>3000&&base.checked>3000)
  // Zero-cost frames: the timer page keeps 48 Hz; the direct loop runs on the
  // 60 Hz pulses at its own 48 Hz target.
  assert(Math.abs(base.sideHz-48)<1,JSON.stringify(base.sideHz))
  assert(direct.sideHz>38&&direct.sideHz<=60,String(direct.sideHz))
})

test('with a 30 ms frame cost, both schedulers on a 60 Hz display pulse (virtual clock, diagnostic)',async t=>{
  const a=await source('eye-r2',{measurement:{tag:'EYER248A3',reference48:true}})
  const c=await source('eye-r2',{measurement:{tag:'EYER248C4',reference48:true,shell:{direct:true}}})
  const base=await drive(a,{costMs:30,seconds:20,verify:false}),direct=await drive(c,{costMs:30,seconds:20,verify:false})
  t.diagnostic(JSON.stringify({timerHz:base.sideHz,directHz:direct.sideHz}))
  assert(base.sideHz>20&&direct.sideHz>20)
})
