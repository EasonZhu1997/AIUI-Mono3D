import {hostProperty,flush,bindFrame} from './host-submit.js'

// Optional probes for Web and Ink. Call at attachment, not per frame.
// No files, sensors, permission prompts, listeners or timers on import.
function hostMethod(object,name){
  const fn=hostProperty(object,name)
  return typeof fn==='function'?fn.bind(object):null
}

export function probeContext(ctx,scope=globalThis,mask){
  return bindContext(ctx,scope,mask).capabilities
}

// Live hook. Propagate call errors so the owner invalidates the frame.
export function submitContext(ctx){
  return flush(ctx)
}
export function boundSubmit(methods){
  return methods.capabilities?.flush===false?null:methods.submit?.bind(methods)
}

// Direct writers only request submission and optional pixel upload.
export function bindSubmission(ctx,host,opts={}){
  return bindFrame(ctx,host,opts)
}

// Use the tested constructor. Live Wasm views still need validation.
export function imageViewConstructor(scope){
  try{
    const View=scope.ImageData,pixel=new Uint8ClampedArray(8).subarray(4)
    const data=new View(pixel,1,1).data
    if(data.buffer===pixel.buffer&&data.byteOffset===pixel.byteOffset)return View
  }catch{}
  return null
}

// A legacy mask can veto a capability, never grant it.
export function bindDisplay(ctx,host,requested,bind=host?.bindContext){
  if(typeof bind==='function')return requested?bind.call(host,ctx,requested):bind.call(host,ctx)
  const mask=host?.probeContext?.(ctx,requested)
  const methods=displayMethods(ctx,globalThis,mask,requested)
  const caps=methods.capabilities
  if(mask&&caps.putImageData){
    if(mask.synchronous===false||mask.retainsUploads===true)caps.synchronous=false
    if(mask.exclusive===false)caps.exclusive=false
    if(mask.retained===false)caps.retained=false
  }
  return methods
}

// Preserve native receivers even on sealed surfaces.
export function bindContext(ctx,scope=globalThis,mask){
  return displayMethods(ctx,scope,mask)
}

// On a native context even reading a disabled property can enter the host.
function displayMethods(ctx,scope,mask,requested){
  const enabled=name=>requested?.[name]!==false&&mask?.[name]!==false
  const method=name=>enabled(name)?hostMethod(ctx,name):null
  const allowDesynchronized=enabled('desynchronized'),allowImageDataView=enabled('imageDataView')
  const allowDrawImage=enabled('drawImage')
  let desynchronized=false
  if(allowDesynchronized)try{desynchronized=ctx?.getContextAttributes?.()?.desynchronized===true}catch{}
  const submit=method('flush')
  const setTransform=method('setTransform')
  const putImageData=!!method('putImageData')
  const imageDataView=putImageData&&allowImageDataView&&!!imageViewConstructor(scope)
  const capabilities={flush:!!submit,desynchronized,
    createPattern:!!method('createPattern'),setTransform:!!setTransform,
    putImageData,imageDataView}
  const fillRect=method('fillRect')
  const methods={capabilities,submit,setTransform,beginPath:method('beginPath'),
    fillRect,drawImage:allowDrawImage?hostMethod(ctx,'drawImage'):null,
    canSnapshot:!!(capabilities.createPattern&&setTransform&&fillRect)}
  // Current screen attributes do not veto a new spare.
  if(!allowDesynchronized)methods.allowDesynchronized=false
  if(!allowImageDataView)methods.allowImageDataView=false
  if(!allowDrawImage)methods.allowDrawImage=false
  return methods
}

export function openContext(canvas,{desynchronized=false,onMode}={}){
  if(desynchronized){
    let ctx
    try{ctx=canvas.getContext('2d',{desynchronized:true})}catch{}
    if(ctx)return ctx
    onMode?.('direct','desynchronized-unavailable')
  }
  return canvas.getContext('2d')
}

// Only opt into the optional fast path for a prepared or buffered surface.
export function openTile(canvas,buffered,onMode){
  return openContext(canvas,{desynchronized:buffered,onMode})
}

export function tryPattern(ctx,source,onMode){
  let pattern
  try{pattern=ctx.createPattern(source,'no-repeat')}catch{}
  if(pattern)return pattern
  onMode?.('direct','pattern-unavailable')
  return null
}

// Availability is a hint. Validate each actual operation.
export function probeStorage(nav,scope=globalThis){
  if(nav===undefined)nav=hostProperty(scope,'navigator')
  return {
    opfs:!!hostMethod(hostProperty(nav,'storage'),'getDirectory'),
    crypto:!!hostMethod(hostProperty(hostProperty(scope,'crypto'),'subtle'),'digest'),
    stream:!!hostMethod(hostProperty(hostProperty(scope,'ReadableStream'),'prototype'),'getReader'),
    sensor:typeof hostProperty(scope,'AbsoluteOrientationSensor')==='function'||
      typeof hostProperty(scope,'RelativeOrientationSensor')==='function'
  }
}

