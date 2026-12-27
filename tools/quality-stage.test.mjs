import test from 'node:test'
import assert from 'node:assert/strict'
import {Clock,plane} from './playback-fixtures.mjs'
import {qualityProfile,createQualityStage} from '../lib/quality.js'
import {createStage} from '../lib/stage.js'
import {loadCharacter} from '../lib/character.js'
import {SceneCamera} from '../lib/camera.js'
import {gymTracks} from '../examples/characters/misa-gym/tracks.js'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'

const one=gymAssets(),two=gymAssets(undefined,2)
const layer={asset:'original',clip:'jog'}
const scene={layers:[layer],triggers:[{layer:'0',clip:'boxing',key:'Enter'}]}
function setup(profile={},options={}){
  const {meta,files}=profile.scale===2?two:one
  const params={scene,meta,read:id=>files[id],host:new Clock(),...options}
  const ctx=plane()
  return {ctx,host:params.host,stage:createQualityStage(ctx,{...params,profile})}
}

test('only implemented combinations can be requested, with no default Stage quality payload',async()=>{
  for(const config of [{width:960},{height:704},{hz:0},{scale:1.5},{cacheBytes:1},
    {character:'eye-v3',scale:2},{kernel:'b'},{character:'360',kernel:'r2'},
    {character:'eye-v3',kernel:'r2',cacheBytes:16777217},{character:'unknown'},
    {hz:44,adaptive:true},{hz:30,lowPowerHz:45},{firstFrameMs:0},{warmMs:2},{lod:2}]){
    assert.throws(()=>qualityProfile(config),RangeError)
  }
  assert(Object.isFrozen(qualityProfile()))
  assert.throws(()=>setup({scale:2},{meta:one.meta}),/catalog/)
  const stage=createStage(plane(),{scene,meta:one.meta,read:id=>one.files[id],host:new Clock()})
  assert(!('quality' in stage.stats())&&!('prepare' in stage))
  await stage.dispose()
})

// Independent box filter applied to live ABI byte views. Compare every channel,
// including transparent margins and partially covered silhouette pixels.
function reference(src,scale){
  if(scale===1)return Buffer.from(src)
  const dst=new Uint8ClampedArray(480*352*4)
  for(let y=0;y<352;y++)for(let x=0;x<480;x++){
    const pos=(y*480+x)*4
    let n=0,r=0,g=0,b=0
    for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){
      const i=((y*2+dy)*960+x*2+dx)*4
      if(src[i+3]){n++;r+=src[i];g+=src[i+1];b+=src[i+2]}
    }
    if(n)dst.set([r/n,g/n,b/n,255*n/4],pos)
  }
  return Buffer.from(dst.buffer)
}

for(const scale of [1,2])test('Gym '+scale+'x matches the native actor before and after held cuts and release',async t=>{
  const {meta,files}=scale===1?one:two,read=id=>files[id]
  const {stage,ctx,host}=setup({scale,hz:40,warm:true},{now:()=>0})
  const tracks=gymTracks(meta,read),actor=await loadCharacter(meta.cast.find(d=>d.id===layer.asset),read('original'))
  t.after(async()=>{actor.dispose();await tracks.dispose();await stage.dispose()})
  async function compare(){
    const [{clip,row}]=stage.stats().layers
    const sample=await tracks.select(meta.tracks.find(t=>t.id===clip))
    assert(Buffer.from(ctx.bytes.buffer).equals(reference(actor.frame(sample(row),new SceneCamera().view()),scale)))
  }
  assert(await stage.prepare())
  assert(!await stage.prepare())
  assert.equal(ctx.flushes,0)
  assert.equal(stage.stats().quality.warmRows,1)
  assert(await stage.show())
  await compare()
  host.advance(250)
  await compare()
  const q=stage.stats().quality
  assert.equal(q.reuses,1)
  assert.equal(q.actualHz,40)
  assert.equal(q.memory.actorBytes,(scale===1?25:88)*65536)
  stage.setLowPower(true)
  host.advance(400)
  assert.equal(stage.stats().quality.currentHz,15)
  assert.equal(stage.stats().quality.powerDowns,1)
  stage.setPaused(true)
  assert(stage.dispatch('key','Enter'))
  stage.seek('0',47)
  await compare()
  await stage.pressure()
  assert.equal(stage.stats().quality.warmRows,0)
  const held=stage.stats().layers
  await stage.hide()
  const hidden=stage.stats().quality.memory
  assert.equal(hidden.actorBytes+hidden.surfaceBytes+hidden.reservedActorBytes,0)
  host.advance(10000)
  assert(await stage.show())
  assert.deepEqual(stage.stats().layers,held)
  await compare()
})

test('preparation budget, cancellation and failed input never publish late or corrupt pixels',async()=>{
  let time=0,bad=true
  const errors=[]
  const {stage,ctx}=setup({warm:true,firstFrameMs:1},{now:()=>time+=2,
    read:id=>bad?new Uint8Array(4):one.files[id],onError:(e,d)=>errors.push(d.phase)})
  assert(!await stage.prepare())
  assert.deepEqual(errors,['prepare'])
  bad=false
  assert(await stage.prepare())
  assert.equal(stage.stats().quality.warmRows,0)
  await stage.pressure()
  assert.equal(stage.stats().quality.memory.reservedActorBytes,0)
  assert(await stage.show())
  assert.equal(stage.stats().quality.budgetMisses,1)
  assert.equal(ctx.flushes,1)
  await stage.dispose()
  assert(!await stage.prepare())
  const late=setup({warm:true},{read:()=>new Promise(()=>{})})
  const waiting=late.stage.prepare()
  await late.stage.hide()
  assert(!await waiting)
  assert.equal(late.ctx.flushes,0)
  await late.stage.dispose()
})

test('2x layered composition keeps a borrowed odd-size viewport bounded',async()=>{
  const viewport={x:11,y:13,width:413,height:303}
  const {stage,ctx}=setup({scale:2},{scene:{viewport,layers:[layer,
    {asset:'boxing',clip:'boxing',transform:{x:300,scale:.8},crop:{x:204,y:0,width:209,height:303}}]}})
  assert(await stage.show())
  assert.equal(ctx.flushes,1)
  const words=new Uint32Array(ctx.bytes.buffer)
  let painted=0
  for(let i=0;i<words.length;i++){
    const x=i%480,y=Math.floor(i/480)
    if(x<11||x>=424||y<13||y>=316)assert.equal(words[i],0xffffffff)
    else if(words[i]&&words[i]!==0xffffffff)painted++
  }
  assert(painted>1000)
  await stage.dispose()
})
