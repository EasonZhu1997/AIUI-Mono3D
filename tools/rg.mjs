// Passive RG sampler. No taps, installation, latency resets or screen recording.
import {execFileSync} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'

export function samples(text){
  const lines=text.trim().split(/\r?\n/)
  const period=Number(lines.shift())
  if(!Number.isSafeInteger(period)||period<=0)throw Error('Missing refresh period')
  const ns=new Set()
  for(const line of lines){
    const cols=line.trim().split(/\s+/)
    if(cols.length!==3||!cols.every(s=>/^\d+$/.test(s)))throw Error('Invalid latency output')
    const t=BigInt(cols[1])
    if(t>0n&&t<(1n<<62n))ns.add(t)
  }
  return {period,ns:[...ns].sort((a,b)=>a<b?-1:1)}
}

export function summarize(ns,seconds){
  if(!Number.isInteger(seconds)||seconds<1||seconds>600)throw RangeError('duration')
  const per=Array(seconds).fill(0),intervals=[]
  const end=ns[0]+BigInt(seconds)*1000000000n
  if(ns.at(-1)<end)throw Error('Incomplete window')
  let frames=0
  for(const time of ns){
    if(time>=end)break
    if(frames)intervals.push(Number(time-ns[frames-1])/1e6)
    per[Number((time-ns[0])/1000000000n)]++
    frames++
  }
  if(frames<2)throw Error('Insufficient frames')
  intervals.sort((a,b)=>a-b)
  const percentile=p=>intervals[Math.floor((intervals.length-1)*p)]
  return {seconds,frames,fps:+((frames-1)*1e9/Number(ns[frames-1]-ns[0])).toFixed(3),
    min1:Math.min(...per),p95Ms:percentile(.95),p99Ms:percentile(.99),maxMs:intervals.at(-1),
    over25Ms:intervals.filter(dt=>dt>25).length,per}
}

async function measure(seconds,layer){
  if(!Number.isInteger(seconds)||seconds<1||seconds>600||!/^#\d+$/.test(layer))
    throw Error('Usage: node tools/rg.mjs <1..600 seconds> [#0]')
  const shell=cmd=>execFileSync('adb',['shell',cmd],{encoding:'utf8',timeout:7000}).trim()
  const layers=shell('dumpsys SurfaceFlinger --list').split(/\r?\n/)
  if(layers.filter(l=>l===layer).length!==1)throw Error('Expected one matching foreground layer')
  const read=()=>{
    const [window,...out]=shell("dumpsys window | grep mCurrentFocus; dumpsys SurfaceFlinger --latency '"+layer+"'").split(/\r?\n/)
    if(!window.includes('mCurrentFocus=Window{'))throw Error('Cannot verify the foreground window')
    return {window,...samples(out.join('\n'))}
  }
  const initial=read(),ns=[]
  if(!initial.ns.length)throw Error('No presentation data. Open a running scene first.')
  let last=initial.ns.at(-1)
  const deadline=performance.now()+(seconds+10)*1000
  while(performance.now()<deadline){
    await wait(500)
    const next=read()
    if(initial.window!==next.window||initial.period!==next.period)throw Error('Window or refresh rate changed')
    if(!next.ns.includes(last))throw Error('Missing overlap. Check ADB speed and layer identity.')
    for(const time of next.ns)if(time>last){ns.push(time);last=time}
    if(ns.length&&last-ns[0]>=BigInt(seconds)*1000000000n)
      return {layer,refreshNs:initial.period,...summarize(ns,seconds)}
  }
  throw Error('Insufficient new presentations. Check layer or paused state.')
}

// Early Node 22 resolves the module URL but may keep a symlink in argv.
const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const result=await measure(Number(process.argv[2]),process.argv[3]??'#0')
  console.log(JSON.stringify(result,null,2))
}
