// Optional probes for Web and Ink. Call at attachment, not per frame.
// No files, sensors, permission prompts, listeners or timers on import.
function hostProperty(object,name){
  try{return object?.[name]}catch{return undefined}
}
function hostMethod(object,name){
  const fn=hostProperty(object,name)
  return typeof fn==='function'?fn.bind(object):null
}

export function probeContext(ctx,scope=globalThis,mask){
  return bindContext(ctx,scope,mask).capabilities
}

// Some display adapters can replace their submission hook while mounted.
// Read once, with no per-frame bind. A throwing submission must propagate
// so the owner can invalidate the uncommitted surface and retry.
export function submitContext(ctx){
  const submit=hostProperty(ctx,'flush')
  if(typeof submit==='function')return submit.call(ctx)
}

// Old hosts may supply only a capability mask. It can disable an optional
// method but cannot manufacture a submit operation on a browser context.
export function bindDisplay(ctx,host,requested){
  const bind=host?.bindContext
  if(typeof bind==='function')return requested?bind.call(host,ctx,requested):bind.call(host,ctx)
  const mask=host?.probeContext?.(ctx)
  return displayMethods(ctx,globalThis,mask,requested)
}

// Keep the methods bound to the actual canvas, including on sealed native
// contexts. An absent submit means the host presents automatically.
export function bindContext(ctx,scope=globalThis,mask){
  return displayMethods(ctx,scope,mask)
}

// On a native context even reading a disabled property can enter the host.
function displayMethods(ctx,scope,mask,requested){
  const enabled=name=>requested?.[name]!==false&&mask?.[name]!==false
  const method=name=>enabled(name)?hostMethod(ctx,name):null
  let desynchronized=false,imageDataView=false
  if(enabled('desynchronized'))try{desynchronized=ctx?.getContextAttributes?.()?.desynchronized===true}catch{}
  const submit=method('flush')
  const setTransform=method('setTransform')
  const putImageData=!!method('putImageData')
  // Test constructor aliasing with a scratch pixel. It does not guarantee
  // that a particular canvas accepts a view into WebAssembly memory.
  if(putImageData&&enabled('imageDataView'))try{
    const pixel=new Uint8ClampedArray(8).subarray(4)
    const image=new scope.ImageData(pixel,1,1)
    imageDataView=image.data.buffer===pixel.buffer&&image.data.byteOffset===pixel.byteOffset
  }catch{}
  const capabilities={flush:!!submit,desynchronized,
    createPattern:!!method('createPattern'),setTransform:!!setTransform,
    putImageData,imageDataView}
  const fillRect=method('fillRect')
  const methods={capabilities,submit,setTransform,beginPath:method('beginPath'),
    fillRect,drawImage:method('drawImage'),
    canSnapshot:!!(capabilities.createPattern&&setTransform&&fillRect)}
  // A binder and a legacy mask must preserve the same explicit vetoes.
  // Actual screen attributes alone cannot veto an option on a new spare.
  if(mask?.desynchronized===false)methods.allowDesynchronized=false
  if(mask?.imageDataView===false)methods.allowImageDataView=false
  if(mask?.drawImage===false)methods.allowDrawImage=false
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

// Presence is a hint. Check the actual response, digest and store operation
// each time; hosts can deny access or expose only a subset of these APIs.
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

// Use a matched scheduler/canceller pair. Bind the native receiver once.
// Hosts with lexical timer bindings can supply an explicit scope.
export function probeTiming(scope=globalThis){
  let request=hostMethod(scope,'requestAnimationFrame'),cancel=hostMethod(scope,'cancelAnimationFrame')
  let later=hostMethod(scope,'setTimeout'),clear=hostMethod(scope,'clearTimeout')
  let timer=hostMethod(hostProperty(scope,'performance'),'now')
  let Surface=hostProperty(scope,'Canvas')
  // Ink Page supplies these lexical bindings outside globalThis. Never
  // borrow process timers or constructors for an explicitly isolated host.
  if(scope===globalThis){
    try{
      if(typeof setTimeout==='function'&&typeof clearTimeout==='function'){
        later=(fn,ms)=>setTimeout(fn,ms)
        clear=id=>clearTimeout(id)
      }
    }catch{}
    try{
      if(typeof requestAnimationFrame==='function'&&typeof cancelAnimationFrame==='function'){
        request=fn=>requestAnimationFrame(fn)
        cancel=id=>cancelAnimationFrame(id)
      }
    }catch{}
    try{if(typeof performance!=='undefined')timer=hostMethod(performance,'now')||timer}catch{}
    if(!Surface)try{if(typeof Canvas==='function')Surface=Canvas}catch{}
  }
  return {
    now:hostMethod(scope,'now')||timer||Date.now,
    setTimeout:clear&&later,clearTimeout:later&&clear,
    requestAnimationFrame:cancel&&request,cancelAnimationFrame:request&&cancel,
    createCanvas:hostMethod(scope,'createCanvas')||(typeof Surface==='function'?(w,h)=>new Surface(w,h):null),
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
  for(const name of ['MemoryWarning','VisibilityChange','Thermal','LowPower']){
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
    if(name!=='VisibilityChange')continue
    const doc=hostProperty(source,'document')??hostProperty(globalThis,'document')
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
