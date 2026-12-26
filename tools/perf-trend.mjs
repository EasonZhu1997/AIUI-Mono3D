// Read the JSON emitted by the existing benchmarks. Never use the target Hz,
// virtual deadlines or reciprocal draw duration as a measured frame rate.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'

function positive(n,name){
  assert.ok(Number.isFinite(n)&&n>0,'Invalid '+name)
  return n
}
function keyed(rows,key){
  assert.ok(Array.isArray(rows)&&rows.length,'Missing benchmark rows')
  const map=new Map()
  for(const row of rows){
    const name=key(row)
    assert.ok(name&&!map.has(name),'Missing or duplicate benchmark row '+name)
    map.set(name,row)
  }
  return map
}
export function trend(base,head){
  const same=(a,b,fields)=>{
    for(const key of fields){
      assert.ok(a[key]!=null&&a[key]!=='','Missing '+key)
      assert.deepEqual(b[key],a[key],'Mismatched '+key)
    }
  }
  same(base,head,['format','benchmark','platform','arch','release','cpu','node'])
  assert.equal(base.format,1,'Unknown benchmark format')
  const metrics=[]
  function metric(name,before,after,higherBetter=false){
    positive(before,name);positive(after,name)
    // Drop only arithmetic noise (1.1 ms vs 1 ms otherwise reports >10%).
    const change=Number((100*(after-before)/before).toPrecision(14))
    const worse=higherBetter?-change:change
    assert.ok(Number.isFinite(worse),name)
    const status=worse>20?'fail':worse>10?'warn':'ok'
    metrics.push({name,before,after,higherBetter,changePercent:change,status})
  }
  function compare(rows,other,key,check){
    const a=keyed(rows,key),b=keyed(other,key)
    assert.deepEqual([...a.keys()].sort(),[...b.keys()].sort(),'Mismatched workload')
    for(const [name,x] of a)check(name,x,b.get(name))
  }
  if(base.benchmark==='horse-cpu'){
    same(base,head,['width','height','vertices','triangles'])
    compare(base.rows,head.rows,r=>r.view&&r.sample&&r.view+' '+r.sample,(name,a,b)=>{
      same(a,b,['frames'])
      for(const key of ['median_ms','p95_ms'])metric(name+' '+key,a[key],b[key])
    })
  }else if(base.benchmark==='eye-reuse'){
    same(base,head,['pairs'])
    compare(base.results,head.results,r=>r.scene,(name,a,b)=>{
      same(a,b,['verifiedFramesPerMode'])
      for(const row of [a,b]){
        assert.equal(row.rgbaDiff,0,name+' RGBA')
        assert.equal(row.depthDiff,0,name+' depth')
      }
      for(const mode of ['off','on'])for(const key of ['cpuMs','wallMs'])
        metric(name+' '+mode+' '+key,a[mode][key],b[mode][key])
    })
  }else if(base.benchmark==='eye-playback'){
    same(base,head,['width','height','hz','sourceHz','kernels'])
    assert.deepEqual(head.trace,base.trace,'Mismatched input trace')
    for(const mode of ['r2','b']){
      const a=base.wall[mode].stats,b=head.wall[mode].stats
      const rate=s=>{
        assert.equal(s.overflow,false,'Truncated playback metrics')
        return positive(s.submit.count,'submit.count')*1000/positive(s.spanMs,'spanMs')
      }
      metric(mode+' Node submits/s',rate(a),rate(b),true)
      metric(mode+' submit p95GapMs',a.submit.p95GapMs,b.submit.p95GapMs)
      metric(mode+' p95DrawMs',a.p95DrawMs,b.p95DrawMs)
    }
  }else throw Error('Unsupported benchmark '+base.benchmark)
  const status=metrics.some(m=>m.status==='fail')?'fail':metrics.some(m=>m.status==='warn')?'warn':'ok'
  return {format:1,benchmark:base.benchmark,baseline:base.revision,current:head.revision,
    warnAbovePercent:10,failAbovePercent:20,status,metrics}
}

// Early Node 22 lacks import.meta.main. argv keeps links that ESM resolves.
const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const {positionals,values}=parseArgs({allowPositionals:true,options:{enforce:{type:'boolean'}}})
  if(positionals.length!==2)throw Error('node tools/perf-trend.mjs BASE.json CURRENT.json [--enforce]')
  const summary=trend(...positionals.map(file=>JSON.parse(readFileSync(file,'utf8'))))
  console.log(JSON.stringify(summary,null,2))
  if(values.enforce&&summary.status==='fail')process.exitCode=1
}
