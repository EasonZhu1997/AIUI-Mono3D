import {AssetLoader} from '../../lib/assets.js'
import {createEyePlayback} from '../characters/misa-eye-v3/playback.js'
import {createDebugPanel} from './panel.js'

// Only this standalone example owns a player, canvas and loader. The
// embeddable panel observes them without starting or stopping playback.
export function startPanelDemo(doc,source,host){
  const get=id=>doc.getElementById(id),events=new AbortController()
  const listen=(el,type,fn)=>el.addEventListener(type,fn,{signal:events.signal})
  const motion=get('motion'),controls=get('controls'),toggle=get('toggle')
  const pause=get('pause'),power=get('power'),pressure=get('pressure')
  let player,loader,error,closing,closed=false,visible=!doc.hidden,enabled=true
  const panel=createDebugPanel(get('stats'),()=>({
    runtime:player?.stats(),cache:player?.cacheStats,assets:loader?.resourceStats(),error
  }),{enabled:visible})
  function failure(reason,{phase='load',fatal=false}={}){
    if(closed)return
    error=phase+' · '+String(reason?.message??reason)
    if(fatal)pause.textContent='重试'
    get('notice').textContent=error
    get('notice').hidden=false
    panel.refresh()
  }
  function update(){
    const state=player.stats()
    pause.textContent=state.stoppedByError?'重试':state.paused?'继续播放':'暂停播放'
    power.setAttribute('aria-pressed',String(state.lowPower))
    pressure.textContent=player.cacheStats?.blocked?'恢复缓存':'释放缓存'
    panel.refresh()
  }
  function visibility(show){
    if(closed||visible===show)return
    visible=show
    panel.setEnabled(show&&enabled)
    if(!player)return
    if(show){player.show();update()}
    else player.hide()
  }
  function dispose(){
    if(closed)return closing
    closed=true
    events.abort()
    controls.disabled=toggle.disabled=true
    panel.dispose()
    try{player?.dispose()}finally{
      player=null
      closing=loader?.dispose()
      loader=null
    }
    return closing
  }
  listen(doc,'visibilitychange',()=>visibility(!doc.hidden))
  listen(doc.defaultView,'pageshow',event=>{if(event.persisted)visibility(!doc.hidden)})
  listen(doc.defaultView,'pagehide',event=>{
    if(event.persisted)visibility(false)
    else dispose()
  })
  listen(toggle,'click',()=>{
    enabled=!enabled
    toggle.setAttribute('aria-pressed',String(enabled))
    toggle.textContent=enabled?'关闭面板':'打开面板'
    get('off').hidden=enabled
    panel.setEnabled(enabled&&visible)
  })
  function action(el,type,fn){
    listen(el,type,()=>{
      if(closed||!visible||!player)return
      try{fn();update()}catch(reason){failure(reason,{phase:'control'})}
    })
  }
  action(motion,'change',()=>player.select(Number(motion.value)))
  action(pause,'click',()=>{
    const state=player.stats()
    if(state.stoppedByError)player.play(Number(motion.value))
    else player.setPaused(!state.paused)
  })
  action(power,'click',()=>player.setLowPower(!player.stats().lowPower))
  action(pressure,'click',()=>player.cacheStats?.blocked?player.resume():player.pressure())

  async function open(){
    const ctx=get('screen').getContext('2d')
    if(!ctx)throw Error('Canvas 2D unavailable')
    let bytes=Uint8Array.from(atob(source.bytes),ch=>ch.charCodeAt(0))
    // The only fallback is the trusted kernel embedded by the local builder.
    // A failed verification must never retry with unchecked bytes.
    if(typeof globalThis.crypto?.subtle?.digest==='function'){
      loader=new AssetLoader(source.manifest,{version:source.version,builtin:{actor:bytes}})
      bytes=await loader.load('actor',{offline:true})
    }
    if(closed)return
    const {instance}=await WebAssembly.instantiate(bytes,{})
    if(closed)return
    const r2=!!instance.exports.present
    if(r2!==source.r2)throw Error('Unexpected kernel profile')
    get('source').textContent=(r2?'R2':'stock')+' · '+bytes.byteLength+' B · '+
      (loader?'已校验':'内置资源，当前环境无摘要接口')
    for(const [id,label] of source.names.entries()){
      const option=doc.createElement('option')
      option.value=String(id)
      option.textContent=label
      motion.append(option)
    }
    player=createEyePlayback(ctx,instance.exports,{host,adaptive:true,hz:40,reuse:r2,
      onSubmit:panel.onSubmit,onError:failure})
    if(!visible)player.hide()
    player.play(0)
    pressure.hidden=!r2
    controls.disabled=false
    update()
  }
  const ready=open()
  ready.catch(failure)
  return {ready,dispose}
}
