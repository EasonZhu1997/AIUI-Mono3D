// AIUI 0.22 spatial mode (WebXR), as an optional layer around a Page.
// Experimental on the host: a failed entry leaves the ordinary Page alone,
// and `end` is the only place that clears state, so a system Back works.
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
export async function spaceSupport(nav=globalThis.navigator){
  const xr=guard(()=>nav?.xr)
  if(!xr||typeof xr.requestSession!=='function')return {available:false,immersive:false,inline:false,reason:'no-xr'}
  const ask=async mode=>{
    if(typeof xr.isSessionSupported!=='function')return null
    try{return await xr.isSessionSupported(mode)===true}catch{return false}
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
//   onChange({active,state}), onError(error), onEnd(session)
export function createSpaceSession({navigator:nav=globalThis.navigator,mode='immersive-ar',
    fieldOfView,overlay=null,ring=false,target=null,onChange,onError,onEnd}={}){
  if(!modes.includes(mode)||fieldOfView!=null&&
     !(Number.isFinite(fieldOfView)&&fieldOfView>=1&&fieldOfView<=179&&mode==='inline')||
     ring&&(mode!=='inline'||typeof target?.dispatch!=='function')||
     overlay!=null&&typeof overlay?.root!=='function')
    throw RangeError('Invalid space options')
  let state='idle',current=null,input=null,epoch=0,disposed=false,lastError=null
  const set=next=>{
    if(state===next)return
    state=next
    try{onChange?.({active:state==='active',state})}catch{}
  }
  const quietEnd=async session=>{try{await session?.end?.()}catch{}}
  function release(session){
    if(current!==session)return false
    current=null
    input?.dispose()
    input=null
    epoch++
    set('idle')
    return true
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
  const api={
    get state(){return state},
    get active(){return state==='active'},
    get session(){return current},
    get error(){return lastError},
    // Returns true only when the page layer is attached.
    async enter(){
      if(disposed||state!=='idle')return false
      if(!guard(()=>nav?.xr)||typeof nav.xr.requestSession!=='function'){
        lastError=Error('WebXR is unavailable')
        onError?.(lastError)
        return false
      }
      const token=++epoch
      lastError=null
      set('entering')
      let session=null
      try{
        const opts=options()
        session=await (opts?nav.xr.requestSession(mode,opts):nav.xr.requestSession(mode))
        // Exit, unload or a newer request arrived while the host was asking.
        if(disposed||token!==epoch){await quietEnd(session);return false}
        current=session
        session.addEventListener('end',()=>{
          if(release(session))try{onEnd?.(session)}catch{}
        })
        const layer=await session.requestPageLayer()
        if(disposed||token!==epoch||current!==session)return false
        const state={baseLayer:layer}
        if(mode==='inline'&&fieldOfView!=null)state.inlineVerticalFieldOfView=degrees(fieldOfView)
        session.updateRenderState(state)
        if(disposed||token!==epoch||current!==session)return false
        if(ring)input=ringSelectInput(session,target)
        set('active')
        return true
      }catch(error){
        lastError=error
        // Keep the ordinary Page: end whatever was opened and stay idle.
        if(session&&current===session){release(session);await quietEnd(session)}
        else if(session)await quietEnd(session)
        if(!disposed&&state==='entering')set('idle')
        try{onError?.(error)}catch{}
        return false
      }
    },
    // Resolves when the session is gone. The 'end' event normally clears
    // state first; this also clears it if a host never fires it.
    async exit(){
      const session=current
      if(!session)return false
      set('ending')
      await quietEnd(session)
      release(session)
      return true
    },
    // Page unload. Releases a session that resolves after this call too.
    async dispose(){
      if(disposed)return
      disposed=true
      const session=current
      epoch++
      if(session){release(session);await quietEnd(session)}
      else set('idle')
      onChange=onError=onEnd=target=null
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
// so a held page costs no script time. `animated()` answers whether time
// itself changes the picture; `invalidate()` marks other changes.
export function createDemandLoop({draw,animated=()=>false,raf,caf,now,fps=30,onError}={}){
  const request=raf??(typeof requestAnimationFrame==='function'?requestAnimationFrame:null)
  const cancel=caf??(typeof cancelAnimationFrame==='function'?cancelAnimationFrame:null)
  const clock=now??(()=>typeof performance!=='undefined'&&performance.now?performance.now():Date.now())
  if(typeof draw!=='function'||typeof request!=='function'||typeof cancel!=='function'||
     typeof animated!=='function'||!Number.isFinite(fps)||fps<=0||fps>120)throw RangeError('Invalid demand loop')
  const interval=1000/fps
  let id=null,last=-Infinity,dirty=false,running=false,drawing=false
  const stats={ticks:0,draws:0,wakes:0,errors:0,busyMs:0}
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
      dirty=false
      last=start
      drawing=true
      try{draw(start);stats.draws++}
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
    resetStats(){stats.ticks=stats.draws=stats.wakes=stats.errors=stats.busyMs=0}
  }
}
