import {preparePasture,lens,motion} from '../horse.js'
import {transform} from '../../lib/matrix.js'
import {drawDepthSegment} from '../../lib/lighting-lines.js'
import {probe,views} from './scene.js'
import {createDepthStudy,depthEffects} from './depth-scene.js'
import {RasterCache} from '../../lib/raster-cache.js'

export async function shadingLab(model,kernel){
  const bytes=encoded=>Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
  const {instance:{exports:scene}}=await WebAssembly.instantiate(bytes(model),{})
  const room=await preparePasture(scene,bytes(kernel)),r=room.renderer
  const study=createDepthStudy(scene,room),cache=new RasterCache({limit:4*1024*1024})
  const get=id=>document.getElementById(id)
  const targets=[...document.querySelectorAll('canvas')].map(canvas=>{
    const ctx=canvas.getContext('2d'),image=ctx.createImageData(480,352)
    return {ctx,image,canvas,words:new Uint32Array(image.data.buffer)}
  })
  const options={...depthEffects}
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
  let x=240,y=161
  function inspect(){
    const pixel=Math.floor(x)+480*Math.floor(y)
    const at=Math.floor(x*scale)+480*scale*Math.floor(y*scale)
    const z=depth()[at]
    get('sample').textContent=Math.floor(x)+', '+Math.floor(y)+' · G '+r.pixels[4*pixel+1]+
      ' · '+(z?(1/z).toFixed(3)+' m':'背景')
  }
  targets[1].canvas.onpointermove=event=>{
    const box=targets[1].canvas.getBoundingClientRect()
    x=Math.max(0,Math.min(479.999,(event.clientX-box.left)*480/box.width))
    y=Math.max(0,Math.min(351.999,(event.clientY-box.top)*352/box.height))
    inspect()
  }
  function render(){
    const camera=transform(0,0,0,view===3?.303:0)
    if(options.line&&!positions)positions=measureLine()
    for(const [i,{ctx,image}] of targets.entries()){
      if(i){
        const result=study.frame(camera,view,t,scale,options,running?null:cache)
        get('cache').textContent=running?'逐帧实画':(result.hit?'命中':'实画')+' · '+
          (cache.bytes/1048576).toFixed(2)+' MiB'
        inspect()
      }else room.frame(camera,views[view],t,scale)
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
    for(const id of ['key','fill','outline','line','tube'])get(id).checked=options[id]
    get('offset').disabled=!options.line&&!options.tube
    get('direction').disabled=!options.key&&!options.fill
    get('direction').value=options.direction
    get('angle').textContent=options.direction+'°'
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
    get('repeat').disabled=running
    if(!running){render();return}
    cache.clear()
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
  for(const id of ['key','fill','outline','line','tube'])get(id).onchange=()=>{options[id]=get(id).checked;refresh()}
  get('offset').oninput=()=>{options.offset=get('offset').valueAsNumber/100;refresh()}
  get('direction').oninput=()=>{options.direction=get('direction').valueAsNumber;refresh()}
  get('time').oninput=()=>{t=get('time').valueAsNumber/100;play(false)}
  get('repeat').onclick=render
  get('play').onclick=()=>play(!running)
  get('reset').onclick=()=>{
    play(false)
    view=0;scale=2;t=1
    x=240;y=161
    cache.clear()
    Object.assign(options,depthEffects)
    refresh()
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){play(false);cache.clear()}
    else render()
  })
  refresh()
  get('status').textContent=''
}
