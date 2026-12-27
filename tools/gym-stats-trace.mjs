// Renderer attribution only. Tracing and the DOM observer are deliberately
// absent from both arms of the paired performance benchmark.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {loadavg} from 'node:os'
import {pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {report} from './bench-report.mjs'
import {withBrowser} from './gym-stats-bench.mjs'
import {measure} from './gym-stats-probe.mjs'

const stages=['UpdateLayoutTree','Layout','PrePaint','Paint','Layerize']
const begin='mono3d-start',end='mono3d-end'

// A document Paint can contain a child Paint. Union their main-thread
// intervals. Never sum nested categories or count another renderer thread.
function union(items,clock,duration){
  if(!items.length||items.some(e=>!Number.isFinite(e[clock])||!Number.isFinite(e[duration])))return null
  let total=0,last=-Infinity
  for(const e of items.slice().sort((x,y)=>x[clock]-y[clock])){
    const finish=e[clock]+e[duration]
    total+=Math.max(0,finish-Math.max(e[clock],last))
    last=Math.max(last,finish)
  }
  return total
}
export function traceStats(events){
  const marks=events.filter(e=>e.name===begin||e.name===end).sort((x,y)=>x.ts-y.ts)
  assert.deepEqual(marks.map(m=>m.name),[begin,end])
  const [a,b]=marks
  assert.ok(a.pid===b.pid&&a.tid===b.tid&&a.ts<b.ts,'Inconsistent measurement marks')
  const main=events.filter(e=>e.pid===a.pid&&e.tid===a.tid&&e.ts>=a.ts&&e.ts<b.ts)
  const cost=items=>({count:items.length,threadUs:union(items,'tts','tdur'),wallUs:union(items,'ts','dur')})
  const result={}
  for(const stage of stages){
    const all=main.filter(e=>e.name===stage&&e.ph==='X')
    result[stage]=cost(all)
    if(stage==='Layout'||stage==='Paint'){
      const panel=all.filter(e=>e.panel)
      result[stage].panel=cost(panel)
      result[stage].other=cost(all.filter(e=>!e.panel))
    }
  }
  return result
}

async function diagnose(call,evaluate,trace,enabled,frames){
  const startup=await evaluate('gymProbe.ready')
  assert.equal(startup.enabled,enabled)
  const events=[]
  const {root}=await call('DOM.getDocument')
  const {nodeId}=await call('DOM.querySelector',{nodeId:root.nodeId,selector:'#stats'})
  const {node:{backendNodeId}}=await call('DOM.describeNode',{nodeId})
  const record=()=>evaluate('(async()=>{'+
    'const panel=document.getElementById("stats");let writes=0;'+
    'const observer=new MutationObserver(changes=>{writes+=changes.length});'+
    'observer.observe(panel,{subtree:true,childList:true,characterData:true});'+
    'performance.mark("mono3d-start");'+
    'const run=await ('+measure+')('+frames+');'+
    'performance.mark("mono3d-end");writes+=observer.takeRecords().length;observer.disconnect();'+
    'return {run,writes}})()')
  const {run,writes}=await trace(record,e=>{
    if(!stages.includes(e.name)&&e.name!==begin&&e.name!==end)return
    const {name,ph,pid,tid,ts,dur,tts,tdur}=e
    const panel=e.args?.data?.nodeId===backendNodeId||
      !!e.args?.endData?.layoutRoots?.some(root=>root.nodeId===backendNodeId)
    events.push({name,ph,pid,tid,ts,dur,tts,tdur,panel})
  })
  const checks=await evaluate('gymProbe.checks()')
  assert.equal(checks.visible,enabled)
  assert.deepEqual([run.draws,run.uploads,run.submissions,run.errors,checks.errors],[frames,frames,frames,0,0])
  assert.equal(writes>0,enabled)
  return {enabled,writes,run,renderer:traceStats(events)}
}

const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const {values,positionals:[file,...rest]}=parseArgs({allowPositionals:true,
    options:{frames:{type:'string',default:'90'},pairs:{type:'string',default:'2'}}})
  const frames=Number(values.frames),pairs=Number(values.pairs)
  if(!file||rest.length||!Number.isInteger(frames)||frames<60||frames>450||
     !Number.isInteger(pairs)||pairs<1||pairs>8)
    throw Error('node tools/gym-stats-trace.mjs <gym.html> [--frames 60..450] [--pairs 1..8]')
  const hash=()=>createHash('sha256').update(readFileSync(file)).digest('hex')
  const sha256=hash(),url=pathToFileURL(file).href
  const output=await withBrowser(async(product,load)=>{
    const rows=[]
    for(let round=0;round<pairs;round++){
      for(const enabled of round%2?[true,false]:[false,true]){
        const loadBefore=loadavg()
        const result=await load(url+(enabled?'#mono3d-stats':''),'live',
          (...params)=>diagnose(...params,enabled,frames))
        rows.push({round,loadBefore,...result})
      }
    }
    assert.equal(hash(),sha256)
    return report('gym-stats-trace',{product,sha256,offline:true,mode:'live',frames,pairs,rows})
  })
  console.log(JSON.stringify(output,null,2))
}
