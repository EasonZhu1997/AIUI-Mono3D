import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {compare} from './gym-stats-bench.mjs'
import {createTimeline} from '../lib/playback.js'

function paired(deltas){
  return compare(deltas.map((delta,i)=>({first:i%2?'on':'off',off:100,on:100+delta})),x=>x)
}

test('paired median interval keeps order effects, low sample counts and missing timings visible',()=>{
  assert.equal(paired([0,0,0,0]).median95Pct,null)
  assert.equal(paired([0,0,0,0]).belowOnePct,false)
  assert.equal(paired(Array(12).fill(.5)).belowOnePct,true)
  assert.equal(paired(Array(12).fill(1)).belowOnePct,false)
  const noisy=paired([-9,-8,-5,-1,0,0,0,0,0,2,4,6])
  assert.deepEqual(noisy.median95Pct.map(Math.round),[-5,2])
  assert.equal(noisy.belowOnePct,false)
  const order=paired(Array.from({length:40},(_,i)=>i%2&&i<22?2:0))
  assert.equal(order.median95Pct[1],0)
  assert.ok(order.byOrderPct[1]>1)
  assert.equal(order.belowOnePct,false)
  assert.throws(()=>paired([-100,0]),/positive timings/)
})

// Exercise the actual viewer callbacks without needing a browser for
// ordinary unit tests. The offline benchmark also runs the whole page.
function viewer(hash,screen){
  const template=readFileSync(new URL('../examples/characters/misa-gym/viewer.html.in',import.meta.url),'utf8')
  const source=template.slice(template.indexOf('const monitor='),template.indexOf('function locale('))
  const writes={hidden:0,stats:0,timeline:0,time:0}
  function count(name,target,key){
    let value=target[key]
    Object.defineProperty(target,key,{get:()=>value,set:x=>{writes[name]++;value=x}})
  }
  const nodes={stats:{hidden:true},timeline:{value:'0'},time:{}}
  if(screen)nodes.stats.attachShadow=()=>screen.root
  const attributes=[]
  for(const id of ['fixed','simulate']){
    let pressed
    nodes[id]={getAttribute:()=>pressed,setAttribute(key,value){
      pressed=value
      attributes.push([id,key,value])
    }}
  }
  count('hidden',nodes.stats,'hidden')
  count('stats',nodes.stats,'textContent')
  count('timeline',nodes.timeline,'value')
  count('time',nodes.time,'textContent')
  const state={state:'running',hz:44,submissions:1,lastDrawMs:1,errors:0}
  let reads=0,reports=0,sorts=0,snapshots=0,queries=0
  class Scratch extends Float64Array{sort(){sorts++;return super.sort()}}
  const status={sport:0,model:1,time:0,loading:false,error:false}
  const context={Float64Array:Scratch,location:{hash},document:screen,window:screen,$:id=>{
      if(id==='timeline'||id==='time')queries++
      return nodes[id]??{children:[],setAttribute(){}}
    },
    catalog:{tracks:[{frames:9000,fps:30}]},ui:{sports:[]},
    gym:{stats(){reads++;return state},status(){snapshots++;return status},
      report(){reports++;return {assets:{cacheBytes:120,cachePeak:345}}}}}
  // No standalone wall clock or scheduling API is present.
  runInNewContext(source,context)
  return {nodes,writes,attributes,reads:()=>reads,reports:()=>reports,sorts:()=>sorts,state,status,display:context.showStats,
    snapshots:()=>snapshots,queries:()=>queries,tracks:context.catalog.tracks,handler:context.progress,
    change:()=>context.render(status),submit:(at,costMs,frame={})=>context.progress(frame,{at,costMs})}
}

test('committed clips keep exact progress through seeks, cuts and loops without a status clone',()=>{
  const stamp=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
  for(const hash of ['','#mono3d-stats']){
    const v=viewer(hash)
    v.tracks.push({frames:120,fps:48})
    let at=0
    for(const sport of [0,1,0]){
      const {frames:count,fps}=v.tracks[sport],seconds=count/fps
      const line=createTimeline({sport,count,fps},{offsetMs:1.5})
      for(const ms of [0,1,50,99,1000,59998.5,60000,seconds*1000,0]){
        const frame=line.sample(ms),time=frame.phase*count/fps
        const label=seconds>=10?stamp(time)+' / '+stamp(seconds):time.toFixed(2)+' / '+seconds.toFixed(2)+' s'
        const pos=String(Math.round(1000*time/seconds))
        Object.assign(v.status,{sport,time})
        v.state.submissions++
        v.submit(at+=33,1,frame)
        assert.equal(v.nodes.timeline.value,pos)
        assert.equal(v.nodes.time.textContent,label)
        // Repair external edits even when the mapped text has not changed.
        v.nodes.timeline.value='999'
        v.nodes.time.textContent='stale'
      }
    }
    assert.equal(v.snapshots(),0)
    assert.equal(v.queries(),2)
    v.status.time=0
    v.submit(at+33,1)
    assert.equal(v.snapshots(),1)
    assert.equal(v.nodes.timeline.value,'0')
    assert.equal(v.nodes.time.textContent,'0:00 / 5:00')
  }
})

