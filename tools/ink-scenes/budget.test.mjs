import test from 'node:test'
import assert from 'node:assert/strict'
import {copyFileSync,mkdirSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {runInNewContext} from 'node:vm'
import {eyeLayout} from '../../examples/characters/misa-360/direct.js'
import {shareMemberKeys} from '../bundle.mjs'
import {compact,inspectPage,limit} from './codec.mjs'
import {source} from './sources.mjs'
import {mountPage,verify} from './verify.mjs'

test('the optional savings goal cannot relax the required byte count or change a receiver',()=>{
  const script='const $0=[],o={count:0,stepForward(){this.count++;return this},'+
    'get currentValue(){return this.count}};'+
    '$0.push(o.stepForward().currentValue);'.repeat(10)+'JSON.stringify($0)'
  const original=runInNewContext(script),required=shareMemberKeys(script,1)
  const full=shareMemberKeys(script,1,limit)
  assert(full.length<required.length&&required.length<script.length)
  assert.equal(runInNewContext(full),original)
  assert.equal(shareMemberKeys(script,script.length,1),script)
  assert.equal(shareMemberKeys('export default {}',0,2048),'export default {}')
})

test('the copied pairs adapter loads without a key pass and still rejects oversized or nonlocal input',async t=>{
  // Reproduce the old export surface without requiring Git history in a source archive.
  const dir=mkdtempSync(join(tmpdir(),'ink-adapter-')),tools=join(dir,'tools'),sub=join(tools,'ink-scenes')
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  mkdirSync(sub,{recursive:true})
  copyFileSync(new URL('../../LICENSE',import.meta.url),join(dir,'LICENSE'))
  copyFileSync(new URL('codec.mjs',import.meta.url),join(sub,'codec.mjs'))
  symlinkSync(new URL('node_modules',import.meta.url),join(sub,'node_modules'),'junction')
  writeFileSync(join(tools,'bundle.mjs'),'export {checkOfflineScript} from '+
    JSON.stringify(new URL('../bundle.mjs',import.meta.url).href))
  const legacy=await import(pathToFileURL(join(sub,'codec.mjs')))
  const input='<script def>{}</script><script setup>export default {}</script><page>绳 É 走る</page>'
  for(const build of [legacy.compact,compact]){
    const page=await build(input,false)
    const padded=input+' '.repeat(limit-Buffer.byteLength(page))
    assert.equal(inspectPage(await build(padded,false)).size,limit)
    await assert.rejects(build(padded+' ',false),/128 KiB/)
    await assert.rejects(build(padded.slice(0,-1)+'走',false),/128 KiB/)
    await assert.rejects(build(input.replace('export','import "other"; export'),false),/unexpected module/)
  }
})

test('Gym Jog expands the whole actor exactly and preserves every source pose and trace',async t=>{
  const tagged=await source('gym-jog',{measurement:{tag:'LONGSTART123456T',trace:true}})
  const {size}=inspectPage(tagged.page,'gym-jog')
  t.diagnostic('gym-jog '+size+' bytes, '+(limit-size)+' free')
  // mountPage checks the two byte streams before calling WebAssembly.instantiate.
  const epoch=1800000000000
  const {app,ctx,host,log}=await mountPage(tagged,true,{epoch,noDataView:true})
  try{
    assert.equal(app.gym.stats().hz,44)
    assert.equal(app.gym.report().assets,null)
    host.wake(24)
    host.wake(84001)
    assert.equal(ctx.flushes,2)
    const prefix='M3RG1_LONGSTART123456T '
    assert(log.every(s=>s.startsWith(prefix)))
    assert.deepEqual(log.map(s=>JSON.parse(s.slice(prefix.length))),[
      ['ready',84,1,1],['start',0,epoch],
      ['rows',0,[0,0,0,0,0,0,0,null,24000,24000,24000,24000,24000,1,0,null]],
      ['finish',2,'complete',84001]
    ])
    assert(!host.raf&&!host.timer)
  }finally{app.onUnload()}
  const options={trace:true,double:true}
  const proof=await verify(await source('gym-jog',options),options)
  assert.equal(proof.checks,300)
  assert.deepEqual(proof.angles,[0,90])
  assert(proof.traceWindows>0)
})

for(const [name,hz] of [['eye-b',44],['eye-r2',48]]){
  test(name+' longest trace loads and draws without DataView or a frame canceller',async t=>{
    const tag='LONGSTART123456T',epoch=1800000000000
    const spec=await source(name,{measurement:{tag,trace:true,reference48:hz===48}})
    const {size}=inspectPage(spec.page,name)
    t.diagnostic(name+' '+size+' bytes, '+(limit-size)+' free')
    assert.equal(spec.info.hz,hz)
    const {app,ctx,host,log,w}=await mountPage(spec,true,{epoch,noDataView:true})
    const ref=new WebAssembly.Instance(new WebAssembly.Module(spec.original)).exports
    ref.init()
    try{
      assert.equal(app.loop.stats().hz,hz)
      const frames=[0,24,2650,42001,42032]
      for(const ms of frames){
        if(ms)host.wake(ms)
        const row=900+Math.floor(ms*.06)%150
        const yaw=Math.PI/2+Math.max(0,ms-42000)*Math.PI*24/180/1000
        ref.render(row,Math.cos(yaw),Math.sin(yaw),1,0,hz===48?.95:1.025,480,352)
        const plane=(wasm,offset)=>Buffer.from(wasm.memory.buffer,offset,480*352*4)
        assert(Buffer.from(ctx.bytes).equals(plane(ref,eyeLayout.rgba)),'canvas at '+ms)
        for(const offset of [eyeLayout.rgba,eyeLayout.depth])
          assert(plane(w,offset).equals(plane(ref,offset)),'plane '+offset+' at '+ms)
      }
      assert.equal(app.loop.stats().errors,0)
      host.wake(84001)
      assert.equal(ctx.flushes,frames.length)
      const events=log.map(s=>{
        const prefix='M3RG1_'+tag+' '
        assert(s.startsWith(prefix))
        return JSON.parse(s.slice(prefix.length))
      })
      assert.deepEqual(events.map(e=>e[0]),['ready','start','seg','seg','rows','finish'])
      assert.deepEqual(events[0],['ready',84,1,1])
      assert.deepEqual(events[3],['seg',1,'turn',epoch+42001])
      assert.deepEqual(events[4][2],frames.flatMap(ms=>[
        ...Array(5).fill(ms*1000),900+Math.floor(ms*.06)%150,900000+Math.max(0,ms-42000)*240,0]))
      assert.deepEqual(events[5],['finish',frames.length,'complete',84001])
      assert(!host.timer&&!host.raf&&!app.loop)
    }finally{app.onUnload()}
  })
}
