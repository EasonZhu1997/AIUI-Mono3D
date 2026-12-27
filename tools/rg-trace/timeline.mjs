// Local, aggregate-only view of a continuous RG trace. Never include the
// source path, pose keys or raw capture in the HTML.
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {analyze,readTrace} from './analyze.mjs'

export function timeline(trace){
  const {durationUs,samples}=trace
  const {full,returned,alignedAndRolling,targetHz}=analyze(trace)
  const bins=Array.from({length:Math.ceil(durationUs/1e6)},(_,i)=>({
    second:i,changes:0,submitted:0,hits:0,maxGapUs:0,workUs:0,lagUs:0
  }))
  let last
  for(const row of samples){
    if(row.t>=durationUs)break
    const bin=bins[Math.floor(row.t/1e6)]
    bin.submitted++
    if(row.cache==='hit')bin.hits++
    bin.workUs+=row.work
    bin.lagUs+=row.flush-row.t
    if(!row.changed||row.flush>=durationUs)continue
    const end=bins[Math.floor(row.flush/1e6)]
    end.changes++
    if(last!==undefined)end.maxGapUs=Math.max(end.maxGapUs,row.flush-last)
    last=row.flush
  }
  return {durationUs,targetHz,submitted:full.submitted,changes:returned.changes,
    late:returned.lateChanges,hits:full.cache.hit.count,p95GapUs:returned.gaps.p95Us,
    worst1s:alignedAndRolling.rolling,bins}
}

export function timelineHTML(data){
  return '<!doctype html><html lang="en"><meta charset="utf-8">'+
    '<meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<title>Mono3D · RG playback timeline</title><style>'+
    'body{margin:5vw auto;padding:0 4vw;max-width:1180px;background:#101b19;color:#e0f3ed;font:16px/1.5 system-ui}'+
    'h1{font-weight:550;letter-spacing:-.03em}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:1rem}'+
    'section{border-top:2px solid #61ebaf;padding-top:10px}strong{display:block;font-size:1.6rem}'+
    'svg{width:100%;margin-top:1rem;cursor:crosshair;background:#142a25}input{width:100%;accent-color:#61ebaf}'+
    'button{background:#61ebaf;color:#101b19;border:0;padding:8px 14px;border-radius:6px;font:inherit;cursor:pointer}'+
    'small,p{color:#bad6cc}output{display:block;font-variant-numeric:tabular-nums;padding:1rem 0}'+
    'code{overflow-wrap:anywhere}</style><h1>Mono3D · RG playback timeline</h1>'+
    '<p>Historical host callbacks and returns. Display refresh and physical light output were not measured.</p>'+
    '<main></main><svg viewBox="0 0 1080 244" role="img" aria-label="Changes and return gaps by second"></svg>'+
    '<small>Mint bars show changed poses returned per second. Orange marks show the longest gap ending in each second. Each scale starts at zero.</small>'+
    '<input type="range" min="0" value="0" aria-label="Second"><button>Jump to worst window</button><output></output>'+
    '<p>Submission counts, hits and mean work use sampling time. Return gaps exclude late final returns. Callback lag is included in work.</p>'+
    '<small>Source SHA-256 <code></code></small><script>const data='+JSON.stringify(data).replaceAll('<','\\u003c')+';\n'+
    '('+render.toString()+')(data)</script></html>'
}

// Runs in the offline report only.
function render(data){
  const {bins,worst1s,changes,hits,late,submitted,p95GapUs}=data
  const get=selector=>document.querySelector(selector)
  const ms=us=>us==null?'—':(us/1000).toFixed(2)+' ms'
  for(const [label,value] of [['Changes returned',changes],['Worst rolling 1 s',worst1s?.count??'—'],
    ['Return gap p95',ms(p95GapUs)],['Late changes',late],['Hits / submissions',hits+' / '+submitted]]){
    const section=document.createElement('section'),strong=document.createElement('strong')
    strong.textContent=value
    section.append(label,strong)
    get('main').append(section)
  }
  get('code').textContent=data.sha256
  const chart=get('svg'),input=get('input')
  const peak=bins.reduce((n,b)=>Math.max(n,b.changes),data.targetHz)
  const gap=bins.reduce((n,b)=>Math.max(n,b.maxGapUs),1)
  const step=1080/bins.length
  function path(color,d,width){
    const line=document.createElementNS('http://www.w3.org/2000/svg','path')
    line.setAttribute('stroke',color)
    line.setAttribute('stroke-width',width)
    line.setAttribute('d',d)
    chart.append(line)
    return line
  }
  path('#60dcae',bins.map((b,i)=>'M'+((i+.5)*step)+' 160v-'+150*b.changes/peak).join(''),step*.9)
  path('#ffae69',bins.map((b,i)=>'M'+((i+.5)*step)+' 240v-'+70*b.maxGapUs/gap).join(''),step*.9)
  const marker=path('#fff','',2)
  input.max=bins.length-1
  function show(index){
    input.value=Math.max(0,Math.min(index,bins.length-1))
    const b=bins[+input.value]
    marker.setAttribute('d','M'+((b.second+.5)*step)+' 0v244')
    get('output').textContent=b.second+' s · '+b.changes+' changes · '+b.hits+' hits / '+b.submitted+
      ' submissions · max gap '+ms(b.maxGapUs||null)+' · mean work '+ms(b.submitted?b.workUs/b.submitted:null)+
      ' · mean lag '+ms(b.submitted?b.lagUs/b.submitted:null)+' · chart peaks '+peak+' changes and '+ms(gap)
  }
  input.oninput=()=>show(+input.value)
  chart.onpointerdown=e=>show(Math.floor((e.clientX-chart.getBoundingClientRect().left)/chart.clientWidth*bins.length))
  get('button').onclick=()=>show(Math.floor((worst1s?.fromUs??0)/1e6))
  get('button').disabled=!worst1s
  if(worst1s)get('button').textContent='Worst rolling window starts at '+worst1s.fromUs/1e6+' s'
  get('button').click()
  if(!worst1s)show(0)
}

const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const [input,output,...extra]=process.argv.slice(2)
  if(!input||!output||extra.length)throw Error('node tools/rg-trace/timeline.mjs <continuous.json[.gz]> <new.html>')
  const data=timeline(readTrace(input))
  data.sha256=createHash('sha256').update(readFileSync(input)).digest('hex')
  writeFileSync(output,timelineHTML(data),{flag:'wx'})
  const {bins,...summary}=data
  console.log(JSON.stringify(summary))
}
