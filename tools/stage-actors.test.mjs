import test from 'node:test'
import assert from 'node:assert/strict'
import {Clock,plane} from './playback-fixtures.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {gymTracks} from '../examples/characters/misa-gym/tracks.js'
import {loadCharacter} from '../lib/character.js'
import {createQualityStage} from '../lib/quality.js'

const {meta,files}=gymAssets(),read=id=>files[id]
const a={asset:'original',clip:'jog'},b={asset:'boxing',clip:'jog'}

// Each band displays the centre of a fresh native actor projection. Verify
// each byte independently of the Stage's borrowing and compositing logic.
async function bands(t,parts){
  const width=480/parts.length,host=new Clock(),ctx=plane()
  const layers=parts.map(({asset,clip,yaw=0},i)=>({asset,clip,
    crop:{x:i*width,y:0,width,height:352},transform:{x:(i+.5)*width,yaw}}))
  let frame
  const stage=createQualityStage(ctx,{meta,read,host,scene:{layers,camera:{mode:'simulate'}},
    plugins:[{onFrame:f=>{frame=f}}]})
  const tracks=gymTracks(meta,read),actors=new Map()
  t.after(async()=>{
    await stage.dispose()
    for(const actor of actors.values())actor.dispose()
    await tracks.dispose()
    assert(!host.timer&&!host.raf)
  })
  stage.setPaused(true)
  assert(await stage.show())
  assert.equal(stage.stats().actors,2)
  let calls=0
  async function check(){
    const count=stage.stats().renderCalls-calls
    calls+=count
    const actual=Buffer.from(ctx.bytes.buffer)
    for(const [i,{asset,clip,row}] of frame.layers.entries()){
      if(!actors.has(asset))actors.set(asset,await loadCharacter(meta.cast.find(d=>d.id===asset),files[asset]))
      const sample=await tracks.select(meta.tracks.find(track=>track.id===clip))
      const pixels=actors.get(asset).frame(sample(row),{matrix:frame.camera.matrix,yaw:layers[i].transform.yaw})
      const expected=Buffer.from(pixels.buffer,pixels.byteOffset,pixels.byteLength)
      for(let y=0;y<352;y++){
        const at=4*(480*y+i*width),source=4*(480*y+(480-width)/2)
        assert(actual.subarray(at,at+4*width).equals(expected.subarray(source,source+4*width)),
          'unexpected pixel in layer '+i+', scanline '+y)
      }
    }
    assert.equal(stage.stats().errors,0)
    return count
  }
  return {stage,check,ctx}
}

test('A/B/A shares the live A projection only when both source rows match',async t=>{
  const {stage,check,ctx}=await bands(t,[a,b,a])
  const counts=[await check()]
  assert(stage.seek('0',18))
  counts.push(await check())
  assert(stage.seek('2',18))
  counts.push(await check())
  assert(stage.simulate([0,.06,0,1]))
  counts.push(await check())
  await stage.hide()
  ctx.bytes.fill(33)
  assert(await stage.show())
  counts.push(await check())
  t.diagnostic(JSON.stringify({submissions:ctx.flushes,renderCalls:counts}))
  assert.equal(ctx.flushes,5)
  assert.deepEqual(counts,[2,3,2,2,2])
})

test('another projection of A invalidates all earlier A bytes even across an intervening B',async t=>{
  for(const changed of [{...a,yaw:32},{...a,clip:'boxing'}]){
    const {stage,check}=await bands(t,[a,changed,b,a])
    assert.equal(await check(),4)
    await stage.dispose()
  }
})
