// Optional full-frame presentation for a self-running scene. The tracked
// spatial layer uses its own single display callback and never imports this.
import {createRenderer} from '../vendor/canvas-boost/canvas-boost.js'

export function createShowcase(context, draw, {buffered=true, host, onMode}={}) {
  if(typeof draw!=='function'||typeof buffered!=='boolean'||
     (onMode!=null&&typeof onMode!=='function'))throw TypeError('showcase options')
  let loop=null,elapsed=0,visible=false,disposed=false,limited=false
  let reported=null,paused=false
  function report(){
    if(!onMode||!loop)return
    const {mode,fallback}=loop.getStats()
    const reason=limited?'memory':fallback
    const key=mode+' '+reason
    if(key===reported)return
    reported=key
    onMode(mode,reason)
  }
  function stop(){
    if(loop)loop.destroy()
    loop=null
  }
  // For a stopped full-frame scene, repaint exactly once on invalidation.
  // Do not keep a frame callback, timer or stale double buffer alive.
  function renderStill(){
    if(!visible||disposed||!paused)return
    const target=context
    target.save()
    try{
      target.clearRect(0,0,480,352)
      draw(target,elapsed)
    }finally{target.restore()}
    if(visible&&!disposed&&paused)target.flush()
  }
  function start(){
    if(!visible||disposed)return
    if(paused)return renderStill()
    loop=createRenderer({context,width:480,height:352,host,doubleBuffer:buffered&&!limited})
    loop.start((ctx,dt)=>{
      if(ctx===context&&buffered&&!limited&&onMode)report()
      elapsed+=dt
      return draw(ctx,elapsed)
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
    dispose(){disposed=true;visible=false;stop();context=draw=host=onMode=null},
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
      else report()
    },
    stats(){
      const info=loop?loop.getStats():null
      return {elapsed,limited,requested:buffered,mode:info?.mode??'idle',detail:info}
    }
  }
}