test('camera updates do not rewrite unchanged view toggles',()=>{
  const v=viewer('')
  v.status.mode='fixed'
  v.change()
  v.status.yaw=20
  v.change()
  v.status.mode='simulate'
  v.change()
  v.change()
  assert.deepEqual(v.attributes,[
    ['fixed','aria-pressed','true'],['simulate','aria-pressed','false'],
    ['fixed','aria-pressed','false'],['simulate','aria-pressed','true']
  ])
})

test('one bounded edit retains the full text through digit growth, fallback, errors and pause',()=>{
  const v=viewer('#mono3d-stats')
  let edits=0
  const node=v.nodes.stats.firstChild={data:'',replaceData(offset,n,value){
    this.data=this.data.slice(0,offset)+value+this.data.slice(offset+n)
    edits++
  }}
  v.submit(0,1)
  assert.equal(v.sorts(),1)
  for(let i=1;i<=100;i++){
    v.state.submissions++
    v.state.lastDrawMs=i+.5
    v.submit(i*500,i+.5)
    const history=Array.from({length:Math.min(i,60)},(_,j)=>i-j+.5)
    if(i<60)history.push(1)
    const p=history[history.length-Math.ceil(history.length*.95)]
    assert.equal(node.data,'running · 44 Hz · '+(i+1)+' submits · '+(i+.5).toFixed(2)+
      ' ms · 2.0/s · p95 '+p.toFixed(2)+' ms · fixed · hit — · cache — · 0 errors')
  }
  assert.equal(edits,100)
  node.data='external change'
  v.state.submissions++
  v.submit(50500,13)
  assert.match(node.data,/^running .* 102 submits /)
  assert.equal(edits,100)
  delete node.replaceData
  v.state.submissions++
  v.submit(51000,12)
  assert.match(node.data,/ 103 submits /)
  const sorted=v.sorts()
  v.state.state='paused';v.display()
  assert.match(node.data,/^paused .* 103 submits /)
  v.state.errors=1;v.state.lastErrorPhase='draw';v.display()
  assert.match(node.data,/1 error · draw$/)
  v.state.state='hidden';v.display()
  assert.match(node.data,/^hidden /)
  assert.equal(v.sorts(),sorted)
})

test('stock viewer performs no panel reads or writes, and only changes the slider when needed',()=>{
  for(const hash of ['','#other']){
    const v=viewer(hash)
    assert.equal(v.handler.name,'frameProgress')
    v.submit(0)
    v.status.time=.03
    v.submit(30)
    v.status.time=.3
    v.submit(300)
    assert.equal(v.nodes.timeline.value,'1')
    assert.deepEqual(v.writes,{hidden:0,stats:0,timeline:1,time:1})
    assert.equal(v.reads(),0)
  }
})

test('wide panel mirrors one reading without a geometry read and retains selectable text on fallback',()=>{
  const painted=[]
  const pen={scale(){},measureText:()=>({width:7}),clearRect(){},fillText:t=>painted.push(t)}
  const line={getContext:()=>pen,setAttribute:(name,value)=>{line[name]=value}}
  const screen={devicePixelRatio:2,root:{append(...children){this.children=children}},
    createElement:tag=>tag==='canvas'?line:{append(){}}}
  const v=viewer('#mono3d-stats',screen)
  assert.equal(v.handler.name,'monitorProgress')
  assert.equal(screen.root.children[1],line)
  assert.equal(line.width,2060)
  for(let i=0;i<31;i++){
    v.state.submissions++
    v.submit(i*34,i)
    assert.equal(painted.at(-1),v.nodes.stats.textContent)
    assert.equal(line['aria-label'],v.nodes.stats.textContent)
  }
  assert.equal(painted.length,3)
  v.state.state='paused'
  v.display()
  assert.match(painted.at(-1),/^paused /)
  pen.isContextLost=()=>true
  v.state.errors++
  v.state.lastErrorPhase='draw'
  v.display()
  assert.equal(line.hidden,true)
  assert.match(v.nodes.stats.textContent,/1 error · draw$/)
  assert.equal(painted.length,4)
  for(const mode of ['blocked','narrow','off']){
    const screen={root:{},matchMedia:()=>({matches:mode==='narrow'}),
      createElement(){this.tried=true;throw Error('unavailable')}}
    const fallback=viewer(mode==='off'?'':'#mono3d-stats',screen)
    fallback.submit(0,15)
    assert.equal(!!screen.tried,mode==='blocked')
    if(mode!=='off')assert.match(fallback.nodes.stats.textContent,/p95 15\.00/)
    else assert.equal(fallback.reads(),0)
  }
})

