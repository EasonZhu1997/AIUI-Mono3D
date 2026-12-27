// Compare the *same* trusted local Gym build, toggling only its fragment.
// All browser communication uses an anonymous pipe and a throwaway profile.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {existsSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir,loadavg} from 'node:os'
import {pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {setTimeout as delay} from 'node:timers/promises'
import {report,median} from './bench-report.mjs'
import {install,measure} from './gym-stats-probe.mjs'
import {pinGymInput} from './check-gym-offline.mjs'

export async function withBrowser(run){
  const chrome=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync)
  if(!chrome)throw Error('Set CHROME_BIN to Chrome or Chromium')
  const profile=mkdtempSync(join(tmpdir(),'mono3d-stats-'))
  const child=spawn(chrome,['--headless','--no-first-run','--disable-background-networking',
    '--disable-sync','--remote-debugging-pipe','--user-data-dir='+profile,'about:blank'],
    {stdio:['ignore','ignore','inherit','pipe','pipe']})
  const closed=once(child,'close').catch(()=>{})
  const pending=new Map(),errors=[]
  let id=0,buf=''
  function fail(error){for(const p of pending.values())p.reject(error)}
  child.on('error',fail)
  child.on('exit',code=>fail(Error('Chrome exited '+code)))
  child.stdio[3].on('error',fail)
  child.stdio[4].setEncoding('utf8').on('data',section=>{
    buf+=section
    for(let i;(i=buf.indexOf('\0'))!==-1;){
      const m=JSON.parse(buf.slice(0,i))
      buf=buf.slice(i+1)
      if(m.error)pending.get(m.id)?.reject(Error(m.error.message))
      else if(m.id)pending.get(m.id)?.resolve(m.result)
      else if(m.method==='Runtime.exceptionThrown'){
        const e=m.params.exceptionDetails
        errors.push(e.exception?.description??e.text)
      }
      else if(m.method==='Network.webSocketCreated')errors.push('websocket '+m.params.url.slice(0,120))
      else if(m.method==='Network.requestWillBeSent'&&/^(https?|wss?):/.test(m.params.request.url))
        errors.push('external request '+m.params.request.url.slice(0,120))
      else if(m.method==='Page.loadEventFired')child.emit('loaded:'+m.sessionId)
      else if(m.method==='Tracing.dataCollected'||m.method==='Tracing.tracingComplete')
        child.emit(m.method+':'+m.sessionId,m.params)
    }
  })
  function send(method,params={},sessionId){
    const token=++id
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Chrome timeout '+method)),30000)
      pending.set(token,{resolve,reject,timer})
      child.stdio[3].write(JSON.stringify({id:token,method,params,sessionId})+'\0')
    }).finally(()=>{clearTimeout(pending.get(token).timer);pending.delete(token)})
  }
  async function load(url,scenario,action){
    const {targetId}=await send('Target.createTarget',{url:'about:blank'})
    try{
      const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true})
      const call=(method,params)=>send(method,params,sessionId)
      for(const domain of ['Page','Runtime','Network'])await call(domain+'.enable')
      await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0})
      await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,mobile:false,deviceScaleFactor:1})
      if(scenario!==null)
        await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+install+')('+JSON.stringify(scenario)+')'})
      const loaded=once(child,'loaded:'+sessionId,{signal:AbortSignal.timeout(30000)})
      const nav=await call('Page.navigate',{url})
      assert.ok(!nav.errorText,nav.errorText)
      await loaded
      const evaluate=async expression=>{
        const {result,exceptionDetails}=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})
        if(exceptionDetails)throw Error(exceptionDetails.exception?.description??exceptionDetails.text)
        return result.value
      }
      // A separate diagnostic pass may observe renderer trace events. Never
      // enable tracing for the paired threadTicks measurements.
      const trace=async(record,accept)=>{
        const key='Tracing.dataCollected:'+sessionId
        const receive=({value})=>{for(const event of value)accept(event)}
        child.on(key,receive)
        try{
          await call('Tracing.start',{categories:'devtools.timeline,blink.user_timing',
            transferMode:'ReportEvents'})
          try{return await record()}
          finally{
            const done=once(child,'Tracing.tracingComplete:'+sessionId,{signal:AbortSignal.timeout(30000)})
            const [[info]]=await Promise.all([done,call('Tracing.end')])
            assert(!info.dataLossOccurred,'Chrome trace lost events')
          }
        }finally{child.off(key,receive)}
      }
      const row=await action(call,evaluate,trace)
      assert.deepEqual(errors,[])
      return row
    }finally{await send('Target.closeTarget',{targetId})}
  }
  try{return await run((await send('Browser.getVersion')).product,load)}
  finally{
    if(child.pid&&child.exitCode===null&&child.signalCode===null)await send('Browser.close').catch(()=>{})
    await Promise.race([closed,delay(2500,null,{ref:false})])
    if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL')
    await closed
    rmSync(profile,{recursive:true,force:true,maxRetries:3})
  }
}

