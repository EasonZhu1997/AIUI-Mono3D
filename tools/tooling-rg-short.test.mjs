import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {seconds,timeBuckets} from './rg-trace/analyze.mjs'
import {analyzeShort,application,decodeRows,eventSeries,layerSeries,processCPU,quantiles,verifyApplication} from './rg-trace/short.mjs'
import {shortHTML,shortSummary} from './rg-trace/short-report.mjs'
import {shortArchive} from './rg-trace/short-archive.mjs'
import {checkOfflineScript} from './bundle.mjs'

const ready=['ready',40,'test','unused','unused','unused']
const header={mode:'stock',embedded:'test'}
const linesOf=rows=>[ready,[0,rows.flat()],['finish',rows.length]]
const eye=(t,index,hit=0)=>[t,t+10,t+950,t+1000,0,index,0,hit,100,hit?t:t+50,hit?t:t+850]
const decode=(lines,n)=>decodeRows(lines,header,{loadMs:40,records:n},i=>new Uint8Array([i%2]))

test('short capture ranks, nanosecond rolling windows and continuous microseconds stay distinct',()=>{
  assert.equal(quantiles([2,400,1]).p95,2)
  assert.equal(quantiles([]),null)
  const times=[1,999_999_999,1_999_999_999,2_000_000_000]
  const b=timeBuckets(times,3e9,0,1e9)
  assert.deepEqual(b,{bins:[2,1,1],rolling:{from:2,count:1}})
  const s=eventSeries(times,3,1e9)
  assert.deepEqual(s.gap95,[999.999998,1000,.000001])
  assert.equal(s.from,2e-9)
  assert.deepEqual(seconds([0,1e6+1],2e6).rolling,{count:0,fromUs:1})
})

test('deduplicate by complete pose across the boundary and keep callback and submission clocks',()=>{
  const lines=linesOf([eye(9e6,1),eye(10e6-600,3,1),eye(10e6+1000,4),
    eye(11e6,7,1),eye(40e6-800,8)])
  lines.unshift(ready.slice())
  const rows=decode(lines,5)
  const a=application(rows,10,'side')
  assert.deepEqual([a.carryIn,a.lateReturn,a.held],[1,1,0])
  assert.deepEqual([a.callbacks.count,a.sampled.count,a.submit.count,a.effective.count],[3,3,3,2])
  assert.equal(a.effective.per[0],1)
  assert.equal(a.effective.per[1],1)
  assert.equal(a.effective.gap95[0],null)
  assert.equal(a.effective.gap95[1],999)
  assert.equal(a.hitRate,2/3)
  assert.equal(a.raster.p95,.8)
  assert.equal(a.raster.n,1)
  assert.equal(a.upload.p95,.1)
  assert.equal(a.afterPaint.p95,.05)
  assert.deepEqual(a.raster95.slice(0,2),[.8,null])
  const ref={...a,nominalPositions:1800,target:1200,deficit40:1198}
  for(const key of ['submit','sampled','effective'])ref[key]={...a[key],at:a[key].from-1e-6}
  verifyApplication(a,ref)
  assert.throws(()=>verifyApplication(a,{...ref,upload:{...a.upload,p95:.2}}),/upload.p95/)
  assert.throws(()=>verifyApplication(a,{...ref,submit:{...ref.submit,worst1:8}}),/submit.worst1/)
})

test('gym does not infer callback times, cache hits, upload time or raster cost from zeros',()=>{
  const row=(t,i)=>[t,1,i,27e3,0,0,0,0,0,0,0]
  const raw=[['ready',40,'test','boxing'],[0,[row(9e6,1),row(10e6,1),row(11e6,2),row(40e6,3)].flat()],['finish',4]]
  const data=decodeRows(raw,{mode:'gym',embedded:'test',boxing:'boxing'},{loadMs:40,records:4},x=>x)
  const a=application(data,10,'boxing')
  assert.equal(a.held,1)
  assert.equal(a.effective.count,1)
  assert.equal(a.work.p95,27)
  assert.equal(a.readings,0)
  for(const key of ['sampled','callbacks','lateReturn','hitRate','raster','upload','upload95','peak'])
    assert.equal(a[key],null,key)
  assert.throws(()=>application(data,10,'rope'),/sport phase/)
})

