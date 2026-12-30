// AIUI 0.22 spatial mode (WebXR), as an optional layer around a Page.
// Experimental on the host: a failed entry leaves the ordinary Page alone,
// and a system Back releases the same resources as a successful exit.
// Nothing here runs unless a Page calls enter() from a user action.
//
// Documented surface used (open.rokid.com/aiui/api/graphics-and-spatial/webxr):
//   navigator.xr.isSessionSupported / requestSession(mode, options)
//   session.requestPageLayer(), updateRenderState({baseLayer}), end(), 'end'
//   options.requiredFeatures / optionalFeatures, domOverlay:{root}
//   'rokid-ring' feature on 'inline' sessions, inputSources, 'select'
// Script cannot read the head pose or get an XR frame callback, so a Page
// can neither follow nor correct head motion itself: the system does.
import {ringSelectInput} from './ring-input.js'

const modes=['immersive-ar','inline']
const guard=(f,fallback)=>{try{return f()}catch{return fallback}}

// Resolves to what this host reports, never throws. 'available' means a
// session of at least one mode can be requested (still needs a user action).
export async function spaceSupport(nav=guard(()=>globalThis.navigator)){
  const xr=guard(()=>nav?.xr)
  if(!guard(()=>typeof xr?.requestSession==='function'))return {available:false,immersive:false,inline:false,reason:'no-xr'}
  const ask=async mode=>{
    try{
      if(typeof xr.isSessionSupported!=='function')return null
      return await xr.isSessionSupported(mode)===true
    }catch{return false}
  }
  const [immersive,inline]=await Promise.all([ask('immersive-ar'),ask('inline')])
  // An old XR object without isSessionSupported is attempted, not assumed.
  const unknown=immersive===null&&inline===null
  return {available:unknown||!!(immersive||inline),immersive:!!immersive,inline:!!inline,
    reason:unknown?'unprobed':immersive||inline?null:'unsupported'}
}

const degrees=value=>value*Math.PI/180