export async function sample(call,evaluate,mode,count,enabled,verify){
  const metrics=async()=>Object.fromEntries((await call('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]))
  const startup=await evaluate('window.gymProbe.ready')
  startup.loadEndMs=await evaluate('performance.getEntriesByType("navigation")[0].loadEventEnd')
  assert.equal(startup.enabled,enabled)
  await call('Performance.enable',{timeDomain:'threadTicks'})
  const before=await metrics()
  const run=await evaluate('('+measure+')('+count+')')
  const after=await metrics()
  const cpu={}
  for(const key of ['TaskDuration','ScriptDuration','LayoutDuration','RecalcStyleDuration']){
    const ms=1000*(after[key]-before[key])
    assert.ok(Number.isFinite(ms),key)
    cpu[key+'Ms']=ms
  }
  for(const key of ['LayoutCount','RecalcStyleCount'])cpu[key]=after[key]-before[key]
  run.listeners=[before.JSEventListeners,after.JSEventListeners]
  const checks=await evaluate('window.gymProbe.checks()')
  assert.ok(run.listeners[0]>0)
  assert.equal(run.listeners[0],run.listeners[1])
  assert.equal(run.submissions,count)
  assert.equal(run.draws,count)
  assert.equal(run.uploads,count)
  assert.equal(run.errors,0)
  assert.equal(checks.errors,0)
  assert.equal(checks.visible,enabled)
  if(enabled)assert.match(checks.text,/^running .* Hz .* [1-9]\d* submits .* ms .* 0 errors$/)
  else assert.equal(checks.text,'')
  assert.deepEqual([checks.sport,checks.model,checks.view,checks.size],[0,1,'fixed',[960,704]])
  assert.ok(cpu.TaskDurationMs>0)
  if(mode==='replay'){
    assert.equal(checks.finalState,'running')
    assert.equal(checks.rollUploads,30)
    assert.notEqual(checks.pixels.roll,checks.pixels.paused)
    assert.equal(checks.pixels.restored,checks.pixels.paused)
    assert.ok(run.events.rows.every(Number.isInteger))
    assert.ok(new Set(run.events.rows).size>1)
    if(verify){
      if(enabled){
        assert.match(checks.pauseText,/^paused /)
        assert.match(checks.resumeText,/^running /)
        assert.ok(checks.dom.stats.writes>0&&checks.dom.stats.writes<=6)
      }else assert.equal(checks.dom.stats.writes,0)
      assert.equal(checks.hiddenWrites,0)
      for(const [key,log] of Object.entries(checks.dom))assert.equal(log.redundant,0,key)
    }
  }
  return {startup,run,cpu,checks}
}

export function medianInterval(changes){
  const sorted=changes.slice().sort((a,b)=>a-b)
  // Conservative, distribution-free 95% interval for the paired median.
  // A sample too small for finite endpoints is explicitly inconclusive.
  const n=changes.length
  let i=-1,probability=2**(-n),tail=probability
  while(2*tail<=.05){
    i++
    probability*=(n-i)/(i+1)
    tail+=probability
  }
  return i===-1?null:[sorted[i],sorted[n-1-i]]
}

export function compare(pairs,get){
  const changes=pairs.map(({off,on})=>{
    const a=get(off),b=get(on)
    assert.ok(a>0&&b>0&&Number.isFinite(a)&&Number.isFinite(b),'Expected positive timings')
    return 100*(b/a-1)
  })
  assert.ok(changes.every(Number.isFinite))
  const middle=median(changes),interval=medianInterval(changes)
  const byOrder=['off','on'].map(first=>median(changes.filter((_,j)=>pairs[j].first===first)))
  return {off:median(pairs.map(p=>get(p.off))),on:median(pairs.map(p=>get(p.on))),
    deltaPct:middle,madPct:median(changes.map(x=>Math.abs(x-middle))),byOrderPct:byOrder,
    median95Pct:interval,belowOnePct:!!interval&&Math.max(interval[1],...byOrder)<1,changes}
}

export function verifyPair({off,on},mode){
  assert.equal(off.inputSha256,on.inputSha256,'Different Gym inputs in a pair')
  if(mode==='replay'){
    assert.deepEqual(on.run.events,off.run.events)
    assert.deepEqual(on.checks.controlEvents,off.checks.controlEvents)
    assert.deepEqual(on.checks.pixels,off.checks.pixels)
  }
  assert.deepEqual(on.run.listeners,off.run.listeners)
}

export function verifyInputs(pairs){
  // Historical rows have neither digest. Never mix these with pinned rows.
  const expected=pairs[0].off.inputSha256
  for(const {off,on} of pairs)for(const row of [off,on])
    assert.equal(row.inputSha256,expected,'Different Gym inputs across samples')
}

export function summarizePairs(pairs,mode,count){
  verifyInputs(pairs)
  const stats=get=>compare(pairs,get)
  const summary={loadEndMs:stats(x=>x.startup.loadEndMs),firstUploadMs:stats(x=>x.startup.firstUploadMs),
    mainThreadMsPerSubmit:stats(x=>x.cpu.TaskDurationMs/count)}
  if(mode==='live'){
    summary.scriptMsPerSubmit=stats(x=>x.cpu.ScriptDurationMs/count)
    summary.meanDrawMs=stats(x=>x.run.drawMs/count)
    summary.p95DrawMs=stats(x=>x.run.p95DrawMs)
  }else{
    summary.callbackMsPerSubmit=stats(x=>x.run.callbackMs/count)
    summary.rollMsPerInput=stats(x=>x.checks.rollMs/x.checks.rollUploads)
  }
  return summary
}

const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const {values,positionals}=parseArgs({allowPositionals:true,options:{
    verify:{type:'boolean'},
    mode:{type:'string',default:'live'},pairs:{type:'string',default:'12'},frames:{type:'string',default:'90'}}})
  const rounds=Number(values.pairs),count=Number(values.frames),mode=values.mode
  if(positionals.length!==1||!['live','replay'].includes(mode)||values.verify&&mode!=='replay'||
     !Number.isInteger(rounds)||rounds<2||rounds>100||rounds%2||
     !Number.isInteger(count)||count<30||count>450)
    throw Error('node tools/gym-stats-bench.mjs <gym.html> [--mode live|replay] [--pairs 2,4,...100] [--frames 30..450] [--verify (replay)]')
  const path=positionals[0],url=pathToFileURL(path).href
  const input=pinGymInput(path)
  const output=await withBrowser(async(product,load)=>{
    const pairs=[]
    for(let i=0;i<rounds;i++){
      const order=i%2?['on','off']:['off','on']
      const pair={first:order[0],load:loadavg()}
      for(const side of order){
        const enabled=side==='on'
        input.check()
        pair[side]=await load(url+(enabled?'#mono3d-stats':''),mode,
          (call,evaluate)=>sample(call,evaluate,mode,count,enabled,values.verify))
        input.check()
        pair[side].inputSha256=input.report.inputSha256
      }
      verifyPair(pair,mode)
      pairs.push(pair)
      console.error(mode,i+1,order.join('→'),pair.off.cpu.TaskDurationMs,pair.on.cpu.TaskDurationMs)
    }
    input.verify()
    const summary=summarizePairs(pairs,mode,count)
    return report('gym-stats',{...input.report,product,offline:true,mode,count,rounds,verify:!!values.verify,summary,pairs})
  })
  console.log(JSON.stringify(output,null,2))
}
