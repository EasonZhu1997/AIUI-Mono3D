import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {starterInk} from './starter-projects.mjs'
import {checkOfflineScript} from './bundle.mjs'

// The installed skill deliberately ships without the rest of the repo.
// Use the real runner and template but no filesystem generator or host.
function standalone(){
  const asset=name=>readFileSync(new URL('../skills/aiui-mono3d/assets/'+name,import.meta.url),'utf8')
  const runner=asset('mono3d-runner.js').replace(/^export function createRunner/m,'function createRunner')
  return asset('index.ink.in').replace('// __RUNNER__',()=>runner)
    .replace('__STYLES__','[{id:"misa",name:"Misa"}]').replace('__FIRST__','0').replace('__FPS__','40')
}

function mount(page,ctx){
  const src=page.match(/<script setup>([\s\S]*?)<\/script>/)[1]
  checkOfflineScript(src,'starter','module',['wx'])
  let pending=false
  const app=runInNewContext(src.replace("import wx from 'wx'",'').replace('export default','const page=')+'\npage',{
    performance:{now:()=>0},wx:{createCanvasContext:()=>ctx},
    requestAnimationFrame(){assert(!pending);pending=true;return 0},
    cancelAnimationFrame(id){assert.equal(id,0);pending=false}
  })
  app.setData=data=>Object.assign(app.data,data)
  return {app,stop(){app.onUnload();assert(!pending)}}
}

test('offline Ink starters contain only the expected imports within the page budget',()=>{
  for(const kind of ['static','cube']){
    const page=starterInk(kind)
    const imports=kind==='cube'?['wx','../../assets/mono3d.wasm']:['wx']
    const verify=source=>{
      assert(Buffer.byteLength(source)<=131072,'Ink page byte budget')
      const code=source.match(/<script setup>([\s\S]*?)<\/script>/)[1]
      const tree=checkOfflineScript(code,kind,'module',imports)
      assert.deepEqual(tree.body.filter(n=>n.type==='ImportDeclaration').map(n=>n.source.value),imports)
    }
    verify(page)
    const atLimit=page+' '.repeat(131072-Buffer.byteLength(page))
    verify(atLimit)
    assert.throws(()=>verify(atLimit+' '),/byte budget/)
    assert.throws(()=>verify(page.replace("from 'wx'","from 'unknown'")),/unexpected module dependency/)
  }
})

for(const kind of ['static','standalone'])test(kind+' Ink submits once and distinguishes unavailable hooks from actual failures',()=>{
  const page=kind==='static'?starterInk('static'):standalone()
  for(const mode of ['live','missing','denied','throw']){
    let reads=0,calls=0,draws=0
    const ctx={clearRect(){draws++}}
    for(const method of ['beginPath','moveTo','lineTo','arc','stroke','fill','save','restore'])
      ctx[method]=()=>{}
    if(mode!=='missing')Object.defineProperty(ctx,'flush',{get(){
      if(mode==='denied'||++reads>1)throw Error('getter')
      return function(){
        assert(this===ctx)
        calls++
        if(mode==='throw')throw Error('submit')
      }
    }})
    const {app,stop}=mount(page,ctx)
    try{
      app.onShow()
      if(mode==='throw'&&kind==='standalone')assert.throws(()=>app.onReady(),/submit/)
      else app.onReady()
      if(kind==='static')assert.equal(app.data.hint,mode==='throw'?'Canvas error':'')
      assert.equal(draws,1)
      assert.equal(calls,Number(mode==='live'||mode==='throw'))
      assert(reads<=1)
      app.onHide()
    }finally{stop()}
  }
})

for(const at of ['clear','getter','submit'])for(const action of ['hide','reopen','unload']){
  test('static Ink drops stale '+at+' work after '+action,()=>{
    let app,once=false,unexpected=0
    const events=[]
    function hook(where){
      events.push(where)
      if(once||where!==at)return
      once=true
      if(action==='unload')app.onUnload()
      else{
        app.onHide()
        if(action==='reopen')app.onShow()
      }
    }
    const ctx={clearRect(){hook('clear')},get flush(){
      hook('getter')
      return function(){assert.equal(this,ctx);hook('submit')}
    }}
    for(const k of ['beginPath','moveTo','lineTo','arc','stroke','fill','save','restore'])ctx[k]=()=>{}
    for(const k of ['createPattern','drawImage','getContextAttributes','setTransform',
      'putImageData','fillRect'])Object.defineProperty(ctx,k,{get(){unexpected++;throw Error('unused')}})
    const {app:page,stop}=mount(starterInk('static'),ctx)
    app=page
    const completed=['clear','getter','submit','published']
    const interrupted=completed.slice(0,completed.indexOf(at)+1)
    app.setData=({hint})=>events.push(hint||'published')
    app.onShow()
    app.onReady()
    assert.deepEqual(events,action==='reopen'?[...interrupted,...completed]:interrupted)
    app.onShow()
    app.onShow()
    assert.deepEqual(events,action==='unload'?interrupted:[...interrupted,...completed])
    assert.equal(unexpected,0)
    stop()
  })
}
