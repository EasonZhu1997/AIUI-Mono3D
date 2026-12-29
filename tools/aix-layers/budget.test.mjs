import assert from 'node:assert/strict'
import test from 'node:test'
import {once} from 'node:events'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Clock,plane} from '../playback-fixtures.mjs'
import {inspectLayers} from '../inspect/aix-layers.mjs'
import {buildLayers} from './build.mjs'
import {catalog,clientPins,planFor} from './catalog.mjs'
import {bankLoader} from './pages.mjs'
import {actionServer} from './server.mjs'

test('compact inline timed bank can miss cold and read verified OPFS snapshots without a transport',async()=>{
  const plan=planFor('Misa-eye-v3-timed'),pins=clientPins(catalog(plan))
  const files=new Map(),directory={
    keys:()=>files.keys(),
    getFileHandle(name,{create}){
      assert.equal(create,false)
      if(!files.has(name))throw Object.assign(Error('missing'),{name:'NotFoundError'})
      const copy=Uint8Array.from(files.get(name))
      return {getFile:()=>({size:copy.length,arrayBuffer:()=>copy.buffer})}
    }
  }
  const storage={getDirectory:()=>({getDirectoryHandle:()=>directory})}
  const code=bankLoader(false,false,'timed')
  assert.doesNotMatch(code,/\bwx\??\.request\b|\b(?:motionReader|checkedReader)\b|\bfetch\s*\(/)
  const {actionBank}=Function(code+'\nreturn loadBank()')()
  for(const warm of [false,true]){
    const wasm=new WebAssembly.Instance(new WebAssembly.Module(plan.core[plan.name])).exports
    wasm.init()
    const bank=actionBank(wasm,pins,{storage})
    try{
      const parts=pins.assets[0].chunks
      if(warm){
        for(const p of parts)files.set(p.sha256,plan.pack.chunks.get(p.sha256))
        assert(await bank.select(1))
        assert.equal(bank.stats().hits,parts.length)
        assert.equal(bank.stats().current,1)
        await bank.pressure()
        assert.equal(bank.stats().current,1)
      }else{
        await assert.rejects(bank.select(1),/offline cache miss/)
        assert.equal(bank.stats().current,0)
      }
      assert.equal(bank.stats().mode,'opfs')
      assert.equal(bank.stats().requests,0)
    }finally{await bank.dispose()}
  }
})

test('compact Japanese inline pages retain loopback loading, trace, hide and unload',{timeout:60000},async t=>{
  const root=mkdtempSync(join(tmpdir(),'mono3d-layer-http-')),out=join(root,'build'),records=[]
  const server=actionServer(join(out,'actions'),entry=>records.push(entry))
  t.after(()=>{server.close();rmSync(root,{recursive:true,force:true})})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port+'/actions'
  buildLayers(out,{lang:'ja',profile:'timed,gym',base,trace:true,browserCache:true})
  const path=stem=>join(out,'projects',stem+'-ja/pages/index/index.ink')
  const file=path('Misa-eye-v3-timed'),page=readFileSync(file,'utf8')
  for(const text of [page,readFileSync(path('Misa-Gym'),'utf8')]){
    assert(Buffer.byteLength(text)<=131072)
    assert(text.includes(base)&&text.includes('motionOptions.hostCache='))
    assert(!text.includes("import('../../lib/actions.js')"))
  }
  const body=page.split('<script setup>')[1].split('</script>')[0]
    .replace(/^import .+$/gm,'').replace('export default {','return {')
  const create=Function('wx','model','performance','setTimeout','clearTimeout','console',body)
  const host=new Clock(),ctx=plane(),events=[]
  const model={arrayBuffer:()=>readFileSync(join(out,'projects/Misa-eye-v3-timed-ja/assets/misa360.wasm'))}
  const settled=Promise.withResolvers()
  const log=line=>{
    if(!line.startsWith('M3ACTION '))return
    const entry=JSON.parse(line.slice(9))
    events.push(entry)
    if(['ready','failed'].includes(entry.event))settled.resolve(entry)
  }
  // Clock models one scheduled paint with handle zero. Keep independent
  // HTTP deadlines running on real timers during the loopback requests.
  const deadlines=new Set()
  function schedule(fn,delay){
    if(delay<1000)return host.setTimeout(fn,delay)
    const id=setTimeout(fn,delay)
    deadlines.add(id)
    return id
  }
  function cancel(id){
    if(id===0)return host.clearTimeout(id)
    deadlines.delete(id)
    clearTimeout(id)
  }
  const app=create({createCanvasContext:()=>ctx},model,host,schedule,cancel,{log})
  app.setData=d=>Object.assign(app.data,d)
  try{
    app.onShow()
    await app.open()
    assert.equal(app.loop.stats().hz,44)
    assert.equal(records.length,0)
    let calls=0
    app.onKeyUp({code:'ArrowDown',preventDefault(){calls++}})
    assert.equal(calls,1)
    const result=await settled.promise
    assert.equal(result.event,'ready',result.lastError??'load')
    assert.equal(result.current,1)
    assert(result.requests>0&&records.length===result.requests)
    app.onHide()
    assert(!host.timer&&!host.raf)
    app.onShow()
    host.wake()
    assert.equal(app.loop.stats().errors,0)
    assert(ctx.flushes>1)
    assert.equal(events.filter(e=>e.event==='ready').length,1)
  }finally{app.onUnload()}
  assert.equal(deadlines.size,0)
  assert(!host.timer&&!host.raf&&!app.actions)
  const exact=page+' '.repeat(131072-Buffer.byteLength(page))
  writeFileSync(file,exact)
  assert.equal(inspectLayers(out).projects.length,2)
  writeFileSync(file,exact.slice(0,-1)+'é')
  assert.throws(()=>inspectLayers(out),/128 KiB/)
})
