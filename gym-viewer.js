const $=id=>document.getElementById(id), initial='auto', system=navigator.language.slice(0,2)
const canvas=$('stage'),ctx=canvas.getContext('2d'),camera=new SceneCamera({simulation:true})
const decode=raw=>Uint8Array.from(atob(raw),c=>c.charCodeAt(0))
const surface={createImageData:(w,h)=>ctx.createImageData(w,h),putImageData:(p,x,y)=>ctx.putImageData(p,x,y),flush(){}}
let ui,drag,pan=0,tilt=0,roll=0
const monitor=location.hash==='#mono3d-stats'||location.hash==='#mono3d-performance'?$('stats'):null
// Keep the selectable text as the source of truth. On a wide, idle panel
// paint one fixed line without reflow. Focus, selection, a small window or
// high contrast exposes the native text instead. Never touch the stage.
function monitorLine(el){
  if(!el.attachShadow||catalog.local||window.matchMedia?.('(max-width:1099px), (max-height:820px), (forced-colors:active)').matches)return
  const line=document.createElement('canvas'),density=Math.min(2,window.devicePixelRatio||1)
  line.width=Math.ceil(1030*density)
  line.height=Math.ceil(18*density)
  const pen=line.getContext('2d')
  if(!pen)return
  pen.scale(density,density)
  pen.font='12px ui-monospace,SFMono-Regular,Consolas,monospace'
  pen.fillStyle='#aec9b9'
  const width=pen.measureText('0').width
  const style=document.createElement('style'),native=document.createElement('span')
  native.append(document.createElement('slot'))
  style.textContent='canvas{display:none;width:1030px;height:18px}'+
    '@media(min-width:1100px) and (min-height:821px) and (forced-colors:none){'+
    ':host(:not(:hover,:focus)) canvas:not([hidden]){display:block}'+
    ':host(:not(:hover,:focus)) canvas:not([hidden])+span{display:none}}'
  el.attachShadow({mode:'open'}).append(style,line,native)
  return text=>{
    // Fall back permanently if the line outgrows the strip or loses its context.
    if(text.length*width>1028||pen.isContextLost?.()){
      line.hidden=true
      return false
    }
    try{
      pen.clearRect(0,0,1030,18)
      pen.fillText(text,0,13)
      line.setAttribute('aria-label',text)
    }catch{
      line.hidden=true
      return false
    }
    return true
  }
}
let paintReading
if(monitor)try{paintReading=monitorLine(monitor)}catch{} // Keep native text on restricted hosts.
// Keep the last 60 successful draws even after the capture buffer fills.
// Sort a scratch copy only when publishing a reading.
const costs=monitor&&new Float64Array(60).fill(Infinity),ordered=monitor&&new Float64Array(60)
let measured=0,lastMonitor=-Infinity,rateStart,lastCount=0,monitorState,monitorErrors
let ranked=0,monitorP95='—',lastPrefix,lastSuffix,lastReading
let assetLabel='—',loadingAssets=false,assetError=false
let lastProfile,lastHit,lastError,lastAsset,lastHz
function monitorChange(status){
  if(status.loading)loadingAssets=true
  const previousLabel=assetLabel
  if(loadingAssets&&!status.loading){
    loadingAssets=false
    // The built-in Tai Chi track does not create an AssetLoader.
    if(status.sport>0||assetLabel!=='—'){
      const a=gym.report().assets
      assetLabel=a?a.cacheBytes+'/'+a.cachePeak+' B':'—'
    }
  }
  const changed=assetError!==status.error
  assetError=status.error
  showStats(undefined,previousLabel!==assetLabel||changed)
}
function showStats(at,changed=false){
  // Use playback's corrected submission clock. State changes (notably a
  // pause immediately after a refresh) may have no subsequent submission.
  const s=gym.stats()
  // A manual camera edit can submit a final frame while paused. It cannot
  // wait for a future tick. Ignore changes that did not submit anything.
  if((at===undefined||s.state==='paused')&&!changed&&s.state===monitorState&&s.errors===monitorErrors&&
     (s.state!=='paused'||s.submissions===lastCount))return
  const running=s.state==='running'
  const rate=running&&at>rateStart?(1000*(s.submissions-lastCount)/(at-rateStart)).toFixed(1):'—'
  // A paused surface restore can submit without a status notification.
  // Keep the next successful commit eligible until playback resumes.
  if(!running)lastMonitor=-Infinity
  else if(at!==undefined)lastMonitor=at
  rateStart=running?at:undefined
  lastCount=s.submissions
  if(measured!==ranked){
    ordered.set(costs)
    ordered.sort()
    monitorP95=ordered[Math.ceil(.95*Math.min(measured,costs.length))-1].toFixed(2)
    ranked=measured
  }
  const profile=s.lowPower?'low power':s.performance?'dynamic':s.profile?.adaptive?'adaptive':'fixed'
  const error=assetError?'load':s.lastErrorPhase
  const prefix=lastHz===s.hz&&monitorState===s.state?lastPrefix:s.state+' · '+s.hz+' Hz · '
  monitorState=s.state
  lastHz=s.hz
  const values=s.submissions+' submits · '+
    (s.lastDrawMs==null?'—':s.lastDrawMs.toFixed(2))+' ms · '+rate+'/s · p95 '+monitorP95
  let suffix=lastSuffix
  if(profile!==lastProfile||s.hitRate!==lastHit||error!==lastError||lastAsset!==assetLabel||
     s.errors!==monitorErrors){
    const hit=s.hitRate==null?'—':(s.hitRate*100).toFixed(1)+'%'
    suffix=' ms · '+profile+
      ' · hit '+hit+' · cache '+assetLabel+' · '+s.errors+(s.errors===1?' error':' errors')+(error?' · '+error:'')
    lastProfile=profile
    lastHit=s.hitRate
    lastError=error
    lastAsset=assetLabel
    monitorErrors=s.errors
  }
  if(monitor.hidden)monitor.hidden=false
  // A single Text mutation keeps unchanged labels available for layout
  // reuse. Publish the complete reading on state, error or asset changes.
  const node=monitor.firstChild,text=prefix+values+suffix
  if(node&&text===lastReading&&node.data===text)return
  if(node&&node.data===lastReading&&lastPrefix===prefix&&lastSuffix===suffix&&
     typeof node.replaceData==='function'){
    node.replaceData(prefix.length,lastReading.length-prefix.length-suffix.length,values)
  }else if(node)node.data=text
  else monitor.textContent=text
  if(paintReading&&!paintReading(text))paintReading=null
  lastReading=text
  lastPrefix=prefix
  lastSuffix=suffix
}
function buttons(id,fn){
  const list=$(id).children
  for(let i=0;i<list.length;i++)fn(list[i],i)
}
function apply(el,yes){
  const value=String(yes)
  if(el.getAttribute?.('aria-pressed')!==value)el.setAttribute('aria-pressed',value)
}
function viewerText(id,value){
  const el=$(id)
  if(el.textContent!==value)el.textContent=value
}
function viewerHidden(id,value){
  const el=$(id)
  if(el.hidden!==value)el.hidden=value
}
function render(s){
  const sport=s.sport??s.target.sport,model=s.model??s.target.model
  buttons('sports',(el,i)=>apply(el,i===sport))
  buttons('models',(el,i)=>apply(el,i===model))
  viewerText('now',s.error?ui.error:s.loading?ui.loading:ui.sports[sport]+' · '+(s.paused?ui.paused:ui.live))
  viewerText('play',s.paused?'▶  '+ui.play:'Ⅱ  '+ui.pause)
  viewerText('badge',Math.round(s.yaw)+'°')
  viewerHidden('retry',!s.error)
  viewerText('guide',s.mode==='fixed'?ui.drag:ui.look)
  viewerHidden('rollPanel',s.mode==='fixed')
  apply($('fixed'),s.mode==='fixed')
  apply($('simulate'),s.mode==='simulate')
  if(monitor)monitorChange(s)
  // Selection can publish a new sport before its first successful upload.
  // Until that slot, status.time belongs to the last displayed clip.
  if(s.frame!=null||!('frame' in s))updateTimeline(s)
  else if(shownTime!==undefined)writeTimeline()
}
function stamp(t){return Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')}
const timelineInput=$('timeline'),timelineLabel=$('time')
let shownStep,shownPosition,shownDuration,shownTick,shownTime
// Resolve the callback once. The regular path takes only the committed frame.
var progress=monitor?monitorProgress:frameProgress
function monitorProgress(frame,{at,costMs}){
  if(Number.isFinite(costMs))costs[measured++%costs.length]=costMs
  if(at<lastMonitor||at-lastMonitor>=500)showStats(at)
  frameProgress(frame)
}
function frameProgress(frame){
  // The committed clip is the active track, including during a cut. Use
  // the same time expression as createGym.draw without cloning status.target.
  if(frame?.clip?.sport!=null&&Number.isFinite(frame.phase))updateTimeline(frame.clip,frame.phase)
  else updateTimeline(gym.status())
}
function updateTimeline(s,phase){
  const track=catalog.tracks[s.sport]
  if(!track)return
  const time=phase===undefined?s.time:phase*track.frames/track.fps
  const duration=track.frames/track.fps
  const step=Math.round(1000*time/duration)
  if(step!==shownStep){shownStep=step;shownPosition=String(step)}
  const tick=duration>=10?Math.floor(time):time
  if(tick!==shownTick||duration!==shownDuration){
    shownTick=tick
    shownDuration=duration
    shownTime=duration>=10?stamp(time)+' / '+stamp(duration):time.toFixed(2)+' / '+duration.toFixed(2)+' s'
  }
  writeTimeline()
}
function writeTimeline(){
  // Still compare the live controls, including a seek within the same tick.
  if(timelineInput.value!==shownPosition)timelineInput.value=shownPosition
  if(timelineLabel.textContent!==shownTime)timelineLabel.textContent=shownTime
}
function locale(){
  const lang=$('lang').value
  document.documentElement.lang=lang==='zh'?'zh-CN':lang
  ui=labels[lang]
  document.title='Mono3D · '+ui.title
  for(const id of ['title','fixed','simulate','center','close','retry','local'])$(id).textContent=ui[id]
  $('lang').setAttribute('aria-label',ui.language)
  $('demo').setAttribute('aria-label',ui.demos)
  $('timeline').setAttribute('aria-label',ui.timeline)
  $('demo').options[0].text=ui.demos
  $('demo').options[1].text=ui.tai
  $('demo').options[4].text=ui.inspect
  $('demo').options[5].text=ui.probe
  $('local').hidden=!catalog.local
  $('outfit').textContent=ui.menu[1]
  $('view').textContent=ui.menu[2]
  $('rollLabel').textContent=ui.roll
  buttons('sports',(el,i)=>{el.lastElementChild.textContent=ui.sports[i]})
  buttons('models',(el,i)=>{
    el.textContent=i===2?(catalog.local?ui.models[2]+' V2':ui.training):ui.models[i]
  })
  render(gym.status())
}
const gym=createGym(surface,{meta:catalog,read:id=>decode(files[id]),camera,onChange:render,onSubmit:progress,
  surface:(location.hash==='#mono3d-surface'||location.hash==='#mono3d-performance')&&
    {exclusive:true,retained:true,synchronous:true,ImageData:globalThis.ImageData},
  performance:location.hash==='#mono3d-performance',
  onError:()=>{if(monitor)showStats()}})
function restoreGym(){
  gym.invalidate()
  // While paused, a restored surface may be the last submission.
  if(monitor)showStats()
}
canvas.addEventListener?.('contextrestored',restoreGym)
$('lang').value=labels[initial]?initial:labels[system]?system:'en'
$('lang').onchange=locale
buttons('sports',(el,i)=>{el.onclick=()=>gym.select(i)})
buttons('models',(el,i)=>{el.onclick=()=>gym.select(gym.status().target.sport,i)})
$('retry').onclick=()=>{const t=gym.status().target;gym.select(t.sport,t.model)}
$('play').onclick=()=>gym.pause()
$('left').onclick=()=>gym.rotate(camera.yaw-45)
$('right').onclick=()=>gym.rotate(camera.yaw+45)
function reset(){roll=tilt=pan=0;$('roll').value=0}
$('center').onclick=()=>{reset();gym.rotate(0);gym.recenter()}
$('fixed').onclick=()=>{reset();gym.view('fixed')}
$('simulate').onclick=()=>{reset();gym.view('simulate')}
function look(){
  const a=pan/2,b=tilt/2,c=roll/2
  const {cos,sin}=Math
  gym.simulate([cos(a)*sin(b)*cos(c)+sin(a)*cos(b)*sin(c),sin(a)*cos(b)*cos(c)-cos(a)*sin(b)*sin(c),
    cos(a)*cos(b)*sin(c)-sin(a)*sin(b)*cos(c),cos(a)*cos(b)*cos(c)+sin(a)*sin(b)*sin(c)])
}
$('roll').oninput=()=>{roll=Number($('roll').value)*Math.PI/180;look()}
$('timeline').oninput=()=>{
  const track=catalog.tracks[gym.status().sport]
  if(track)gym.seek(Math.min(track.frames-1,track.frames*Number($('timeline').value)/1000)/track.fps)
}
canvas.onpointerdown=e=>{
  canvas.setPointerCapture(e.pointerId)
  drag={x:e.clientX,y:e.clientY,yaw:camera.yaw,pan,tilt}
}
canvas.onpointermove=e=>{
  if(!drag)return
  const dx=(e.clientX-drag.x)/canvas.clientWidth,dy=(e.clientY-drag.y)/canvas.clientHeight
  if(camera.mode==='fixed')gym.rotate(drag.yaw+dx*360)
  else{pan=Math.min(.21,Math.max(-.21,drag.pan+dx*.6));tilt=Math.min(.14,Math.max(-.14,drag.tilt-dy*.45));look()}
}
canvas.onlostpointercapture=()=>{drag=null}
document.onkeydown=e=>{
  if(document.hidden||$('other').open||['SELECT','INPUT'].includes(e.target.tagName))return
  // Returning false from onkeydown would cancel native Tab and Enter.
  // The adapter calls preventDefault itself for shortcuts it consumes.
  if(typeof browserKey==='function')return void browserKey(e,'gym',(type,value)=>{
    if(type==='swipe')gym.select((gym.status().target.sport+value+4)%4)
    else if(value==='Space')gym.pause()
    else gym.rotate(camera.yaw+(value==='ArrowLeft'?-45:45))
  })
  if(e.code==='Space')gym.pause()
  else if(e.code==='ArrowLeft'||e.code==='ArrowRight')gym.rotate(camera.yaw+(e.code==='ArrowLeft'?-45:45))
  else if(e.code==='ArrowUp'||e.code==='ArrowDown')gym.select((gym.status().target.sport+(e.code==='ArrowUp'?3:1))%4)
  else return
  e.preventDefault()
}
const frame=document.querySelector('iframe')
function hideGym(){gym.hide();if(monitor)showStats()}
$('demo').onchange=()=>{
  const key=$('demo').value
  if(!key)return
  hideGym()
  $('label').textContent=$('demo').selectedOptions[0].text
  $('demo').value=''
  const html=key==='tai'?legacy.tai.replace('@@CLASSIC@@',legacy.classic).replace('@@EYE@@',legacy.eye):new TextDecoder().decode(decode(legacy[key]))
  const page=html.replace('<html ','<html data-locale="'+$('lang').value+'" ')
  frame.srcdoc=page.replace("const initial='auto'","const initial='"+$('lang').value+"'")
  $('other').showModal()
}
$('close').onclick=()=>$('other').close()
$('other').onclose=()=>{frame.removeAttribute('srcdoc');if(!document.hidden)gym.show()}
document.onvisibilitychange=()=>{if(document.hidden)hideGym();else if(!$('other').open)return gym.show()}
window.onpagehide=e=>{
  if(e.persisted)hideGym()
  else{canvas.removeEventListener?.('contextrestored',restoreGym);gym.dispose()}
}
window.onpageshow=()=>{if(!$('other').open&&!document.hidden)gym.show()}
locale()
if(!document.hidden)gym.show()
