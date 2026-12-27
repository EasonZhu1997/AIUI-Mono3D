// Fixed-size validation runs. Every side uses sample() from the original
// benchmark. In the noise arm "on" is only an order label and stays disabled.
import assert from 'node:assert/strict'
import {appendFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {cpus,loadavg} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {median,report} from './bench-report.mjs'
import {medianInterval,sample,summarizePairs,verifyInputs,verifyPair,withBrowser} from './gym-stats-bench.mjs'
import {pinGymInput} from './check-gym-offline.mjs'

export function schedule(confirm=false){
  const rounds=confirm?40:8
  const frames={replay:confirm?450:240,live:90}
  const order=[]
  for(const mode of ['replay','live']){
    for(let i=0;i<rounds;i++){
      const arms=[1,2].includes(i%4)?['noise','active']:['active','noise']
      for(const arm of arms){
        const reverse=(i%2===1)!==(arm==='noise')
        const sides=reverse?['on','off']:['off','on']
        order.push({mode,arm,round:i+1,frames:frames[mode],sides})
      }
    }
  }
  return {stage:confirm?'confirmation':'pilot',rounds,frames,order}
}

export function tails(xs){
  const sorted=xs.slice().sort((a,b)=>a-b)
  assert.ok(sorted.length&&sorted.every(Number.isFinite),'Missing observations')
  const rank=p=>sorted[Math.ceil(sorted.length*p/100)-1]
  return {p05:rank(5),p95:rank(95),worst:sorted.at(-1)}
}

export function summarizeArm(pairs,mode,frames){
  const metrics=summarizePairs(pairs,mode,frames)
  for(const m of Object.values(metrics))m.tailPct=tails(m.changes)
  const layout={}
  // A zero layout count is valid, especially in synchronous replay.
  // Use signed absolute differences here, not ratios against zero.
  for(const key of ['LayoutCount','RecalcStyleCount','LayoutDurationMs','RecalcStyleDurationMs']){
    const delta=pairs.map(({on,off})=>on.cpu[key]-off.cpu[key])
    const total=side=>pairs.reduce((sum,pair)=>sum+pair[side].cpu[key],0)
    layout[key]={offTotal:total('off'),onTotal:total('on'),medianDelta:median(delta),
      median95:medianInterval(delta),tail:tails(delta)}
  }
  return {metrics,layout}
}

export function summarizeMode({active,noise},mode,frames){
  assert.equal(active.length,noise.length)
  verifyInputs([...active,...noise])
  const a=summarizeArm(active,mode,frames),n=summarizeArm(noise,mode,frames)
  const control=n.metrics.mainThreadMsPerSubmit
  return {active:a,noise:n,primaryBelowOnePct:a.metrics.mainThreadMsPerSubmit.belowOnePct,
    noiseWithinOnePct:!!control.median95Pct&&
      [...control.median95Pct,...control.byOrderPct].every(x=>Math.abs(x)<1)}
}

async function run(file,dir,confirm){
  const plan=schedule(confirm)
  const input=pinGymInput(file),url=pathToFileURL(file).href
  const loadStart=loadavg(),logicalCPUs=cpus().length
  const quiet=load=>load[0]<=logicalCPUs&&load[1]<=logicalCPUs
  mkdirSync(dir)
  const save=(name,value)=>writeFileSync(join(dir,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'})
  const record=value=>appendFileSync(join(dir,'observations.jsonl'),JSON.stringify(value)+'\n')
  save('plan.json',report('gym-stats-plan',{...input.report,loadStart,logicalCPUs,...plan}))
  if(!quiet(loadStart))console.error('High host load. Preserve all observations and flag contention.')
  let current
  try{
    const results=await withBrowser(async(product,load)=>{
      const groups={replay:{active:[],noise:[]},live:{active:[],noise:[]}}
      const summary={}
      let contended=!quiet(loadStart)
      for(const step of plan.order){
        const {mode,arm,round,frames,sides}=step
        const pair={first:sides[0],round,load:loadavg()}
        for(const side of sides){
          const enabled=arm==='active'&&side==='on'
          current={mode,arm,round,side,enabled,inputSha256:input.report.inputSha256}
          record({event:'begin',...current,at:new Date().toISOString(),load:loadavg()})
          input.check()
          const row=await load(url+(enabled?'#mono3d-stats':''),mode,
            (call,evaluate)=>sample(call,evaluate,mode,frames,enabled,mode==='replay'))
          input.check()
          row.inputSha256=input.report.inputSha256
          record({event:'sample',...current,row})
          assert.equal(row.startup.warmupUploads,24)
          pair[side]=row
        }
        pair.loadAfter=loadavg()
        contended||=!quiet(pair.load)||!quiet(pair.loadAfter)
        verifyPair(pair,mode)
        groups[mode][arm].push(pair)
        console.error(mode,arm,round,sides.join('→'),pair.off.cpu.TaskDurationMs,pair.on.cpu.TaskDurationMs)
        if(groups[mode][arm].length===plan.rounds){
          save(mode+'-'+arm+'.json',report('gym-stats',{product,...input.report,mode,arm,offline:true,
            count:frames,rounds:plan.rounds,pairs:groups[mode][arm]}))
          if(groups[mode].active.length===plan.rounds&&groups[mode].noise.length===plan.rounds)
            summary[mode]=summarizeMode(groups[mode],mode,frames)
        }
      }
      input.verify()
      return report('gym-stats-control',{product,...input.report,offline:true,stage:plan.stage,
        rounds:plan.rounds,frames:plan.frames,loadStart,loadEnd:loadavg(),logicalCPUs,contended,summary})
    })
    save('summary.json',results)
    for(const [mode,g] of Object.entries(results.summary)){
      for(const arm of ['active','noise']){
        const m=g[arm].metrics.mainThreadMsPerSubmit
        console.log(mode,arm,'median %',m.deltaPct,'95% interval',m.median95Pct,'p95',m.tailPct.p95)
      }
    }
  }catch(error){
    record({event:'failure',...current,at:new Date().toISOString(),error:error.message})
    throw error
  }
}

const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const {values,positionals:[file,dir,...rest]}=parseArgs({allowPositionals:true,
    options:{confirm:{type:'boolean'}}})
  if(!file||!dir||rest.length)throw Error('node tools/gym-stats-control.mjs <gym.html> <new directory> [--confirm]')
  await run(file,dir,values.confirm)
}