// options:
//   navigator           injected for tests, default globalThis.navigator
//   mode                'immersive-ar' (system field of view) or 'inline'
//   fieldOfView         inline only, vertical degrees 1..179
//   overlay             null | {root:()=>mountedElement, required:false}
//   ring                inline only: request 'rokid-ring', route select to `target`
//   target              dispatch(type,value) receiver for Ring select
//   onChange({active,state}), onError(error,phase), onEnd(session)
//
// States: idle -> entering -> active -> ending -> idle. One attempt owns the
// controller at a time. exit(), dispose() and a newer enter() make the
// previous attempt stale: a stale request that resolves later is ended
// without a layer, and its success or failure never writes state or error.
// `end` is removed from each session exactly once, with its input route.
export function createSpaceSession({navigator:nav=guard(()=>globalThis.navigator),mode='immersive-ar',
    fieldOfView,overlay=null,ring=false,target=null,onChange,onError,onEnd}={}){
  if(!modes.includes(mode)||fieldOfView!=null&&
     !(Number.isFinite(fieldOfView)&&fieldOfView>=1&&fieldOfView<=179&&mode==='inline')||
     ring&&(mode!=='inline'||typeof target?.dispatch!=='function')||
     overlay!=null&&typeof overlay?.root!=='function')
    throw RangeError('Invalid space options')
  let state='idle',attempt=null,current=null,disposed=false,lastError=null
  const call=(f,...args)=>{try{f?.(...args)}catch{}}
  const set=next=>{
    if(state===next)return
    state=next
    call(onChange,{active:state==='active',state})
  }
  const owns=a=>!disposed&&a!=null&&a===attempt
  // Remove the named listener and the input route once.
  function detach(rec){
    if(rec.detached)return
    rec.detached=true
    try{rec.session.removeEventListener('end',rec.ended)}catch{}
    rec.input?.dispose()
    rec.input=null
  }
  async function endQuietly(session){try{await session?.end?.()}catch{}}
  // The session is gone: by its own end event or a resolved end().
  function finish(rec){
    rec.resolveExit?.(true)
    detach(rec)
    if(current!==rec)return
    current=attempt=null
    lastError=null
    set('idle')
    call(onEnd,rec.session)
  }
  async function endSession(rec,a){
    try{await rec.session.end()}
    catch(error){
      // A preceding end event has already resolved this attempt successfully.
      rec.resolveExit(false)
      if(owns(a)&&current===rec){
        rec.leaving=rec.resolveExit=null
        lastError=error
        set('active')
        if(owns(a)&&state==='active')call(onError,error,'exit')
      }
      return
    }
    finish(rec)
  }
  function ringGranted(session){
    const features=guard(()=>session.enabledFeatures)
    if(features==null)return null
    try{return Array.from(features).includes('rokid-ring')}catch{return null}
  }
  function options(){
    const features={}
    const optional=[],required=[]
    if(ring)optional.push('rokid-ring')
    const root=overlay&&guard(overlay.root)
    if(root){
      (overlay.required?required:optional).push('dom-overlay')
      features.domOverlay={root}
    }
    if(required.length)features.requiredFeatures=required
    if(optional.length)features.optionalFeatures=optional
    return Object.keys(features).length?features:undefined
  }
  // Cancel the attempt that is still entering. The page layer is never
  // installed for it; a session it already received is ended here.
  async function cancelEntry(){
    const rec=current
    attempt=current=null
    set('idle')
    if(rec){detach(rec);await endQuietly(rec.session)}
    return true
  }
  const api={
    get state(){return state},
    get active(){return state==='active'},
    get session(){return current?.session??null},
    get error(){return lastError},
    // True while the active session was granted the Ring controller. The
    // host then routes the gestures to `select`; a Page must ignore any
    // onRingEvent it still receives, so that one gesture acts once.
    get ownsInput(){
      const rec=current
      if(state!=='active'||!rec?.input)return false
      if(rec.ring!=null)return rec.ring
      try{return Array.from(rec.session.inputSources??[]).length>0}catch{return false}
    },
    // Returns true only when the page layer is attached.
    async enter(){
      if(disposed||state!=='idle')return false
      const xr=guard(()=>nav?.xr)
      if(!guard(()=>typeof xr?.requestSession==='function')){
        lastError=Error('WebXR is unavailable')
        call(onError,lastError,'enter')
        return false
      }
      const a={}
      attempt=a
      lastError=null
      set('entering')
      let rec=null
      try{
        const opts=options()
        if(!owns(a))return false
        const session=await (opts?xr.requestSession(mode,opts):xr.requestSession(mode))
        // Exit, hide, unload or a newer request came first: release it unused.
        if(!owns(a)){await endQuietly(session);return false}
        rec={session,input:null,ring:null,detached:false}
        rec.ended=()=>finish(rec)
        session.addEventListener('end',rec.ended)
        current=rec
        const layer=await session.requestPageLayer()
        if(!owns(a)||current!==rec)return false
        const render={baseLayer:layer}
        if(mode==='inline'&&fieldOfView!=null)render.inlineVerticalFieldOfView=degrees(fieldOfView)
        session.updateRenderState(render)
        if(!owns(a)||current!==rec)return false
        if(ring){
          rec.ring=ringGranted(session)
          if(rec.ring!==false)rec.input=ringSelectInput(session,{
            dispatch:type=>current===rec&&state==='active'&&target.dispatch(type)
          })
        }
        set('active')
        return true
      }catch(error){
        // A stale attempt is someone else's to clean up and never reports.
        if(!owns(a))return false
        attempt=null
        if(rec&&current===rec){current=null;detach(rec)}
        lastError=error
        set('idle')
        call(onError,error,'enter')
        if(rec)await endQuietly(rec.session)
        return false
      }
    },
    // Resolves true when the session (or a pending entry) is gone. While an
    // end() is in flight a repeated exit() returns the same promise. If the
    // host rejects end() and sends no end event the session stays active and
    // can be retried; the error is reported with phase 'exit'.
    exit(){
      if(disposed)return Promise.resolve(false)
      if(state==='entering')return cancelEntry()
      const rec=current
      if(state==='ending')return rec.leaving
      if(state!=='active'||!rec)return Promise.resolve(false)
      const a=attempt
      // Publish the promise before notifying observers. An old end() may
      // settle after an end event and a second session have already arrived.
      const leaving=rec.leaving=new Promise(resolve=>{rec.resolveExit=resolve})
      set('ending')
      if(current===rec||disposed)endSession(rec,a)
      return leaving
    },
    // Page unload. Releases everything, including a session that resolves
    // after this call; the controller cannot be used again.
    async dispose(){
      if(disposed)return
      const rec=current
      disposed=true
      attempt=current=null
      set('idle')
      onChange=onError=onEnd=target=null
      if(rec){
        detach(rec)
        await (rec.leaving??endQuietly(rec.session))
      }
    }
  }
  return api
}

