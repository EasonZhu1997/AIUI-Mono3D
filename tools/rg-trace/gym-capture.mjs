// Build a disposable copy from public sources, never an edited release page.
// Fail when a measured call moves: silent missing samples are misleading.
import {writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {checkInlinePage} from '../bundle.mjs'
import {gymOffline} from '../../examples/characters/misa-gym/generate.mjs'
import {gymProbe} from './gym-probe.mjs'

export function instrumentGym(page){
  function replace(needle,value){
    if(!page.includes(needle)||page.indexOf(needle)!==page.lastIndexOf(needle))
      throw Error('Expected one Gym measurement boundary: '+needle)
    page=page.replace(needle,()=>value)
  }
  replace('frame=timeline.sample(elapsed(now))',
    'frame=recording.sample(now,due,rate,()=>timeline.sample(elapsed(now)))')
  replace('function schedule(at){',
    "function schedule(at){return recording.time('schedule',()=>registerTimer(at))}\n  function registerTimer(at){")
  replace('result=draw(frame)','result=recording.draw(draw,frame)')
  replace('actor.frame(pose,view,{scene,rope,lighting})',
    'recording.raster(()=>actor.frame(pose,view,{scene,rope,lighting}))')
  // A prepared raster can supply a *new* upload. Only Playback decides
  // whether an already committed surface is unchanged.
  if(page.includes('function matchesGymInput('))
    replace('return front.pixels','return recording.reuse(front.pixels)')
  // Read the same selection clock as the Gym. The request can be superseded
  // synchronously by the host. Only the publication below records a load.
  replace('const inputAt=now()\n      if(token!==request)return false',
    'const inputAt=now()\n      recording.select(inputAt)\n      if(token!==request)return false')
  replace('active=next','active=next\n        recording.loaded(inputAt)')
  replace('let actor=this.cache.get(id)','let actor=this.cache.get(id)\n    recording.character(!!actor)')
  replace('read:id=>decode(files[id])',"read:id=>recording.time('read',()=>decode(files[id]))")
  replace('onSubmit:progress',"onSubmit:(f,s)=>recording.time('callback',()=>progress(f,s))")
  replace('onError:()=>{if(monitor)showStats()}',"onError:()=>{recording.error();if(monitor)showStats()}")
  replace('const gym=createGym(surface,{',
    'const captureMetrics=new PlaybackMetrics()\n'+
    'const recording=('+gymProbe.toString()+')(captureMetrics,()=>performance.now())\n'+
    'const gym=createGym(recording.surface(surface),{metrics:captureMetrics,')
  replace('</main>',`<p>Instrumented Gym · local diagnostic only. Playback includes recorder overhead.
    No display measurement. <button id="saveTrace">Stop and save trace</button>
    <output id="captureStatus"></output></p></main>`)
  replace('if(!document.hidden)gym.show()\n</script>',`
window.stopGymCapture=()=>recording.stop(gym.stats())
$('saveTrace').onclick=()=>{
  const trace=window.stopGymCapture()
  $('saveTrace').disabled=true
  $('captureStatus').textContent=trace.overflow?'Buffer full. Repeat a shorter capture.':
    trace.counts.submissions+' successful submissions. Use timeline.mjs to inspect the JSON.'
  const link=document.createElement('a')
  link.download='gym-trace.json'
  link.href=URL.createObjectURL(new Blob([JSON.stringify(trace)],{type:'application/json'}))
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
if(!document.hidden)gym.show()
</script>`)
  return page
}

const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const [output,...extra]=process.argv.slice(2)
  if(!output?.endsWith('.html')||extra.length)throw Error('node tools/rg-trace/gym-capture.mjs <new.html>')
  const page=instrumentGym(gymOffline())
  checkInlinePage(output,page)
  writeFileSync(output,page,{flag:'wx',mode:0o600})
}
