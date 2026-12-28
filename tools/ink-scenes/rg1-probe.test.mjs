import assert from 'node:assert/strict'
import test from 'node:test'
import {mark,session,shortBuffer,minuteBuffer} from './rg1-probe.mjs'
import {inspectPage,limit} from './codec.mjs'
import {source} from './sources.mjs'
import {mountPage} from './verify.mjs'

function open(character=true){
  const messages=[],tag='M3RG1_FIX '
  let stopped=0
  const build=Function('console','Date','performance','return ('+session.toString()+')')(
    {log:line=>messages.push(JSON.parse(line.slice(tag.length)))},{now:()=>1700000000000},{now:()=>123})
  const api=build(tag,84,character,0,false,shortBuffer,()=>stopped++)
  assert(api.ready({}))
  assert(!api.due(5))
  return {api,messages,stopped:()=>stopped}
}

test('short wire follows actual committed poses including same-value rows and mutated views',()=>{
  const {api,messages,stopped}=open()
  const pose=new Int16Array([3])
  for(let i=0;i<31;i++){
    if(i===2)pose[0]++
    api.submit(i+5,i+6,i,900+i,pose,Math.PI/2)
  }
  assert.deepEqual(messages,[['ready',84,0,1],['start',5,1700000000000]])
  assert(api.due(84005))
  assert.deepEqual(messages[2][2].slice(0,8),[0,null,null,1000,0,900,900000,null])
  assert.equal(messages[2][2][13],900)
  assert.equal(messages[2][2][21],902)
  assert.deepEqual(messages.slice(2,-1).map(m=>m[1]),[0,10,20,30])
  assert.deepEqual(messages.at(-1),['finish',31,'complete',84000])
  api.finish('hidden')
  assert.equal(stopped(),1)
  assert.equal(api.ready({}),false)
  assert.equal(messages.length,7)
})

test('no character has no pose, hidden and broken clocks cannot produce a complete run',()=>{
  const {api,messages}=open(false)
  api.submit(5,6,0,null,null,NaN)
  api.finish('hidden',100)
  api.finish('hidden',110)
  assert.deepEqual(messages.slice(-3),[['interrupted',1,95],
    ['rows',0,[0,null,null,1000,0,null,null,null]],['finish',1,'hidden',95]])
  const bad=open(false)
  bad.api.submit(5,7,0,null,null,NaN)
  bad.api.submit(5,6,0,null,null,NaN)
  assert.equal(bad.messages.at(-1)[2],'invalid')
  assert(bad.messages.some(m=>m[0]==='error'&&m[1]==='clock'))
  const tiny=shortBuffer(()=>{})
  for(let i=0;i<8192;i++)assert(tiny.submit(i,i,i,i,i,0,0))
  assert.equal(tiny.submit(8192),false)
})

test('240 synthetic minutes at 44 Hz keep late edges, fixed bins and the sliding sweep separate',()=>{
  const reports=[]
  const m=minuteBuffer(row=>reports.push(row),()=>123,true)
  for(let i=0;i<240*60*44;i++){
    const t=i*1000/44
    if(t>58000&&t<58433.8)continue
    m.submit(t,t,t,t,t,i,0,true,i>0)
    if(t===58000)m.submit(58433.8,58433.8,58433.8,58433.8,58433.8,i+1,0,true,true)
  }
  m.finish(14400000)
  const mins=reports.filter(m=>m[0]==='min')
  assert.equal(mins.length,240)
  assert.deepEqual(mins.at(-1).slice(1,6),[240,14400000,2640,2640,44])
  assert(Math.abs(mins[0][7]-433.8)<1e-8)
  assert.equal(mins[0][8],1)
  assert.equal(mins[0][11],123)
  // The first 19 missed events include one replacement at +433.8 ms.
  assert.equal(mins[0][12],44-19+1)
  assert.deepEqual(reports.find(m=>m[0]==='gaps')[3][0].slice(0,2),[58000,58433.8])
  const sparse=[]
  const other=minuteBuffer(row=>sparse.push(row),()=>0,false)
  for(let i=0;i<60;i++){
    const t=i*1000+(i%2?990:5)
    other.submit(t,t,t,t,t,i,0,false,true)
  }
  other.finish(179999)
  assert.equal(sparse.length,2)
  assert.equal(sparse[0][5],1)
  assert.equal(sparse[0][12],0)
  assert.equal(sparse[1][3],0)
})

