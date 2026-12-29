// Offline pairs only. Generate the marked baseline exactly once and replace
// one packed array in its copy. Do not re-minify or edit either player.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {buildTurn,turnProfiles} from '../examples/characters/misa-eye-v3/turn-build.mjs'
import {model} from '../examples/characters/misa-eye-v3/model.mjs'
import {change,hash,inspectPage,limit,pack} from './ink-scenes/codec.mjs'
import {source} from './ink-scenes/sources.mjs'
import {mountPage} from './ink-scenes/verify.mjs'
import {color,depth,view} from './raster-transfer-fixtures.mjs'

export function replaceTurn(spec,build){
  const {info,kernel,page}=spec
  assert(turnProfiles.includes(build.profile),'Unsupported turn page profile')
  assert.equal(info.profile,build.profile)
  assert.equal(hash(kernel),info.module)
  const next=build.replaceJog(kernel),mesh=model()
  function prefix(b){
    const i=b.indexOf(mesh)
    assert(i>0)
    return b.subarray(0,i+16)
  }
  const a=prefix(kernel),b=prefix(next)
  assert(kernel.subarray(a.length).equals(next.subarray(b.length)))
  const output=change(page,JSON.stringify(pack(a)),JSON.stringify(pack(b)))
  inspectPage(output,'turn '+info.profile)
  return {...spec,page:output,kernel:next,
    info:{...info,module:hash(next),turnKernel:hash(build.bytes),turnMask:build.mask,turnScan:build.scan}}
}

const epoch=1800000000000
function relabel(spec,from,to){
  return {...spec,page:change(spec.page,'M3RG1_'+from+' ','M3RG1_'+to+' ')}
}

// Replay actual selected modules with the real deadlines. Even on a direct
// fixed-camera cache hit the two heaps must agree with one another.
export async function replayTurn(specs,tags){
  const pages=[],streams=[[],[]],digest=createHash('sha256')
  const {hz,profile}=specs[0].info
  const {turnKernel,turnMask,turnScan,module,...common}=specs[1].info
  assert.deepEqual({...common,module:specs[0].info.module},specs[0].info)
  assert.notEqual(module,specs[0].info.module)
  for(const spec of specs)assert.equal(hash(spec.kernel),spec.info.module)
  try{
    for(const [i,spec] of specs.entries()){
      const prefix='M3RG1_'+tags[i]+' '
      pages.push(await mountPage(spec,false,{epoch,onLog(line){
        if(line.startsWith(prefix)){
          assert(Buffer.byteLength(line)<2048)
          streams[i].push(JSON.parse(line.slice(prefix.length)))
        }
      }}))
    }
    const [base,trial]=pages
    for(const p of pages)assert.equal(p.app.loop.stats().hz,hz)
    const size=base.w.memory.buffer.byteLength
    assert.equal(trial.w.memory.buffer.byteLength,size)
    let ticks=0,submits=0
    const inputs=[]
    for(;;){
      assert(++ticks<=8192)
      const t=ticks===1?0:base.host.timer.at
      if(ticks>1){
        assert.equal(trial.host.timer.at,t)
        for(const p of pages)p.host.wake()
      }
      assert.equal(base.ctx.flushes,trial.ctx.flushes)
      if(t>=84000)break
      if(base.ctx.flushes===submits)continue
      assert.equal(base.ctx.flushes,++submits)
      const yaw=Math.PI/2+Math.max(0,t-42000)*(Math.PI*24/180)/1000
      const row=900+Math.floor(t*60/1000+1e-6)%150
      assert(Math.abs(base.app.yaw-yaw)<1e-10)
      assert.equal(trial.app.yaw,base.app.yaw)
      const pose=p=>Buffer.from(p.w.memory.buffer,p.w.pose(row),648)
      assert(pose(base).equals(pose(trial)),'pose '+t)
      assert(view(base.ctx.bytes).equals(view(trial.ctx.bytes)),'canvas '+t)
      assert(color(base.w).equals(color(trial.w)),'RGBA '+t)
      assert(depth(base.w).equals(depth(trial.w)),'inverse depth '+t)
      const sample=[Math.round(t*1000),row,Math.round(yaw*1800000/Math.PI)]
      inputs.push(sample)
      digest.update(JSON.stringify(sample))
    }
    assert.equal(submits,hz*84)
    assert.equal(base.ctx.flushes,submits)
    assert.deepEqual(streams[0],streams[1])
    const trace=tags[0].endsWith('T')
    const messages=streams[0]
    assert.deepEqual(messages[0],['ready',84,+trace,1])
    assert.deepEqual(messages[1],['start',0,epoch])
    const turningAt=inputs.find(([us])=>us>=42000000)[0]/1000
    assert.deepEqual(messages.filter(m=>m[0]==='seg'),[['seg',0,'side',epoch],['seg',1,'turn',epoch+turningAt]])
    assert.equal(messages.filter(m=>m[0]==='finish').length,1)
    assert.deepEqual(messages.at(-1).slice(0,3),['finish',submits,'complete'])
    assert(!messages.some(m=>m[0]==='error'))
    let n=0,hits=0,turnHits=0
    for(const [kind,index,values] of messages)if(kind==='rows'){
      assert.equal(index,n)
      assert(values.length>0&&values.length<=80&&values.length%8===0)
      for(let i=0;i<values.length;i+=8){
        const [t,row,yaw]=inputs[n++],stage=trace?t:null
        assert.deepEqual(values.slice(i,i+7),[t,stage,stage,t,t,row,yaw])
        if(values[i+7]){
          hits++
          if(t>=42000000){
            // At exactly 42 seconds the original 90 degree view is
            // still current. Never count that boundary as a new yaw.
            assert.equal(t,42000000)
            assert.equal(yaw,900000)
            turnHits++
          }
        }
      }
    }
    assert.equal(n,submits)
    assert.equal(turnHits,profile!=='stock'&&turningAt===42000?1:0)
    if(profile==='r2'||profile==='b')assert(hits>0)
    for(const p of pages){
      assert.equal(p.app.data.hint,'已结束')
      assert(!p.host.raf&&!p.host.timer)
      p.app.onHide()
      p.app.onShow?.()
      assert(!p.host.raf&&!p.host.timer)
      assert(!p.log.some(s=>s.startsWith('error ')))
    }
    return {submits,ticks,hits,turnHits,heapBytes:size,clockPoseYaw:digest.digest('hex'),
      checkedMs:84000,planes:3,deviceCpu:null,layerFps:null}
  }finally{
    for(const p of pages){p.app.onHide?.();p.app.onUnload();assert(!p.host.raf&&!p.host.timer)}
  }
}

