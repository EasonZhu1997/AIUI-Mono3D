import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {runInNewContext} from 'node:vm'
import {createPlayback} from '../lib/playback.js'
import {AssetLoader} from '../lib/assets.js'
import {createDebugPanel} from '../examples/debug-panel/panel.js'
import {startPanelDemo} from '../examples/debug-panel/demo.js'
import {debugPage} from '../examples/debug-panel/build.mjs'
import {checkInlinePage} from './bundle.mjs'
import {Clock,plane} from './playback-fixtures.mjs'

function fixture(){
  let writes=0
  const doc=new EventTarget(),nodes=new Map()
  doc.createElement=()=>{
    const el=Object.assign(new EventTarget(),{ownerDocument:doc,dataset:{},hidden:false,
      children:[],append(...nodes){this.children.push(...nodes)},
      replaceChildren(...nodes){this.children=nodes},
      setAttribute(name,value){this[name]=value},click(){this.dispatchEvent(new Event('click'))}})
    let text=''
    return Object.defineProperty(el,'textContent',{
      get:()=>text,set:value=>{writes++;text=String(value)}
    })
  }
  doc.defaultView=new EventTarget()
  doc.getElementById=id=>{
    if(!nodes.has(id))nodes.set(id,doc.createElement())
    return nodes.get(id)
  }
  const root=doc.getElementById('stats')
  const value=key=>root.children.find(row=>row.dataset.metric===key)?.children[1].textContent
  return {doc,root,value,writes:()=>writes}
}

test('panel: uncacheable requests do not invent a table lookup',()=>{
  const {root,value}=fixture(),cache={requestHitRate:0,queryHitRate:null}
  const panel=createDebugPanel(root,()=>({cache}))
  assert.equal(value('requests'),'0.0%')
  assert.equal(value('queries'),'—')
  cache.queryHitRate=0.5
  panel.refresh()
  assert.equal(value('queries'),'50.0%')
  panel.dispose()
})

test('panel: closed windows use submission time, exact draw p95 and genuine missing signals',()=>{
  const {root,value,writes}=fixture()
  let reads=0
  const panel=createDebugPanel(root,()=>{reads++;return {}})
  const submit=(at,costMs,hit)=>panel.onSubmit(null,{at,costMs,hit})
  const before=writes()
  submit(500,100,true) // left boundary
  for(let i=1;i<20;i++)submit(500+50*i,i,i%2===0)
  assert.equal(reads,1)
  assert.equal(writes(),before)
  submit(1500,20,true)
  assert.equal(value('rate'),'20.0')
  assert.equal(value('p95'),'19.00')
  assert.equal(value('hit'),'50.0%')
  for(const key of ['hz','tier','raster','assets','assembly','count','error'])assert.equal(value(key),'—')
  const rendered=writes()
  for(let i=1;i<=20;i++)submit(1500+50*i,i,i%2===0)
  assert.equal(writes(),rendered)
  submit(50)
  assert.equal(value('rate'),'—')
  submit(1050)
  assert.equal(value('rate'),'1.0')
  assert.equal(value('p95'),'—')
  assert.equal(value('hit'),'—')
  // A burst at one timestamp can exceed the bounded capture.
  for(let i=0;i<300;i++)submit(1100,1,false)
  submit(2050,1,false)
  assert.match(value('window'),/已截断/)
  assert.equal(value('p95'),'—')
  assert.equal(value('hit'),'0.0%')
  submit(2100,-1)
  assert.match(value('error'),/monotonic/)
  panel.dispose()
})

test('panel: a missing asset pin stays a visible error with no player or retry loop',async()=>{
  const {doc,value,root}=fixture()
  const host=new Clock()
  doc.getElementById('screen').getContext=()=>plane()
  const app=startPanelDemo(doc,{bytes:'AQ==',version:'test',manifest:{version:'test',format:1,assets:[]}},host)
  try{
    await assert.rejects(app.ready,/empty manifest|WebAssembly/)
    assert.match(value('error'),/^load · /)
    assert.ok(!doc.getElementById('notice').hidden)
    assert.equal(host.timer,null)
    assert.equal(host.raf,null)
  }finally{await app.dispose()}
  doc.getElementById('toggle').click()
  assert.ok(root.hidden&&!root.children.length)
})

