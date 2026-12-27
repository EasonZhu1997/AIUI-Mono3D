// Foreground cost replay, never a measurement of energy, CPU or device refresh.
// Pass a trusted source export to compare *all* disabled timestamps and poses.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import * as current from '../lib/playback.js'
import {PlaybackMetrics} from '../lib/playback-metrics.js'
import {Clock} from './playback-fixtures.mjs'
import {report} from './bench-report.mjs'

const args=process.argv.slice(2)
const long=args.includes('--four-hours')
const paths=args.filter(x=>x!=='--four-hours')
if(paths.length>1||paths[0]?.startsWith('-'))throw Error('Expected [trusted baseline directory] [--four-hours]')
const original=paths.length?await import(pathToFileURL(resolve(paths[0],'lib/playback.js'))):null
const durationMs=long?14400000:60000
const sources=[30,32,60].map((fps,i)=>({count:fps*10,fps,poseKey:row=>1000*i+row}))
const timeline=current.createTimeline(sources)
function replay(api,options){
  const host=new Clock(),metrics=new PlaybackMetrics(512),digest=createHash('sha256')
  let workMs=0,first=null,lastHz=0,changes=0,mismatches=0
  const firstChanges=[]
  const player=api.createPlayback({host,hz:40,metrics,continuous:true,...options,
    draw(f){
      const t=host.now(),elapsed=first==null?0:t-first,target=timeline.sample(elapsed)
      if(f.elapsedMs!==elapsed||f.serial!==target.serial||f.row!==target.row||f.poseKey!==target.poseKey)mismatches++
      const phase=t%60000,cost=phase<10000?22:phase<23000?49:3
      host.nowMs+=cost
      workMs+=cost
      first??=host.now()
      if(lastHz!==f.hz){
        if(firstChanges.length<12)firstChanges.push([t,f.hz])
        lastHz=f.hz
        changes++
      }
    },
    onSubmit(f,d){digest.update([f.elapsedMs,d.at,f.hz,f.serial,f.row,f.poseKey].join(',')+'\n')}
  })
  player.play(sources)
  while(host.timer?.at<durationMs)host.wake()
  assert(host.timer&&host.raf&&host.now()<durationMs+50)
  const stats=player.stats(),summary=metrics.report(host.now(),stats)
  player.dispose()
  assert(!host.timer&&!host.raf)
  assert.equal(stats.errors+mismatches,0)
  assert.equal(summary.submit.count,stats.draws)
  assert.equal(summary.layer,null)
  return {firstChanges,changes,workMs,submissions:stats.submissions,poseChanges:summary.pose.count,
    sourceMismatches:mismatches,traceSha256:digest.digest('hex'),performance:summary.performance}
}
const legacy=replay(current,{}),adaptive=replay(current,{adaptive:true})
assert.deepEqual(replay(current,{performance:false}),legacy)
if(original){
  assert.deepEqual(replay(original,{}),legacy)
  assert.deepEqual(replay(original,{adaptive:true}),adaptive)
}
const dynamic=replay(current,{performance:true})
assert(dynamic.workMs<legacy.workMs)
assert.equal(dynamic.performance.downs,dynamic.performance.ups)
assert(dynamic.performance.downs>=3&&dynamic.performance.capHz===40)
console.log(JSON.stringify(report('performance-replay',{durationMs,clock:'virtual',layer:null,
  costsMs:[22,49,3],phaseEndMs:[10000,23000,60000],baselineMatched:original?true:null,
  legacy,adaptive,dynamic}),null,2))
