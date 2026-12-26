import {preparePasture,lens,motion} from '../horse.js'
import {transform} from '../../lib/matrix.js'
import {drawDepthSegment} from '../../lib/lighting-lines.js'
import {createStudy,effects,probe} from './scene.js'

export async function shadingLab(model,kernel){
  const bytes=encoded=>Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
  const {instance:{exports:scene}}=await WebAssembly.instantiate(bytes(model),{})
  const room=await preparePasture(scene,bytes(kernel)),r=room.renderer
  const study=createStudy(scene,room)
  const get=id=>document.getElementById(id)
  const targets=[...document.querySelectorAll('canvas')].map(canvas=>{
    const ctx=canvas.getContext('2d'),image=ctx.createImageData(480,352)
    return {ctx,image,words:new Uint32Array(image.data.buffer)}
  })
  const options={...effects}
  let view=0,scale=2,t=1,running=false,tick=0,positions=null
  const depth=()=>new Float32Array(r.memory.buffer,r.scratch,480*352*scale*scale)

  // Diagnostic only. Cache the sample indices and 1/z of the segment
  // alone, then test them against the stock horse before drawing B.
  function measureLine(){
    const vertices=scene.pose(...motion(t))
    r.begin(scale)
    drawDepthSegment(r,{vertices,...probe(view,options.offset)},transform(),lens)
    r.finish()
    const z=depth(),pairs=[]
    for(let i=0;i<z.length;i++)if(z[i])pairs.push(i,z[i])
    return new Float32Array(pairs)
  }
  function render(){
    const camera=transform(0,0,0,view===3?.303:0)
    if(options.line&&!positions)positions=measureLine()
    for(const [i,{ctx,image}] of targets.entries()){
      study.frame(camera,view,t,scale,i?options:null)
      image.data.set(r.pixels)
      ctx.putImageData(image,0,0)
      if(!i&&options.line){
        const z=depth()
        let hidden=0
        for(let p=0;p<positions.length;p+=2)if(z[positions[p]]>=positions[p+1])hidden++
        get('blocked').textContent=(200*hidden/positions.length).toFixed(1)+'%'
      }
    }
    const [a,b]=targets
    let changed=0
    for(let i=0;i<a.words.length;i++)if(a.words[i]!==b.words[i])changed++
    get('changed').textContent=changed.toLocaleString('en-US')
    get('time').value=Math.round(t*100)
    get('now').textContent=t.toFixed(2)+' s'
  }
  function refresh(){
    positions=null
    for(const el of document.querySelectorAll('[data-view]'))el.ariaPressed=String(+el.dataset.view===view)
    for(const el of document.querySelectorAll('[data-scale]'))el.ariaPressed=String(+el.dataset.scale===scale)
    for(const id of ['key','fill','outline','line'])get(id).checked=options[id]
    get('offset').disabled=!options.line
    get('offset').value=Math.round(options.offset*100)
    if(!options.line)get('blocked').textContent='—'
    const {from,to}=probe(view,options.offset)
    get('distance').textContent=options.line?(-from[2]).toFixed(2)+' → '+(-to[2]).toFixed(2)+' m':'—'
    render()
  }
  function play(on){
    running=on
    cancelAnimationFrame(tick)
    get('play').textContent=running?'暂停':'播放'
    if(!running)return
    const start=performance.now(),base=t
    function step(now){
      t=(base+Math.max(0,now-start)/1000)%6
      render()
      tick=requestAnimationFrame(step)
    }
    tick=requestAnimationFrame(step)
  }
  for(const el of document.querySelectorAll('[data-view]'))el.onclick=()=>{view=+el.dataset.view;refresh()}
  for(const el of document.querySelectorAll('[data-scale]'))el.onclick=()=>{scale=+el.dataset.scale;refresh()}
  for(const id of ['key','fill','outline','line'])get(id).onchange=()=>{options[id]=get(id).checked;refresh()}
  get('offset').oninput=()=>{options.offset=get('offset').valueAsNumber/100;refresh()}
  get('time').oninput=()=>{play(false);t=get('time').valueAsNumber/100;render()}
  get('play').onclick=()=>play(!running)
  get('reset').onclick=()=>{
    play(false)
    view=0;scale=2;t=1
    Object.assign(options,effects)
    refresh()
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)play(false)})
  refresh()
  get('status').textContent=''
}