// AIUI 0.22 additions that this package may use. Every entry is a presence
// test on the live host, never a version comparison: a host that lacks the
// feature (0.20/0.21) reports false and callers keep their existing path.
// `ink` is `navigator.versions.ink` for reports only and never grants anything.
// The 0.22 reduction in WebAssembly/JavaScript copying has no API to detect,
// so it is deliberately not reported here.
export function probeRuntime022(scope=globalThis){
  const global=name=>typeof hostProperty(scope,name)==='function'
  const perf=hostProperty(scope,'performance')
  const ink=hostProperty(hostProperty(hostProperty(scope,'navigator'),'versions'),'ink')
  return {
    ink:typeof ink==='string'?ink:null,
    performanceObserver:global('PerformanceObserver'),
    userTiming:!!hostMethod(perf,'mark')&&!!hostMethod(perf,'measure')&&
      !!hostMethod(perf,'getEntriesByName'),
    imageProcessor:global('createImageProcessor'),
    imageBlob:global('createImageBlob'),
    abortSignalAny:!!hostMethod(hostProperty(scope,'AbortSignal'),'any'),
    cssSupports:!!hostMethod(hostProperty(scope,'CSS'),'supports')
  }
}

// Surface description that lets the eye-v3 player upload straight from Wasm
// memory instead of copying each frame into a native ImageData first.
// All three conditions must hold, otherwise null and the copy path stays:
// the page says it owns the canvas, the host reports AIUI 0.22 or later
// (the release that cut WebAssembly/JavaScript copying), and a one-pixel
// ImageData still aliases its source here. The player re-checks the real
// view identity on every upload. Never called implicitly.
export function borrowSurface({exclusive=false,scope=globalThis}={}){
  if(exclusive!==true)return null
  const match=/^(\d+)\.(\d+)/.exec(probeRuntime022(scope).ink??'')
  if(!match||+match[1]===0&&+match[2]<22)return null
  const ImageData=imageViewConstructor(scope)
  return ImageData?{exclusive:true,synchronous:true,ImageData}:null
}

// Bind matched timer pairs once.
export function probeTiming(scope=globalThis,withCanvas=true){
  let request,cancel,later,clear,Surface
  let timer=hostMethod(scope,'now')
  // Only the default scope may use Ink lexical bindings.
  if(scope===globalThis){
    try{
      const schedule=setTimeout,drop=clearTimeout
      if(typeof schedule==='function'&&typeof drop==='function'){
        later=schedule.bind(scope)
        clear=drop.bind(scope)
      }
    }catch{}
    try{
      const schedule=requestAnimationFrame,drop=cancelAnimationFrame
      if(typeof schedule==='function'&&typeof drop==='function'){
        request=schedule.bind(scope)
        cancel=drop.bind(scope)
      }
    }catch{}
    if(!timer)try{timer=hostMethod(performance,'now')}catch{}
    if(withCanvas)try{Surface=Canvas}catch{}
  }
  if(!later){
    later=hostMethod(scope,'setTimeout')
    clear=hostMethod(scope,'clearTimeout')
  }
  if(!request){
    request=hostMethod(scope,'requestAnimationFrame')
    cancel=hostMethod(scope,'cancelAnimationFrame')
  }
  if(!timer)timer=hostMethod(hostProperty(scope,'performance'),'now')
  if(withCanvas&&!Surface)Surface=hostProperty(scope,'Canvas')
  return {
    now:timer||Date.now,
    setTimeout:clear&&later,clearTimeout:later&&clear,
    requestAnimationFrame:cancel&&request,cancelAnimationFrame:request&&cancel,
    createCanvas:withCanvas&&hostMethod(scope,'createCanvas')||(typeof Surface==='function'?(w,h)=>new Surface(w,h):null),
    probeContext:(ctx,mask)=>probeContext(ctx,scope,mask),
    bindContext:(ctx,mask)=>bindContext(ctx,scope,mask)
  }
}

// Only this forwarding function can be left on a host with no offX method.
// Clearing its target also disarms a listener installed just before a throw.
function hostListener(handler){
  const receive=value=>handler?.(value)
  return {receive,clear(){handler=null}}
}

// Detachment is best-effort. Disarm the forwarding listener first so even
// a failed asynchronous unsubscribe cannot deliver to a released owner.
function detachHost(off){
  try{
    const result=off()
    if(result?.then)Promise.resolve(result).catch(()=>{})
  }catch{}
}

