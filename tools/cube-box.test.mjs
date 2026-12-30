import test from 'node:test'
import assert from 'node:assert/strict'
import {Clock,plane} from './playback-fixtures.mjs'
import {kernel,turns} from '../examples/cube-lab/compare.mjs'
import {openCube} from '../examples/cube-lab/scene.js'

// Count what reaches the canvas: bytes in putImageData and rows touched.
function counted(){
  const ctx=plane(),put=ctx.putImageData,stats={puts:0,bytes:0,rows:0,maxRows:0}
  ctx.putImageData=function(image,x,y){
    stats.puts++;stats.bytes+=image.data.byteLength;stats.rows+=image.h
    stats.maxRows=Math.max(stats.maxRows,image.h)
    return put.call(this,image,x,y)
  }
  return {ctx,stats}
}
async function run({box,owned=true,frames=turns.length,events}){
  const host=new Clock(),{ctx,stats}=counted(),hashes=[]
  const player=await openCube(ctx,kernel,{host,box,surface:owned?{exclusive:true,retained:true}:undefined})
  player.show()
  for(let i=0;i<frames;i++){
    events?.(i,player,host)
    player.simulate(turns[i])
    if(host.timer)host.wake()
    hashes.push(Buffer.from(ctx.bytes).toString('base64'))
  }
  const result={hashes,stats,errors:player.stats().errors,submissions:player.stats().submissions}
  player.dispose()
  return result
}

test('2x box clear with banded upload paints the same canvas every frame and uploads fewer rows',async t=>{
  const base=await run({box:false}),boxed=await run({box:true})
  assert.equal(boxed.errors,0)
  assert.equal(boxed.submissions,base.submissions)
  assert.equal(boxed.hashes.length,turns.length)
  for(let i=0;i<turns.length;i++)assert.equal(boxed.hashes[i],base.hashes[i],'canvas differs at frame '+i)
  assert(boxed.stats.bytes<base.stats.bytes*.9,JSON.stringify([boxed.stats,base.stats]))
  t.diagnostic(JSON.stringify({frames:turns.length,defaultUploadBytes:base.stats.bytes,boxUploadBytes:boxed.stats.bytes,
    ratio:+(boxed.stats.bytes/base.stats.bytes).toFixed(3),defaultRows:base.stats.rows,boxRows:boxed.stats.rows}))
})

test('the box option stays correct across invalidation, hide and an unowned canvas',async()=>{
  const events=(i,player,host)=>{
    if(i===60)player.invalidate()
    if(i===120){player.hide();player.show()}
    if(i===180)player.setPaused(true)
    if(i===200)player.setPaused(false)
  }
  const a=await run({box:false,events,frames:300}),b=await run({box:true,events,frames:300})
  assert.deepEqual(b.hashes,a.hashes)
  const c=await run({box:false,owned:false,frames:120}),d=await run({box:true,owned:false,frames:120})
  assert.deepEqual(d.hashes,c.hashes)
  // Without ownership the canvas is never narrowed, exactly as before.
  assert.equal(d.stats.bytes,c.stats.bytes)
})

test('scale 1 ignores the option',async()=>{
  const host=new Clock(),{ctx}=counted(),host2=new Clock(),second=counted()
  const a=await openCube(ctx,kernel,{host,scale:1}),b=await openCube(second.ctx,kernel,{host:host2,scale:1,box:true})
  a.show();b.show()
  for(let i=0;i<30;i++){a.simulate(turns[i]);b.simulate(turns[i]);host.wake();host2.wake()}
  assert(Buffer.from(ctx.bytes).equals(Buffer.from(second.ctx.bytes)))
  a.dispose();b.dispose()
})
