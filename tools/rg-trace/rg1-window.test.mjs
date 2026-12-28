// Small diagnostic records only. No external files or application timers.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {cadence,decodeCapture,digest,windowStats,checkPair,possibleCounts,identity} from './rg1-window.mjs'

const pin='f'.repeat(64),tag='R248B5',binding={tag,hz:48,profile:'r2-84',trace:false,manifest:pin,motion:pin,zoom:.95}
for(const group of ['CORE6','CORE7'])test(group+' restricts the short group to four untraced sides, their own zoom and frequency',t=>{
  const dir=mkdtempSync(join(tmpdir(),'short-scene-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'manifest.json')
  for(const [id,zoom,hz] of [['R248'+group,.95,48],['R2'+group,1.025,44]]){
    const m={tagPrefix:'M3RG1_',debugOnly:true,limit:131072,pages:{},scenes:{},
      columns:['frameUs','beforeDrawUs','afterDrawUs','submitUs','elapsedUs','pose','yawE4','hit']}
    const profile='r2-84'
    const scene=m.scenes[id]={actor:true,seconds:84,prepareSeconds:0,yaw:90,turnAt:42,degPerSec:24,
      zoom,windowsSeconds:[[10,40],[52,82]],profile,B:{},C:{}}
    const bind=suffix=>{
      const key=id+suffix,arm=suffix[0]
      m[arm]={commit:'e'.repeat(40)}
      scene[arm].input={module:pin,hz:hz===48?44:48,sourceHz:60,frames:150,action:'Jog',profile:'r2'}
      m.pages[key]={id,tag:key,variant:arm,seq:Number(suffix[1]),trace:false,file:arm+'/'+key+'.ink',profile}
      const json=JSON.stringify(m)
      writeFileSync(file,json)
      return ()=>identity(file,createHash('sha256').update(json).digest('hex'),key)
    }
    for(const s of ['B1','C2','C3','B4'])assert.throws(bind(s),/frequency/)
    for(const s of ['B2','C1','B1T','C4','B5'])assert.throws(bind(s),/binding/)
    scene.zoom=zoom===.95?1.025:.95
    assert.throws(bind('C2'),/scene/)
  }
})
const row=(t,c=t)=>{
  const ms=t/1000
  return [t,null,null,c,t,900+Math.floor(ms*60/1000+1e-6)%150,Math.round(900000+Math.max(0,ms-42000)*240),0]
}
function packets(){
  const rows=[...Array.from({length:19},(_,i)=>row(i*21000)),row(42000000),row(52000000),row(82000000)]
  return [['ready',84,0,1],['start',1,0],['seg',0,'side',0],['seg',1,'turn',42000],
    ['rows',0,rows.slice(0,10).flat()],['rows',10,rows.slice(10,20).flat()],['rows',20,rows.slice(20).flat()],
    ['finish',22,'complete',84000]]
}
const stream=(x,tagName=tag)=>x.map(m=>'M3RG1_'+tagName+' '+JSON.stringify(m)).join('\n')
const read=x=>decodeCapture(stream(x),binding)
test('valid trace and normal page use the same successful returns',()=>{
  const v=packets(),plain=read(v)
  v[0][2]=1
  for(const p of v.slice(4,-1))for(let i=0;i<p[2].length;i+=8)p[2][i+1]=p[2][i+2]=p[2][i]
  const detailed=decodeCapture(stream(v),{...binding,trace:true})
  assert.equal(plain.rows.length,22)
  assert.deepEqual(detailed.rows.map(r=>r.submit),plain.rows.map(r=>r.submit))
  assert.equal(plain.rows[0].changed,false)
  assert.equal(plain.rows[0].draw,null)
  assert.equal(detailed.rows[0].draw,0)
})
for(const [name,change] of Object.entries({
  head:x=>x.splice(4,1),middle:x=>x.splice(5,1),tail:x=>x.splice(6,1),
  duplicate:x=>x.splice(5,0,x[4]),overlap:x=>{x[5][1]=9},reorder:x=>{[x[4],x[5]]=[x[5],x[4]]},
  repeatedReturn:x=>{x[4][2][11]=0},decreasing:x=>{x[4][2][8]=4e5},
  missingEnd:x=>x.pop(),extraEnd:x=>x.push(x.at(-1)),hidden:x=>{x.at(-1)[2]='hidden'},
  wrongCount:x=>{x.at(-1)[1]=24},earlyEnd:x=>{x.at(-1)[3]=83_999},partial:x=>x[4][2].pop(),
  crossing:x=>{x[4][2][11]=42001},badSegment:x=>x.splice(3,1),swapped:x=>{x[2][2]='turn'},
  wrongClock:x=>{x[4][2][12]+=80},badYaw:x=>{x[6][2][6]+=20},
  badPose:x=>{x[4][2][13]=923},traceLeak:x=>{x[4][2][9]=21000},
  hit:x=>{x[4][2][7]=3},outside:x=>{x[6][2][11]=84000000},
  nonNumeric:x=>{x[4][2][0]=null},clockReset:x=>{x[3][3]=-1},twoPages:x=>x.push(...packets())
}))test('reject '+name,()=>{const x=packets();change(x);assert.throws(()=>read(x),RangeError)})
test('no text or cross-series fallback',()=>{
  assert.throws(()=>decodeCapture(stream(packets(),'R2B1'),binding))
  assert.throws(()=>decodeCapture('unrelated '+stream(packets()),binding))
  assert.throws(()=>decodeCapture('unrelated\n'+stream(packets()),binding))
  assert.throws(()=>decodeCapture(stream(packets())+'\nM3RG1_R248B5 ["a"',binding))
})
test('full fixed bins exclude partial seconds and rolling advances exactly 10 ms',()=>{
  const x=cadence([0,9999,10000,1e6,1999999,2e6,2000001],0,2000001)
  assert.deepEqual(x.bins,[3,2])
  assert.equal(x.count,6);assert.equal(x.partialUs,1)
  assert.equal(x.worstSliding,1);assert.equal(x.fromUs,20000)
  assert.equal(cadence([1e6,3e6],1e6,3e6).fixedMin,0)
  assert.throws(()=>cadence([],3e6,3e6+1))
  assert.throws(()=>cadence([],0,85e6))
})
test('count by return, carry pose over edges and leave first return uncounted as a change',()=>{
  const x=packets(),a=x[4][2]
  a.splice(8,8,...row(8000,15000))
  a.splice(16,8,...row(20000,23000))
  const rows=read(x).rows
  assert(!rows[1].changed&&rows[2].changed)
  const report=windowStats(rows,10000,1010000,48)
  assert.equal(report.carryIn,1)
  assert.equal(report.held,1)
  assert.equal(report.submit.count,18)
  assert.equal(report.pose.count,17)
  const crossing=windowStats(rows,41e6,43e6,48)
  assert.equal(crossing.submit.count,1)
  assert.equal(crossing.submit.maxMs,null)
  assert.equal(crossing.gapsOver50ByReturn[0].carry,true)
})
test('bounds include simultaneous leaving and entering half-open edges',()=>{
  const times=[0,1,4,1000000,1000004,1000020]
  for(let a=0;a<=30;a++)for(let b=a;b<=30;b++){
    const all=[]
    for(let t=a;t<=b;t++)all.push(times.filter(v=>v>=t&&v<t+1e6).length)
    assert.deepEqual(possibleCounts(times,a,b),[Math.min(...all),Math.max(...all)])
  }
})

function summary(){
  return {profile:binding.profile,hostEvidence:'device',kind:'character',endReason:'page-complete',
    structureComplete:true,allGatesMet:false,rows:{frames:22,blocks:3,provided:true,finishFrames:22,problems:[]},
    segments:[{i:0,name:'side',relMs:0},{i:1,name:'turn',relMs:42000}],
    windows:[10000,52000].map((a,i)=>({name:i?'turn':'side',qualified:true,anchor:'start',plannedFromMs:a,
      edgesMs:[a,a+30000],rowsGapInWindow:[],cpuPct:110,clockErrMs:90,startErrorMs:0,
      submitHz:i?.03:0,poseHz:0,pose:{sourceHz:60,fixed1s:0,sliding1s:0},
      layer:{perSecond:Array(28).fill(25),fps:25,coveredS:28,plannedS:30,trimmedS:2,maxMs:40,p95Ms:40,
        sliding1s:25,fixed1s:25,truncatedAtEnd:false,overlapLost:false}}))}
}
test('a complete structure is not a gate pass; reject missing or incompatible comparisons',()=>{
  const x=read(packets()),host=summary(),a=digest(binding,x,host)
  assert(!a.host.collectorAllGatesMet&&a.completeForComparison)
  assert.equal(a.host.observed[1].comparison.frameMatch,null)
  const b={...a,source:{...a.source,tag:'R248C6'}}
  assert(checkPair(a,b,pin,pin))
  assert.throws(()=>checkPair(a,b,pin,'a'.repeat(64)))
  for(const key of ['hz','profile','trace','zoom','manifest','motion'])
    assert.throws(()=>checkPair(a,{...b,source:{...b.source,[key]:!b.source[key]}},pin,pin))
  assert.throws(()=>checkPair(a,a,pin,pin))
  assert.throws(()=>checkPair(a,digest(binding,null,host),pin,pin))
  assert.throws(()=>digest(binding,{...x,fixture:true},host))
  assert.throws(()=>digest(binding,x,{...host,profile:'bmask-84'}))
  assert.throws(()=>digest(binding,x,{...host,rows:{...host.rows,frames:20}}))
})
test('keep overlapping, truncated, shifted, wrong-count and missing host spans unqualified',()=>{
  for(const change of [w=>{w.layer.overlapLost=true},w=>{w.layer.truncatedAtEnd=true},w=>{w.qualified=false},
    w=>{w.layer.coveredS=21},w=>{w.rowsGapInWindow=[[10000,11000]]},w=>{w.edgesMs[1]=43000},
    w=>{w.submitHz=44},w=>{w.pose.sourceHz=48},w=>{w.pose.fixed1s=1},w=>{w.error='redacted'}]){
    const h=summary();change(h.windows[0])
    const r=digest(binding,read(packets()),h)
    assert(!r.completeForComparison);assert.equal(r.host.observed[0].comparison,null)
  }
  const host=summary();host.windows[1].edgesMs=[1,100000]
  assert.throws(()=>digest(binding,null,host))
})
