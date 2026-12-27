// Exercise the actual offline page, including its visibility event callback.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {createContext,runInContext} from 'node:vm'
import {readGymPage} from './gym-entry.mjs'
import {Clock} from './playback-fixtures.mjs'

const raw=readGymPage()
const source=raw.match(/<script>([\s\S]+)<\/script>/)[1]
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
function button(){
  return {lastElementChild:{},setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]}}
}
async function run(interrupted,trace=false){
  const host=new Clock(),rgba=[],frames=[],elements=new Map()
  const ctx={
    createImageData:(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
    putImageData({data,width,height},x,y){
      assert.deepEqual([width,height,x,y],[960,704,0,0])
      rgba.push(digest(data))
    }
  }
  function element(id){
    if(!elements.has(id))elements.set(id,{...button(),value:'',options:Array.from({length:6},button),
      children:Array.from({length:id==='sports'?4:id==='models'?3:0},button),getContext:()=>ctx})
    return elements.get(id)
  }
  const document={documentElement:{},hidden:false,getElementById:element,querySelector:element}
  let armed=false,hidden=false
  const sandbox=createContext({window:{},document,navigator:{language:'zh'},location:{hash:''},
    atob,AbortController,crypto:globalThis.crypto,TextDecoder,TextEncoder,
    performance:{now:()=>host.now()},setTimeout:host.setTimeout.bind(host),
    clearTimeout(id){
      host.clearTimeout(id)
      if(armed){
        armed=false
        document.hidden=true
        document.onvisibilitychange()
        hidden=true
      }
    },
    requestAnimationFrame:host.requestAnimationFrame.bind(host),
    cancelAnimationFrame:host.cancelAnimationFrame.bind(host),
    record:f=>frames.push([f.clip.sport,f.clip.model,f.row])
  })
  // Two runs keep the script byte-identical. Only the extra trace wraps
  // onSubmit to prove the actual clip as well as the panel and pixels.
  const code=trace?source.replace('onSubmit:progress','onSubmit:(f,i)=>{record(f);progress(f,i)}'):source
  assert(await runInContext(code,sandbox))
  const gym=runInContext('gym',sandbox)
  try{
    sandbox.window.onpageshow()
    host.advance(28)
    assert.equal(gym.status().sport,0)
    // A false return from a document.onkeydown property cancels the native
    // action even without a direct preventDefault() call.
    for(const code of ['Tab','Enter','Escape','KeyX']){
      const result=document.onkeydown({code,target:{tagName:'BUTTON'},preventDefault:assert.fail})
      assert.notEqual(result,false,code+' belongs to the browser')
    }
    rgba.length=frames.length=0
    armed=interrupted
    const selected=await element('sports').children[1].onclick()
    assert.equal(selected,!interrupted)
    if(interrupted){
      assert(hidden&&!host.raf&&!host.timer)
      document.hidden=false
      await document.onvisibilitychange()
    }
    host.advance(170)
    const s=gym.status(),selectedIndex=id=>element(id).children.findIndex(b=>b['aria-pressed']==='true')
    assert.deepEqual([s.sport,s.model,s.frame,s.loading,s.error],[1,2,6,false,false])
    assert.deepEqual([selectedIndex('sports'),selectedIndex('models')],[1,2])
    assert.equal(gym.stats().errors,0)
    // At 170 ms the 48 fps boxing source has advanced one row further
    // than the stale 30 fps Tai Chi track. Pin the exact contested row too.
    assert.equal(rgba.length,7)
    assert.equal(rgba[5].slice(0,16),'2db1b8a418b4a105')
    if(trace)assert.deepEqual(frames,Array.from({length:7},(_,row)=>[1,2,row]))
    return {rgba,frames,panel:element('now').textContent}
  }finally{
    sandbox.window.onpagehide({persisted:false})
    assert(!host.timer&&!host.raf)
  }
}

test('inline Gym visibility handoff matches seven full 960x704 boxing frames and controls',async t=>{
  const reference=await run(false),restored=await run(true),trace=await run(true,true)
  assert.deepEqual(restored,reference)
  assert.deepEqual(trace.rgba,reference.rgba)
  assert.equal(trace.panel,reference.panel)
  t.diagnostic(JSON.stringify({page:digest(readFileSync(new URL('../index.html',import.meta.url))),...trace}))
})
