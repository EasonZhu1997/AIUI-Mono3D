import test from 'node:test'
import assert from 'node:assert/strict'
import {createMono3DPlayer} from '../lib/scene.js'
import {createGym} from '../examples/characters/misa-gym/gym.js'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {Clock,plane} from './playback-fixtures.mjs'

const {meta,files}=gymAssets(),read=id=>files[id]
const scene={camera:{mode:'simulate'},layers:[{asset:'songfeng',clip:'taichi'}],
  hotspots:[{id:0,x:210,y:150,width:60,height:52,dwellMs:100}]}
async function fixture(t,first){
  const host=new Clock(),seen=[],samples=[]
  let gym,change
  const p=createMono3DPlayer(plane(),{host,scene,
    mount:(ctx,opts)=>gym=createGym(ctx,{...opts,meta,read,onView(view,frame){
      samples.push([host.nowMs,frame.elapsedMs,view.calibration,frame.row])
      opts.onView(view,frame)
    }}),
    onConfirm(id,source){
      seen.push([id,source,host.nowMs])
      if(seen.length===1)change=first?.(gym)
    }
  })
  t.after(async()=>{await p.dispose();assert(!host.timer&&!host.raf)})
  assert(await p.show())
  return {p,gym,host,seen,samples,change:()=>change}
}
for(const [action,first] of [
  ['seek',gym=>gym.seek(.5)],['outfit',gym=>gym.select(0,0)],['motion',gym=>gym.select(3)]
]){
  test('a dwell-triggered '+action+' keeps one confirmation for the same head ray',async t=>{
    const {p,gym,host,seen,samples,change}=await fixture(t,first)
    host.advance(125)
    if(action!=='seek')assert(await change())
    const reset=samples.find(([at,elapsed])=>at>=100&&elapsed===0)
    assert(reset)
    if(action==='seek')assert.equal(reset[3],15)
    if(action==='outfit')assert.deepEqual([gym.status().model,gym.status().frame],[0,3])
    if(action==='motion')assert.equal(gym.status().sport,3)
    host.advance(action==='motion'?800:260)
    t.diagnostic(JSON.stringify({action,seen,reset}))
    assert.deepEqual(seen,[[0,'dwell',100]])
    assert(samples.every(v=>v[2]===samples[0][2]))
    assert.equal(p.dwellProgress,1)
    assert.equal(p.stats().errors,0)
    // Leaving and re-entering the same region allows a new full dwell.
    p.simulate([0,Math.sin(.18),0,Math.cos(.18)])
    assert.equal(p.focus,null)
    p.simulate([0,0,0,1])
    const at=host.nowMs
    host.advance(at+99)
    assert.equal(seen.length,1)
    host.advance(at+150)
    assert.equal(seen.length,2)
    assert(seen[1][2]>=at+100)
  })
}

test('a seek mid-dwell keeps accrued time, while suspension and recalibration start fresh',async t=>{
  const {p,gym,host,seen}=await fixture(t)
  host.advance(50)
  gym.seek(.5)
  assert.equal(p.dwellProgress,.5)
  host.advance(150)
  assert.equal(seen.length,1)
  for(const reset of [()=>p.recenter(),async()=>{await p.hide();assert.equal(p.focus,null);await p.show()},
    ()=>{p.setPaused(true);p.setPaused(false)},()=>host.wake(host.now()+700),
    ()=>host.wake(-300)]){
    const count=seen.length
    await reset()
    assert.equal(p.dwellProgress,0)
    const at=host.now()
    host.advance(at+99)
    assert.equal(seen.length,count)
    host.advance(at+150)
    assert.equal(seen.length,count+1)
  }
})