test('bad offsets, duplicated ready data, truncated captures and invalid clocks fail closed',()=>{
  for(const change of [
    a=>a[1][0]++,a=>a[1][1].pop(),a=>a[2][1]++,a=>a.splice(1,1),
    a=>a[1][1][9]=9999,a=>a[1][1][7]=2,a=>a[1][1][11]=0,
    a=>a.unshift(['ready',40,'bad','unused','unused','unused'])]){
    const lines=structuredClone(linesOf([eye(0,1),eye(2000,2)]))
    change(lines)
    assert.throws(()=>decode(lines,2),/Invalid RG short/)
  }
  assert.throws(()=>analyzeShort(()=>({tag:'private'})),/Invalid RG short A2 metadata/)
  assert.throws(()=>shortArchive('no-private-path-needed'),/Expected a local RG short ZIP/)
})

test('CPU is tick-weighted, may exceed 100%, and exposes only relative times',()=>{
  const cpu=processCPU([{s:100,ticks:455},{s:101,ticks:505},{s:103,ticks:805}],100)
  assert.deepEqual(cpu.intervals,[{from:0,to:1,pct:50},{from:1,to:3,pct:150}])
  assert.equal(cpu.mean,350/3)
  assert.throws(()=>processCPU([{s:1,ticks:10},{s:1,ticks:11}],100),/CPU order/)
  assert.throws(()=>processCPU([{s:1,ticks:10},{s:2,ticks:9}],100),/CPU order/)
})

test('local report embeds data as inert JSON and four guides share offline commands',()=>{
  const text=shortHTML({windows:[],name:'</script><div>test</div>'})
  const tags=[...text.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)]
  assert.equal(tags.length,2)
  assert.equal(JSON.parse(tags[0][1]).name,'</script><div>test</div>')
  checkOfflineScript(tags[1][1],'short.html','script')
  assert.match(text,/default-src 'none'/)
  assert.doesNotMatch(text,/<script src|<link |<img |fetch\(|WebSocket|XMLHttpRequest/i)
  for(const lang of ['','.en','.fr','.ja']){
    const readme=readFileSync(new URL('rg-trace/README'+lang+'.md',import.meta.url),'utf8')
    for(const field of ['layerHz','intervalHz','layerFps'])assert.ok(readme.includes(field),lang+' '+field)
    for(const cmd of ['short-report.mjs "$RG_SHORT_ZIP" "$out/rg.html"',
      'check-short-report.mjs "$out/rg.html"'])assert.ok(readme.includes(cmd),lang+' '+cmd)
  }
})

test('fixed layer rates exclude the right edge and preserve the interval sidecar rate',()=>{
  const start=71e9
  for(const duration of [30,60]){
    const times=[0,1,2,29,duration].map(t=>start+t*1e9)
    const sf=layerSeries(times,duration)
    assert.equal(sf.count,4)
    assert.equal(sf.per.reduce((a,b)=>a+b),4)
    assert.equal(sf.hz,4/duration)
    assert.equal(sf.intervalHz,3/29)
    assert.equal(sf.fps,.103)
    const [row]=shortSummary({windows:[{sf,cpu:{}}]}).windows
    assert.deepEqual([row.layerHz,row.intervalHz,row.layerFps],[4/duration,3/29,.103])
    assert.throws(()=>layerSeries(times.slice(0,-1),duration),/layer extent/)
    assert.throws(()=>layerSeries([start,...times],duration),/timestamp order/)
  }
})

test('rolling minima and earliest ties agree with all 4096 event masks',()=>{
  for(let mask=0;mask<4096;mask++){
    const times=Array.from({length:12},(_,i)=>11+i).filter((_,i)=>mask>>i&1)
    const counts=Array.from({length:9},(_,i)=>times.filter(t=>t>=11+i&&t<15+i).length)
    const count=Math.min(...counts)
    assert.deepEqual(timeBuckets(times,23,11,4).rolling,{count,from:11+counts.indexOf(count)})
  }
})

test('a Gym pose change in the last byte counts once across the left edge',()=>{
  const a=new Uint8Array(1344),b=a.slice()
  b[1343]=1
  const row=(at,index)=>[at,1,index,0,0,0,0,0,0,0,0]
  const body=[row(9999999,0),row(1e7,1),row(10001234,2),row(4e7,2)]
  const raw=[['ready',40,'test','boxing'],[0,body.flat()],['finish',4]]
  const rows=decodeRows(raw,{mode:'gym',embedded:'test',boxing:'boxing'},
    {loadMs:40,records:4},i=>[a,a.slice(),b][i])
  assert.deepEqual(rows.map(r=>r.changed),[true,false,true,false])
  const app=application(rows,10,'boxing')
  assert.equal(app.submit.count,2)
  assert.equal(app.effective.count,1)
})
