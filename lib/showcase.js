// Optional full-frame presentation for a self-running scene. The tracked
// spatial layer uses its own single display callback and never imports this.
import {createRenderer} from '../vendor/canvas-boost/canvas-boost.js'
import {bindDisplay} from './host-capabilities.js'
import {adaptCanvasBoost} from './canvas-boost-host.js'

export function createShowcase(context, draw, {buffered=true, host, onMode}={}) {
  if(typeof draw!=='function'||typeof buffered!=='boolean'||
     (onMode!=null&&typeof onMode!=='function'))throw TypeError('showcase options')
  let loop=null,elapsed=0,visible=false,disposed=false,limited=false
  let reported=null,paused=false,peak=0,lastError=null
  let methods=bindDisplay(context,host)
  let adapter=adaptCanvasBoost(context,host,methods,(_,reason)=>{lastError=reason})
  const direct=!adapter.submit?'no-flush':!methods.setTransform||!methods.beginPath?'limited-context':null
  const stillOnly=!adapter.host.requestAnimationFrame&&!adapter.host.setTimeout
  const bufferBytes=2*480*352*4
  function report(){
    const {mode,fallback}=loop?loop.getStats():{mode:'direct',fallback:'no-scheduler'}
    if(mode==='buffered')peak=bufferBytes
    if(fallback)lastError=fallback
    if(!onMode)return
    const reason=limited?'memory':stillOnly?'no-scheduler':buffered&&direct||fallback
    const key=mode+' '+reason
    if(key===reported)return
    reported=key
    onMode(mode,reason)
  }
  function stop(){
    if(loop)loop.destroy()
    adapter?.resetTargets()
    loop=null
  }
  // For a stopped full-frame scene, repaint exactly once on invalidation.
  // Do not keep a frame callback, timer or stale double buffer alive.
  function renderStill(){
    if(!visible||disposed||(!paused&&!stillOnly))return
    const target=context
    target.save()
    try{
      target.clearRect(0,0,480,352)
      draw(target,elapsed)
    }finally{target.restore()}
    if(visible&&!disposed&&(paused||stillOnly))adapter.submit?.()
  }
  function start(){
    if(!visible||disposed)return
    if(stillOnly)report()
    if(paused||stillOnly)return renderStill()
    const {context:page,drawTarget}=adapter
    loop=createRenderer({...adapter,width:480,height:352,doubleBuffer:!direct&&buffered&&!limited})
    loop.start((ctx,dt)=>{
      if(ctx===page&&!direct&&buffered&&!limited&&onMode)report()
      elapsed+=dt
      return draw(drawTarget(ctx),elapsed)
    })
    report()
  }
  function restart(){
    stop()
    start()
  }
  return {
    show(){if(!visible&&!disposed){visible=true;start()}},
    hide(){visible=false;stop()},
    dispose(){disposed=true;visible=false;stop();context=draw=host=onMode=methods=adapter=null},
    // Flush a new camera or selection directly, discarding the previous view.
    invalidate(){if(loop)loop.requestImmediate();else renderStill()},
    setPaused(next){
      if(typeof next!=='boolean')throw TypeError('paused')
      if(next===paused||disposed)return
      paused=next
      restart()
    },
    setBuffered(next){
      if(typeof next!=='boolean')throw TypeError('buffered')
      if(disposed||next===buffered)return
      buffered=next
      if(!limited)restart()
    },
    pressure(){
      if(disposed||limited)return
      limited=true
      if(buffered)restart()
      else if(loop)report()
    },
    // A visibility change alone does not mean that memory is available.
    resume(){
      if(disposed)return false
      if(limited){
        limited=false
        if(buffered)restart()
        else if(loop)report()
      }
      return true
    },
    stats(){
      const info=loop?loop.getStats():null
      return {elapsed,limited,requested:buffered,mode:info?.mode??(visible&&stillOnly?'direct':'idle'),detail:info,
        bytes:info?.mode==='buffered'?bufferBytes:0,peak,blocked:limited||disposed,disposed,
        lastError:info?.fallback??lastError}
    }
  }
}