test('debug hooks are opt-in and never restart after a direct unload',async()=>{
  assert.throws(()=>mark('','eye-b',{tag:'X '}))
  assert.throws(()=>mark('','cube-1x',{tag:'OK',reference48:true}))
  const plain=await source('cube-2x')
  assert(!plain.page.includes('M3RG1_'))
  for(const name of ['eye-b','cube-2x']){
    const spec=await source(name,{measurement:{tag:'TEST1234',trace:true}})
    assert(inspectPage(spec.page,name).size<=limit)
    const {app,host,log}=await mountPage(spec,false,{epoch:1700000000000})
    host.wake()
    app.onUnload()
    app.onShow?.()
    const messages=log.filter(s=>s.startsWith('M3RG1_TEST1234 ')).map(s=>JSON.parse(s.split(' ')[1]))
    assert.deepEqual(messages.map(m=>m[0]),['ready','start',...(name==='eye-b'?['seg']:[]),'interrupted',...(name==='cube-2x'?['frames']:[]),'rows','finish'])
    assert.equal(messages.at(-1)[2],'hidden')
    assert(!host.raf&&!host.timer)
  }
})

test('a terminal eye run disposes the actual owner even if row delivery throws',()=>{
  const owner={},messages=[]
  let calls=0
  const build=Function('console','return ('+session.toString()+')')({log:line=>messages.push(line)})
  const meter=build('TEMP ',84,true,900,false,()=>({
    finish(){throw Error('lost rows')}
  }),(p,reason)=>{assert.equal(p,owner);assert.equal(reason,'hidden');calls++},true)
  assert(meter.ready(owner))
  assert.throws(()=>meter.finish('hidden'),/lost rows/)
  meter.finish('hidden')
  assert.equal(calls,1)
  assert(!messages.some(m=>m.includes('"finish"')))
  assert(meter.done&&!meter.ready({})&&meter.due(100))
})

test('RG1 eye runs release their owner at finish or interruption while the page stays registered',async()=>{
  for(const name of ['eye-r2','eye-b','eye-stock']){
    const spec=await source(name,{measurement:{tag:'LIFE1',reference48:name==='eye-r2'}})
    assert(inspectPage(spec.page,name).size<=limit)
    assert(!spec.page.includes('LIFE_EXIT'))
    for(const reason of ['complete','hidden']){
      const {app,host,log,ctx}=await mountPage(spec,false,{epoch:1800000000000})
      const owner=app.loop
      host.advance(500)
      const stale=host.timer.fn,last=ctx.flushes
      if(reason==='hidden')app.onHide()
      else host.wake(84000)
      assert.equal(owner.resourceStats().disposed,true)
      assert.equal(owner.resourceStats().bytes,0)
      assert.equal(app.loop,null)
      if(reason==='complete')assert.equal(app.data.hint,'已结束')
      assert(!host.timer&&!host.raf)
      app.onShow()
      await app.onReady()
      stale()
      app.onUnload();app.onUnload()
      stale()
      assert.equal(ctx.flushes,last)
      assert(!host.timer&&!host.raf)
      const finishes=log.filter(line=>line.startsWith('M3RG1_LIFE1 ["finish"'))
      assert.equal(finishes.length,1)
      assert.deepEqual(JSON.parse(finishes[0].split(' ')[1]).slice(1,3),[last,reason])
    }
  }
})