// An optional application adapter supplies onX(listener) => unsubscribe
// or matching offX(listener). These are not assumed to be Ink Page methods.
// Bind only requested events. Visibility callbacks receive a visible boolean.
export function bindHostEvents(source,handlers={}){
  const detach=[]
  for(const name of ['MemoryWarning','VisibilityChange','Thermal','LowPower','FocusChange']){
    const key='on'+name
    const handler=handlers[key]
    if(typeof handler!=='function')continue
    const listen=hostMethod(source,key)
    if(listen){
      const {receive,clear}=hostListener(handler)
      const off=()=>hostMethod(source,'off'+name)?.(receive)
      try{
        const unsubscribe=listen(receive)
        detach.push({clear,off:typeof unsubscribe==='function'?unsubscribe:off})
        continue
      }catch{clear();detachHost(off)}
    }
    if(name!=='VisibilityChange'&&name!=='FocusChange')continue
    const doc=hostProperty(source,'document')??hostProperty(globalThis,'document')
    if(name==='FocusChange'){
      const target=hostProperty(doc,'defaultView')
      const add=hostMethod(target,'addEventListener'),remove=hostMethod(target,'removeEventListener')
      if(!add||!remove)continue
      const {receive,clear}=hostListener(handler)
      const blur=()=>receive(false),focus=()=>receive(true)
      const off=()=>{try{remove('blur',blur)}finally{remove('focus',focus)}}
      try{
        add('blur',blur)
        add('focus',focus)
        detach.push({clear,off})
      }catch{clear();detachHost(off)}
      continue
    }
    const add=hostMethod(doc,'addEventListener'),remove=hostMethod(doc,'removeEventListener')
    if(!add||!remove)continue
    const {receive,clear}=hostListener(handler)
    const change=()=>{
      const hidden=hostProperty(doc,'hidden')
      if(typeof hidden==='boolean')receive(!hidden)
    }
    const off=()=>remove('visibilitychange',change)
    try{
      add('visibilitychange',change)
      detach.push({clear,off})
    }catch{clear();detachHost(off)}
  }
  return ()=>{
    const all=detach.splice(0)
    for(const entry of all)entry.clear()
    for(const {off} of all)detachHost(off)
  }
}

// Register owned resources only, in cancellation order (slot before loader,
// loader before an owned store). Start every cleanup synchronously, even if
// another resource fails. Waiting for one adapter must not block the others.
export function createResourceLifecycle(resources,{events,onError,onLowPower,onThermal,resumeCache=false}={}){
  if(!Array.isArray(resources)||resources.some(r=>!r||typeof r!=='object'&&typeof r!=='function'))
    throw TypeError('expected resource list')
  for(const fn of [onError,onLowPower,onThermal])
    if(fn!=null&&typeof fn!=='function')throw TypeError('expected host callback')
  resources=[...new Set(resources)]
  let disposed=false,disposal,pending=0,lastError=null,off
  // Publish a ticket before entering any host method, including unsubscribe.
  // A synchronous abort handler may call the same action or return its ticket.
  const dispatching=new Map()
  // Opposite intent invalidates the old synchronous pass permanently. A
  // hide following a nested show must start afresh, even inside the first
  // hide. Visibility and memory remain independent.
  const opposite={show:'hide',hide:'show',pressure:'resume',resume:'pressure'}
  function invoke(action){
    if(disposed)return action==='dispose'?disposal:Promise.resolve()
    if(dispatching.has(action))return dispatching.get(action)
    dispatching.delete(opposite[action])
    let finish
    const ticket=new Promise(resolve=>{finish=resolve})
    dispatching.set(action,ticket)
    if(action==='dispose'){
      disposed=true
      disposal=ticket
      off?.()
      off=null
    }
    finish(dispatch(action,ticket))
    dispatching.delete(action)
    if(disposed)resources=[]
    return ticket
  }
  async function dispatch(action,ticket){
    pending++
    const current=()=>dispatching.get(action)===ticket&&(!disposed||action==='dispose')
    let failure
    const waiting=[]
    function failed(error){
      failure??=error||Error('resource '+action+' failed')
      try{lastError=String(failure.message??failure)}catch{lastError='resource '+action+' failed'}
      try{
        const notification=onError?.(error,action)
        if(notification?.then)Promise.resolve(notification).catch(()=>{})
      }catch{}
    }
    try{
      for(const resource of resources){
        if(!current())break
        try{
          // An adapter getter can itself dispatch another host event.
          let fn=resource[action]
          if(fn==null&&action==='hide'&&current())fn=resource.pressure
          if(fn==null&&action==='resume'&&resumeCache===true&&current())fn=resource.resumeCache
          if(!current())break
          const result=fn?.call(resource)
          if(result!==ticket&&result?.then)waiting.push(Promise.resolve(result).catch(failed))
        }catch(error){failed(error)}
      }
      if(waiting.length)await Promise.all(waiting)
      if(failure)throw failure
    }finally{pending--}
  }
  const api={
    show:()=>invoke('show'), hide:()=>invoke('hide'),
    pressure:()=>invoke('pressure'), resume:()=>invoke('resume'),
    stats(){
      const states=resources.map(resource=>resource.resourceStats?.()??
        (typeof resource.stats==='function'?resource.stats():null))
      return {disposed,pending,lastError,resources:states}
    },
    dispose:()=>invoke('dispose')
  }
  // DOM dispatch ignores returned promises. Errors remain observable through
  // onError/stats and direct method calls still reject.
  function notify(action){
    // A host can echo the same event and return this callback's result.
    // Joining a catch() of our own ticket would create a promise cycle.
    if(dispatching.has(action))return Promise.resolve()
    return invoke(action).catch(()=>{})
  }
  if(events)off=bindHostEvents(events,{
    onVisibilityChange:visible=>notify(visible?'show':'hide'),
    onMemoryWarning:()=>notify('pressure'),
    onLowPower,onThermal
  })
  return api
}