export async function turnPair(build,hz,first=21,trace=false){
  const {profile}=build
  if(![44,48].includes(hz)||!turnProfiles.includes(profile)||!Number.isInteger(first)||first<1||first>9996||
     typeof trace!=='boolean')throw RangeError('Invalid turn measurement')
  const id=profile.toUpperCase()+(hz===48?'48':'')
  const tag=(arm,i)=>id+arm+(first+i)+(trace?'T':'')
  const tags=[tag('B',0),tag('C',1),tag('C',2),tag('B',3)]
  const control=await source('eye-'+profile,{measurement:{reference48:hz===48,tag:tags[0],trace}})
  const candidate=replaceTurn(control,build)
  const specs=[control,relabel(candidate,tags[0],tags[1])]
  const proof=await replayTurn(specs,tags)
  const scenes={[id]:{profile:profile+'-84',seconds:84,actor:true,
    yaw:90,turnAt:42,degPerSec:24,zoom:hz===48?.95:1.025,long:false,prepareSeconds:0,
    windowsSeconds:[[10,40],[52,82]],B:{input:control.info,...proof},C:{input:candidate.info,...proof}}}
  const files=new Map(),pages={}
  for(const [i,key] of tags.entries()){
    const arm=i===0||i===3?'B':'C',spec=arm==='B'?control:candidate
    const {page}=relabel(spec,tags[0],key),file=arm+'/'+key+'.ink'
    files.set(file,page)
    pages[key]={id,tag:key,variant:arm,seq:first+i,file,profile:scenes[id].profile,trace,
      normalized:hash(change(page,'M3RG1_'+key+' ','M3RG1_TAG ')),...inspectPage(page,key)}
  }
  assert.equal(pages[tags[0]].normalized,pages[tags[3]].normalized)
  assert.equal(pages[tags[1]].normalized,pages[tags[2]].normalized)
  return {files,pages,scenes,proof}
}

async function main(){
  const [out,profile,hz,first='21',flag,...extra]=process.argv.slice(2)
  const both=hz==='both'
  if(!out||!hz||extra.length||flag!==undefined&&flag!=='--trace'||!turnProfiles.includes(profile)||both&&Number(first)>9992)
    throw Error('node tools/turn-page.mjs NEW_DIRECTORY r2|stock 44|48|both [FIRST [--trace]]')
  const git=(...args)=>execFileSync('git',args,{cwd:new URL('../',import.meta.url),encoding:'utf8'}).trim()
  const commit=git('rev-parse','HEAD')
  assert.equal(git('status','--porcelain'),'','Commit sources before generating paired pages')
  const build=await buildTurn(profile)
  const pair=await turnPair(build,both?48:Number(hz),Number(first),!!flag)
  const {files,pages,scenes}=pair
  let proof=pair.proof
  if(both){
    const second=await turnPair(build,44,Number(first)+4,!!flag)
    for(const [key,body] of second.files){assert(!files.has(key));files.set(key,body)}
    Object.assign(pages,second.pages)
    Object.assign(scenes,second.scenes)
    proof={48:proof,44:second.proof}
  }
  assert.equal(git('rev-parse','HEAD'),commit)
  assert.equal(git('status','--porcelain'),'')
  const manifest={debugOnly:true,limit,B:{commit},C:{commit},tagPrefix:'M3RG1_',syntheticEpochMs:epoch,
    columns:['frameUs','beforeDrawUs','afterDrawUs','submitUs','elapsedUs','pose','yawE4','hit'],pages,scenes}
  const json=JSON.stringify(manifest,null,2)+'\n'
  mkdirSync(out)
  for(const arm of ['B','C'])mkdirSync(join(out,arm))
  for(const [file,body] of files)writeFileSync(join(out,file),body,{flag:'wx'})
  writeFileSync(join(out,'manifest.json'),json,{flag:'wx'})
  console.log(JSON.stringify({profile,hz:both?[48,44]:Number(hz),manifest:hash(json),proof,pages}))
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main()