test('the panel uses submission timestamps and reflects pause and resume between ticks',()=>{
  const v=viewer('#mono3d-stats')
  v.submit(100)
  v.submit(599)
  assert.equal(v.reads(),1)
  v.state.submissions++
  v.submit(600)
  assert.match(v.nodes.stats.textContent,/2 submits/)
  v.state.state='paused'
  v.display()
  v.display()
  assert.match(v.nodes.stats.textContent,/^paused /)
  v.state.state='running'
  v.display()
  assert.match(v.nodes.stats.textContent,/^running /)
  assert.equal(v.writes.stats,4)
  assert.equal(v.writes.hidden,1)
  v.state.submissions++
  v.submit(0)
  assert.match(v.nodes.stats.textContent,/3 submits/)
})

test('paused restoration publishes without a status notification and held requests do not create a submission',()=>{
  const v=viewer('#mono3d-stats')
  v.submit(0,1)
  v.state.state='paused'
  v.display()
  const writes=v.writes.stats
  v.state.unchanged=3
  v.change()
  assert.equal(v.writes.stats,writes)
  // Gym.invalidate() can restore a lost canvas without an onChange event.
  v.state.submissions++
  v.submit(1,2)
  assert.equal(v.writes.stats,writes+1)
  assert.match(v.nodes.stats.textContent,/^paused .* 2 submits /)
  v.change()
  assert.equal(v.writes.stats,writes+1)
})

test('the rate excludes idle time and the nearest-rank p95 stays bounded after 4096 draws',()=>{
  const v=viewer('#mono3d-stats')
  v.submit(0,1000)
  assert.match(v.nodes.stats.textContent,/—\/s .* p95 1000\.00 ms .* fixed .* hit — .* cache —/)
  for(let i=1;i<=4096;i++){
    v.state.submissions++
    v.submit(i/10,1000)
  }
  for(let i=1;i<=60;i++){
    v.state.submissions++
    v.submit(500+(i-1)*1000/30,i)
  }
  v.state.submissions++
  v.submit(2500,61)
  assert.match(v.nodes.stats.textContent,/30\.0\/s .* p95 58\.00 ms/)
  assert.equal(v.reports(),0)
  v.state.state='hidden'
  v.display()
  v.state.state='running'
  v.submit(12000,2)
  assert.match(v.nodes.stats.textContent,/^running .* —\/s/)
  v.state.errors=1
  v.state.lastErrorPhase='draw'
  v.display()
  assert.match(v.nodes.stats.textContent,/1 error .* draw$/)
})

test('only completed loads request the full report and paused edits require an actual submission',()=>{
  const v=viewer('#mono3d-stats')
  v.status.loading=true
  v.change()
  v.status.loading=false
  v.change()
  assert.equal(v.reports(),0)
  v.status.loading=true
  v.change()
  v.status.sport=1
  v.status.loading=false
  v.state.hitRate=.25
  v.state.profile={adaptive:true}
  v.change()
  assert.match(v.nodes.stats.textContent,/adaptive .* hit 25\.0% .* cache 120\/345 B/)
  v.state.state='paused'
  v.change()
  v.submit(1000,2)
  const writes=v.writes.stats
  for(let i=1;i<=30;i++){
    v.submit(1000+i,3)
    v.change()
  }
  assert.equal(v.writes.stats,writes)
  assert.equal(v.reports(),1)
  v.state.submissions++
  v.submit(1050,2)
  v.change()
  v.change()
  assert.equal(v.writes.stats,writes+1)
  assert.match(v.nodes.stats.textContent,/2 submits/)
  v.status.error=true
  v.change()
  assert.match(v.nodes.stats.textContent,/load$/)
})