// Space mode hands head rotation to the system, so the Mono3D camera must
// stop reading the sensor and stop turning the scene itself. Turning twice
// would double the motion. The camera returns to the mode it had before.
// SceneCamera.setMode() recenters, so gaze dwell restarts from zero.
export function spaceCamera(camera){
  if(typeof camera?.setMode!=='function')throw TypeError('Invalid camera')
  let saved=null
  return {
    enter(){
      if(saved!=null||camera.disposed)return false
      saved=camera.mode
      if(saved!=='fixed')camera.setMode('fixed')
      return true
    },
    leave(){
      if(saved==null)return false
      const mode=saved
      saved=null
      if(!camera.disposed&&mode!=='fixed')camera.setMode(mode)
      return true
    },
    get holding(){return saved!=null}
  }
}

// A scheduler that wakes only for content that changed. With nothing to
// animate and nothing invalidated, no timer or frame callback is pending,
// so a held page costs no script time. `animated()` answers whether the
// picture may change by itself (time, a live sensor); `invalidate()` marks
// other changes and makes the next draw `forced`. A draw that finds its
// inputs unchanged returns false; it is counted as held, not as a draw.
export function createDemandLoop({draw,animated=()=>false,raf,caf,now,fps=30,onError}={}){
  const request=raf??(typeof requestAnimationFrame==='function'?requestAnimationFrame:null)
  const cancel=caf??(typeof cancelAnimationFrame==='function'?cancelAnimationFrame:null)
  const clock=now??(()=>typeof performance!=='undefined'&&performance.now?performance.now():Date.now())
  if(typeof draw!=='function'||typeof request!=='function'||typeof cancel!=='function'||
     typeof animated!=='function'||!Number.isFinite(fps)||fps<=0||fps>120)throw RangeError('Invalid demand loop')
  const interval=1000/fps
  let id=null,last=-Infinity,dirty=false,running=false,drawing=false
  const stats={ticks:0,draws:0,held:0,wakes:0,errors:0,busyMs:0}
  function pending(){return running&&(dirty||guard(animated,false))}
  function schedule(){
    if(id!=null||!pending())return
    stats.wakes++
    id=request(tick)
  }
  function tick(){
    id=null
    if(!running)return
    stats.ticks++
    const start=clock()
    if(dirty||start-last>=interval-1){
      const forced=dirty
      dirty=false
      last=start
      drawing=true
      // draw(now, forced) may return false: nothing changed, nothing submitted.
      try{if(draw(start,forced)===false)stats.held++;else stats.draws++}
      catch(error){
        stats.errors++
        running=false
        onError?.(error)
        return
      }finally{drawing=false;stats.busyMs+=clock()-start}
    }
    schedule()
  }
  return {
    start(){running=true;dirty=true;schedule()},
    stop(){running=false;if(id!=null){cancel(id);id=null}},
    // A draw-triggered invalidate is honoured on the next pass.
    invalidate(){dirty=true;schedule()},
    // Call after animated() would change its answer.
    wake(){schedule()},
    get running(){return running},
    get sleeping(){return running&&id==null&&!drawing},
    stats:()=>({...stats}),
    resetStats(){stats.ticks=stats.draws=stats.held=stats.wakes=stats.errors=stats.busyMs=0}
  }
}
