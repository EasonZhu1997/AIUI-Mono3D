import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {compileFunction,constants} from 'node:vm'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setImmediate as turn} from 'node:timers/promises'
import {Clock,plane} from '../playback-fixtures.mjs'
import {checkTimedCancellation} from '../timed-cancel-fixtures.mjs'
import {buildTimed} from '../timed-readout.mjs'
import {buildLayers} from './build.mjs'
import {catalog,planFor} from './catalog.mjs'
import {layeredPage} from './pages.mjs'

test('timed layers retain unique keys and disposal after first-pass indentation removal',t=>{
  const page=buildTimed()
  t.after(page.dispose)
  const manifest=catalog(planFor('Misa-eye-v3-timed'))
  const key="if(e.code==='KeyP')",unload='onUnload(){'
  // Exercise this contract even if a later, smaller player fits untrimmed.
  const input=page.ink.replace(/^[ \t]+(?=if\(e\.code==='KeyP'\)|on(?:Unload|Hide|MemoryWarning)\(\)\{)/gm,'')
  for(const hook of [key,unload]){
    assert(input.includes('\n'+hook))
    const missing=hook===key?"if(e.code==='KeyX')":'onExit(){'
    const duplicate=hook===key?key+key:'onUnload(){},onUnload(){'
    for(const replacement of [missing,duplicate])
      assert.throws(()=>layeredPage(input.replace(hook,replacement),manifest,'zh',{browserCache:true}),/Expected one Ink anchor/)
  }
  for(const m of [manifest,{...manifest,runtime:{path:'lib/actions.js'}}]){
    const ink=layeredPage(input,m,'zh',{browserCache:true})
    assert(Buffer.byteLength(ink)<=131072)
    for(const hook of [key,'owner.key(e)',unload,'this.actions?.dispose();this.actions=null;','motionOptions.hostCache.dispose();'])
      assert.equal(ink.split(hook).length,2,hook)
    assert(ink.indexOf('owner.key(e)')<ink.indexOf(key))
  }
})

test('timed cache-only Ink owns both halves of a key delivery',async t=>{
  const root=mkdtempSync(join(tmpdir(),'timed-keys-')),out=join(root,'test')
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  buildLayers(out,{profile:'timed',lang:'zh',defer:true})
  const dir=join(out,'projects/Misa-eye-v3-timed-zh')
  const filename=join(dir,'pages/index/index.ink')
  const ink=readFileSync(filename,'utf8')
  assert(Buffer.byteLength(ink)<=131072)
  const body=ink.split('<script setup>')[1].split('</script>')[0]
    .replace(/^import .+$/gm,'').replace('export default {','return {')
  const create=compileFunction(body,['wx','model','performance','setTimeout','clearTimeout'],
    {filename,importModuleDynamically:constants.USE_MAIN_CONTEXT_DEFAULT_LOADER})
  async function open(){
    const host=new Clock(),ctx=plane(),hints=[]
    const model={arrayBuffer:()=>readFileSync(join(dir,'assets/misa360.wasm'))}
    const app=create({createCanvasContext:()=>ctx},model,host,host.setTimeout.bind(host),host.clearTimeout.bind(host))
    app.setData=d=>{if('hint' in d)hints.push(d.hint);Object.assign(app.data,d)}
    app.onShow();await app.open()
    assert(app.loop&&app.actions)
    return {app,host,hints}
  }
  for(const phase of ['get','call'])for(const cause of ['hide','show','unload','reselect','back','throw']){
    await t.test(phase+' '+cause,async()=>{
      const {app,host,hints}=await open()
      const fault=Error('host rejected')
      let read=0,calls=0,other=0
      function nested(){
        if(cause==='throw')throw fault
        if(cause==='hide'||cause==='show')app.onHide()
        if(cause==='show')app.onShow()
        if(cause==='unload')app.onUnload()
        if(cause==='back')app.onKeyUp({code:'Backspace'})
        if(cause==='reselect')app.onKeyUp({code:'ArrowDown',preventDefault(){other++}})
      }
      const event={code:'KeyR',get preventDefault(){
        read++;if(phase==='get')nested()
        return function(){assert.equal(this,event);calls++;if(phase==='call')nested()}
      }}
      try{
        if(cause==='throw')assert.throws(()=>app.onKeyUp(event),e=>e===fault)
        else app.onKeyUp(event)
        for(let i=0;i<10000&&app.data.hint==='加载动作中';i++)await turn()
        await turn()
        assert.equal(read,1)
        assert.equal(calls,Number(phase==='call'))
        assert.equal(other,Number(cause==='reselect'))
        if(cause==='reselect'){
          assert.equal(hints.length,2);assert.match(hints[1],/不可用/)
        }else assert.deepEqual(hints,[])
      }finally{
        app.onUnload();await turn()
        assert(!host.raf&&!host.timer&&!app.actions)
      }
    })
  }
  await t.test('return from a late module cannot revive a hidden or disposed choice',async()=>{
    for(const what of ['hide','unload','reselect']){
      const {app,host,hints}=await open()
      const key=code=>app.onKeyUp({code})
      key('ArrowDown')
      assert.deepEqual(hints,['加载动作中'])
      if(what==='hide'){app.onHide();app.onShow()}
      if(what==='unload')app.onUnload()
      if(what==='reselect')key('KeyR')
      const final=hints.slice()
      for(let i=0;i<10000&&what==='reselect'&&app.data.hint==='加载动作中';i++)await turn()
      await turn();await turn()
      if(what==='reselect'){
        assert.equal(hints.length,3)
        assert.match(app.data.hint,/动作 ·/)
      }else assert.deepEqual(hints,final)
      app.onUnload();assert(!host.raf&&!host.timer)
    }
  })
  await checkTimedCancellation(t,true,async()=>{
    const {app,host}=await open()
    return {page:app,host}
  })
})
