// Exercise the actual single-file bundle without a server or browser package.
import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {shadingPage} from '../../examples/shading-lab/build.mjs'

test('offline bundle runs, switches both cameras in sync, scrubs, plays and returns to baseline',async()=>{
  const html=shadingPage(),ids={},groups={},images=[]
  const elements=(attr,key)=>Array.from(html.matchAll(new RegExp(attr+'="([^"]+)"','g')),
    ([,v])=>({dataset:{[key]:v}}))
  for(const [,id] of html.matchAll(/ id="([^"]+)"/g))ids[id]={}
  groups['[data-view]']=elements('data-view','view')
  groups['[data-scale]']=elements('data-scale','scale')
  groups.canvas=[0,1].map(i=>({getContext:()=>({
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    putImageData:image=>{images[i]=Buffer.from(image.data)}
  })}))
  let tick
  const document={getElementById:id=>ids[id],querySelectorAll:key=>groups[key],
    addEventListener(){},querySelector:key=>ids[key.slice(1)]}
  await runInNewContext(html.match(/<script>([\s\S]+)<\/script>/)[1],{
    atob,document,performance:{now:()=>0},requestAnimationFrame:f=>{tick=f;return 1},
    cancelAnimationFrame:()=>{tick=null}
  })
  assert.equal(ids.status.textContent,'')
  const original=images.slice()
  assert.equal(images[0].length,480*352*4)
  assert(!images[0].equals(images[1]))
  assert.match(ids.cache.textContent,/实画/)
  ids.repeat.onclick()
  assert.match(ids.cache.textContent,/命中/)
  assert(images.every((v,i)=>v.equals(original[i])))
  assert.match(ids.sample.textContent,/G \d+ · \d+\.\d+ m/)
  ids.direction.valueAsNumber=90
  ids.direction.oninput()
  assert.match(ids.cache.textContent,/实画/)
  assert(images[0].equals(original[0])&&!images[1].equals(original[1]))
  ids.reset.onclick()
  for(const v of groups['[data-view]'])for(const s of groups['[data-scale]']){
    v.onclick();s.onclick()
    ids.offset.valueAsNumber=-35;ids.offset.oninput()
    assert.equal(ids.blocked.textContent,'0.0%')
    ids.offset.valueAsNumber=35;ids.offset.oninput()
    assert(parseFloat(ids.blocked.textContent)>0)
    const latest=images.slice()
    ids.repeat.onclick()
    assert.match(ids.cache.textContent,/命中/)
    assert(images.every((v,i)=>v.equals(latest[i])))
  }
  for(const name of ['line','key','outline','fill','tube']){
    ids[name].checked=false
    ids[name].onchange()
  }
  assert(images[0].equals(images[1]))
  ids.play.onclick();tick(1000)
  assert.equal(ids.now.textContent,'2.00 s')
  ids.time.valueAsNumber=240;ids.time.oninput()
  assert.equal(tick,null)
  assert.equal(ids.now.textContent,'2.40 s')
  assert.equal(ids.changed.textContent,'0')
  ids.reset.onclick()
  assert(images.every((v,i)=>v.equals(original[i])))
})
