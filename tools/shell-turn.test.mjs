// 48 Hz measurement pages (the B21 rate): the A arm and a turn-capped B arm.
// Every submitted canvas is checked against the stock kernel's render of the
// row and yaw the page reports, so a capped arm shows the same poses, fewer.
import test from 'node:test'
import assert from 'node:assert/strict'
import {source} from './ink-scenes/sources.mjs'
import {mountPage} from './ink-scenes/verify.mjs'
import {limit} from './ink-scenes/codec.mjs'
import {color} from './raster-transfer-fixtures.mjs'

const epoch=1800000000000
export async function checkedReplay(spec,{seconds=84}={}){
  const ref=new WebAssembly.Instance(new WebAssembly.Module(spec.original)).exports
  ref.init()
  const page=await mountPage(spec,false,{epoch})
  const {app,host,ctx}=page,times={side:[],turn:[]}
  let flushes=ctx.flushes,checked=0
  try{
    while(host.timer&&host.nowMs<seconds*1000){
      host.wake()
      if(ctx.flushes===flushes)continue
      flushes=ctx.flushes
      const t=host.nowMs,row=900+Math.floor(t*60/1000+1e-6)%150
      ref.render(row,Math.cos(app.yaw),Math.sin(app.yaw),1,0,app.loop?.stats?.().profile?.hz===48?.95:1.025,480,352)
      assert(Buffer.from(ctx.bytes).equals(color(ref)),'canvas at '+t+' ms')
      checked++
      ;(t>=42000?times.turn:times.side).push(t)
    }
    const rate=xs=>1000*(xs.length-1)/(xs.at(-1)-xs[0])
    return {checked,sideHz:rate(times.side),turnHz:rate(times.turn.slice(1)),errors:page.log.filter(l=>String(l).startsWith('error'))}
  }finally{app.onHide?.();app.onUnload?.()}
}

test('48 Hz pages: the turn cap runs the turn at 30 Hz with exact poses and leaves the side run alone',async()=>{
  const a=await source('eye-r2',{measurement:{tag:'EYER248A1',reference48:true}})
  const b=await source('eye-r2',{measurement:{tag:'EYER248B2',reference48:true,shell:{turnHz:30}}})
  for(const s of [a,b])assert(Buffer.byteLength(s.page)<=limit)
  assert(b.page.includes('zoom:.95,hz:48,turnHz:30,'))
  const base=await checkedReplay(a),capped=await checkedReplay(b)
  assert.deepEqual([base.errors,capped.errors],[[],[]])
  assert(Math.abs(base.sideHz-48)<.5&&Math.abs(base.turnHz-48)<.5,JSON.stringify(base))
  assert(Math.abs(capped.sideHz-48)<.5,JSON.stringify(capped))
  assert(Math.abs(capped.turnHz-30)<.5,JSON.stringify(capped))
  assert(capped.checked<base.checked)
})