test('panel: playback keeps its only clock when disabled and releases it on pause or hide',()=>{
  const {root,value,writes}=fixture()
  const host=new Clock()
  let player,reads=0
  const panel=createDebugPanel(root,()=>{reads++;return {runtime:player.stats()}},{enabled:false})
  player=createPlayback({host,hz:40,draw(){},onSubmit:panel.onSubmit})
  player.play({count:40,fps:40})
  assert.ok(root.hidden)
  assert.equal(reads,0)
  panel.setEnabled(true)
  host.advance(1050)
  assert.equal(value('rate'),'40.0')
  assert.equal(value('hz'),'40 / 40')
  assert.equal(value('p95'),'0.00')
  const samples=reads,changes=writes(),frames=player.stats().submissions
  panel.setEnabled(false)
  host.advance(2100)
  assert.ok(player.stats().submissions>frames)
  assert.equal(reads,samples)
  assert.equal(writes(),changes)
  panel.setEnabled(true)
  assert.equal(value('rate'),'—')
  player.setPaused(true)
  player.setLowPower(true)
  panel.refresh()
  assert.equal(value('state'),'已暂停')
  assert.equal(value('tier'),'低功耗')
  assert.equal(value('hz'),'15 / 40')
  assert.equal(host.timer,null)
  assert.equal(host.raf,null)
  player.setPaused(false)
  player.hide()
  panel.refresh()
  assert.equal(value('state'),'已隐藏')
  assert.equal(host.timer,null)
  assert.equal(host.raf,null)
  player.show()
  panel.dispose();panel.dispose()
  const after=reads
  host.advance(3200)
  panel.setEnabled(true);panel.refresh()
  assert.equal(reads,after)
  assert.ok(root.hidden&&!root.children.length)
  player.dispose()
  assert.equal(host.timer,null)
  assert.equal(host.raf,null)
})

test('panel: resource assembly, cache pressure and last failure retain their own scopes',async()=>{
  const {root,value}=fixture()
  const data=Uint8Array.of(1,2,3,4),version='probe'
  const pin={bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}
  const manifest={version,format:1,assets:[{id:'part',...pin,chunks:[pin]}]}
  const loader=new AssetLoader(manifest,{version,read:()=>data})
  const runtime={lastErrorPhase:'draw',lastError:Error('<invalid frame>')}
  const panel=createDebugPanel(root,()=>({runtime,assets:loader.resourceStats()}))
  try{
    assert.equal(value('error'),'draw · <invalid frame>')
    await loader.load('part')
    panel.refresh()
    assert.equal(value('assembly'),'0 / 4 B')
    assert.equal(value('assets'),'4 / 4 B')
    await loader.pressure()
    panel.refresh()
    assert.equal(value('assets'),'0 / 4 B')
  }finally{panel.dispose();await loader.dispose()}
})

for(const r2 of [false,true])test('demo: offline '+(r2?'R2':'stock')+' page runs and unmounts',async()=>{
  const {doc,value,root}=fixture()
  const host=new Clock(),ctx=plane(),get=doc.getElementById
  get('screen').getContext=()=>ctx
  const html=debugPage(r2)
  const script=checkInlinePage('debug-panel.html',html)[1]
  assert.doesNotMatch(script,/\bfetch\s*\(/)
  const app=runInNewContext(script,{document:doc,crypto:globalThis.crypto,AbortController,atob,
    performance:host,setTimeout:host.setTimeout.bind(host),clearTimeout:host.clearTimeout.bind(host)})
  try{
    await app.ready
    assert.ok(ctx.flushes>0)
    assert.equal(get('pressure').hidden,!r2)
    assert.equal(value('raster')==='—',!r2)
    get('pause').click()
    assert.equal(host.timer,null)
    get('motion').value='2'
    get('motion').dispatchEvent(new Event('change'))
    get('power').click()
    assert.equal(value('tier'),'低功耗')
    if(r2){
      get('pressure').click()
      assert.match(value('raster'),/^0 \/ /)
      get('pressure').click()
      assert.equal(get('pressure').textContent,'释放缓存')
    }
    get('pause').click()
    doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'))
    assert.equal(host.timer,null)
    assert.ok(root.hidden)
    doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'))
    assert.ok(host.timer&&!root.hidden)
    get('toggle').click()
    assert.ok(root.hidden)
  }finally{await app.dispose()}
  get('toggle').click()
  assert.equal(root.children.length,0)
  assert.equal(host.timer,null)
})
