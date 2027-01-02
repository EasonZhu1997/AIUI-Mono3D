
/*
MIT License

Copyright (c) 2026 AIUI Mono3D contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

# Songfeng V3 · T24

The project owner supplied Misa-Songfeng-V3.zip for the Mono3D Tai Chi demo.
Its SHA-256 is 0a1e97f369954cebed692b7f334ee236e2dba8e4e2b3cfd2d851b08ab7a14205.
The mesh and 24 matrix streams are byte-for-byte copies. See SHA256SUMS and tracks.json.
The WebAssembly module and animated GLB are rebuilt here from this geometry and motion.

The Mono3D engine and example code retain the MIT license. The supplied model, choreography,
derived character assets and Mono3D brand are included for this project demonstration.
No separate license for redistribution, merchandising or use in another product was supplied.
Confirm asset rights with the owner before external publication or reuse.

松风 V3 的模型、二十四式动作、衍生角色资源与品牌用于本项目演示。
工程代码沿用 MIT。原件未附独立的角色、动作或标识再授权，公开分发或另作他用前请与权利人确认。
*/
function hostProperty(object,name){
  try{return object?.[name]}catch{}
}
function flush(ctx,valid,t){
  const fn=hostProperty(ctx,'flush')
  if((!valid||valid(t))&&typeof fn==='function')return flush.call.call(fn,ctx)
}

function bindFrame(ctx,host,{upload=false,view=false,live},valid){
  const requested={putImageData:upload,imageDataView:view,createPattern:false,
    setTransform:false,fillRect:false,drawImage:false,beginPath:false,desynchronized:false}
  const bound=host?.bindContext?.(ctx,requested)
  const mask=bound?bound.capabilities:host?.probeContext?.(ctx,requested)
  const allowed=!upload||mask?.putImageData!==false&&mask?.createImageData!==false
  // Stage permits live replacement.
  const submit=mask?.flush===false?null:!bound?(t=0)=>flush(ctx,valid,t):
    live?()=>bound.submit?.():bound.submit?.bind(bound)
  return {mask,submit:valid&&bound&&submit?()=>submit():submit,allowed}
}



// Optional probes for Web and Ink. Call at attachment, not per frame.
// No files, sensors, permission prompts, listeners or timers on import.
function hostMethod(object,name){
  const fn=hostProperty(object,name)
  return typeof fn==='function'?fn.bind(object):null
}

function probeContext(ctx,scope=globalThis,mask){
  return bindContext(ctx,scope,mask).capabilities
}

// Live hook. Propagate call errors so the owner invalidates the frame.
function submitContext(ctx){
  return flush(ctx)
}
function boundSubmit(methods){
  return methods.capabilities?.flush===false?null:methods.submit?.bind(methods)
}

// Direct writers only request submission and optional pixel upload.
function bindSubmission(ctx,host,opts={}){
  return bindFrame(ctx,host,opts)
}

// Use the tested constructor. Live Wasm views still need validation.
function imageViewConstructor(scope){
  try{
    const View=scope.ImageData,pixel=new Uint8ClampedArray(8).subarray(4)
    const data=new View(pixel,1,1).data
    if(data.buffer===pixel.buffer&&data.byteOffset===pixel.byteOffset)return View
  }catch{}
  return null
}

// A legacy mask can veto a capability, never grant it.
function bindDisplay(ctx,host,requested,bind=host?.bindContext){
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
function bindContext(ctx,scope=globalThis,mask){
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

function openContext(canvas,{desynchronized=false,onMode}={}){
  if(desynchronized){
    let ctx
    try{ctx=canvas.getContext('2d',{desynchronized:true})}catch{}
    if(ctx)return ctx
    onMode?.('direct','desynchronized-unavailable')
  }
  return canvas.getContext('2d')
}

// Only opt into the optional fast path for a prepared or buffered surface.
function openTile(canvas,buffered,onMode){
  return openContext(canvas,{desynchronized:buffered,onMode})
}

function tryPattern(ctx,source,onMode){
  let pattern
  try{pattern=ctx.createPattern(source,'no-repeat')}catch{}
  if(pattern)return pattern
  onMode?.('direct','pattern-unavailable')
  return null
}

// Availability is a hint. Validate each actual operation.
function probeStorage(nav,scope=globalThis){
  if(nav===undefined)nav=hostProperty(scope,'navigator')
  return {
    opfs:!!hostMethod(hostProperty(nav,'storage'),'getDirectory'),
    crypto:!!hostMethod(hostProperty(hostProperty(scope,'crypto'),'subtle'),'digest'),
    stream:!!hostMethod(hostProperty(hostProperty(scope,'ReadableStream'),'prototype'),'getReader'),
    sensor:typeof hostProperty(scope,'AbsoluteOrientationSensor')==='function'||
      typeof hostProperty(scope,'RelativeOrientationSensor')==='function'
  }
}

// AIUI 0.22 features by presence on the live host, never by version.
// `ink` is navigator.versions.ink, for reports and one explicit gate only.
// The 0.22 cut in Wasm/JS copying has no API, so it is not listed here.
function probeRuntime022(scope=globalThis){
  const fn=name=>typeof hostProperty(scope,name)==='function'
  let perf=hostProperty(scope,'performance')
  // Ink 0.21 binds performance lexically, not on globalThis.
  if(!perf&&scope===globalThis)try{perf=performance}catch{}
  const ink=hostProperty(hostProperty(hostProperty(scope,'navigator'),'versions'),'ink')
  return {
    ink:typeof ink==='string'?ink:null,
    performanceObserver:fn('PerformanceObserver'),
    userTiming:!!hostMethod(perf,'mark')&&!!hostMethod(perf,'measure')&&!!hostMethod(perf,'getEntriesByName'),
    imageProcessor:fn('createImageProcessor'),
    imageBlob:fn('createImageBlob'),
    abortSignalAny:!!hostMethod(hostProperty(scope,'AbortSignal'),'any'),
    cssSupports:!!hostMethod(hostProperty(scope,'CSS'),'supports')
  }
}

// Bind matched timer pairs once.
function probeTiming(scope=globalThis,withCanvas=true){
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
function bindHostEvents(source,handlers={}){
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
function createResourceLifecycle(resources,{events,onError,onLowPower,onThermal,resumeCache=false}={}){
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

// Calibrate once from a stable set of real samples. The only movement is rotation
// about the wearer's eye, so the scene never gains artificial translation.
function unitQuaternion(q){
  if(q?.length!==4||!Number.isFinite(q[0])||!Number.isFinite(q[1])||
     !Number.isFinite(q[2])||!Number.isFinite(q[3]))return null;
  const len=Math.hypot(q[0],q[1],q[2],q[3]);
  if(!Number.isFinite(len)||len<.2||len>3)return null;
  return [q[0]/len,q[1]/len,q[2]/len,q[3]/len];
}
const dot=(p,q)=>p[0]*q[0]+p[1]*q[1]+p[2]*q[2]+p[3]*q[3];
function blend(p,q,amount){
  const s=dot(p,q)<0?-1:1;
  return unitQuaternion(p.map((a,i)=>a*(1-amount)+s*amount*q[i]));
}
function cameraMatrix([a,b,c,d],[u,v,r,t]){
  // Inverse current orientation composed with the orientation of the starting ray.
  const x=t*a-u*d-v*c+r*b, y=t*b+u*c-v*d-r*a;
  const z=t*c-u*b+v*a-r*d, w=t*d+u*a+v*b+r*c;
  return [1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w),0,
    2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w),0,
    2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y),0];
}
class Headset{
  constructor({responsive=false}={}){this.responsive=responsive;this.sensor=null;this.seq=0;this.last=0;this.generation=0;}
  start(){
    let token=this.generation+1;
    this.stop();
    if(token!==this.generation)return;
    const sources=[];
    if(typeof AbsoluteOrientationSensor==='function')sources.push(AbsoluteOrientationSensor);
    if(typeof RelativeOrientationSensor==='function')sources.push(RelativeOrientationSensor);
    for(const Orientation of sources){
      for(const hz of [60,30]){
        try{
          const sensor=new Orientation({frequency:hz});
          if(token!==this.generation){
            if(sensor!==this.sensor)sensor.stop();
            return;
          }
          this.sensor=sensor;
          this.onReading=event=>{
            if(token!==this.generation||sensor!==this.sensor)return;
            try{
              const data=event&&(event.quaternion||event.x!=null)?event:sensor;
              this.read(data.quaternion||[data.x,data.y,data.z,data.w],data.timestamp);
            }catch{}
          };
          this.onError=()=>{
            if(token===this.generation&&this.sensor===sensor)this.stop();
          };
          sensor.addEventListener('reading',this.onReading);
          if(token!==this.generation)return;
          sensor.addEventListener('error',this.onError);
          if(token!==this.generation)return;
          sensor.start();
          return;
        }catch{
          if(token!==this.generation)return;
          token++;
          this.stop();
          if(token!==this.generation)return;
        }
      }
    }
  }
  recenter(){
    this.origin=this.anchor=this.candidate=null;this.stableFrom=0;this.anchorCount=0;
  }
  read(q,timestamp,now=Date.now()){
    q=unitQuaternion(q);
    if(!q||!Number.isFinite(now)||(timestamp!=null&&!Number.isFinite(timestamp)))return;
    // Source stamps order a session. Only stop/start may start a new epoch.
    // Unstamped legacy streams still use the host clock throughout.
    if(this.seq&&now<this.last||this.stamp!=null&&(timestamp==null||timestamp<=this.stamp))return;
    this.stamp=timestamp;
    const dt=now-this.last;
    this.last=now;this.seq++;
    if(!this.pose||dt>165)this.pose=q;
    else{
      const error=Math.max(0,1-Math.abs(dot(q,this.pose)));
      if(this.responsive){
        // 1 - |dot| is approximately angle^2 / 8. Smooth noise, then let
        // real motion through without predicting or integrating heading.
        const t=Math.min(1,Math.max(0,(error-2.5e-7)/1.75e-6));
        const floor=Math.min(.36,Math.max(.08,dt/130));
        this.pose=t===1?q:blend(this.pose,q,floor+(1-floor)*t*t*(3-2*t));
      }else{
        const f=Math.min(1,dt/80+.77*error/(.000018+error));
        this.pose=blend(this.pose,q,Math.max(.13,f));
      }
    }
    if(!this.origin){
      const stable=this.responsive ? .999997 : .9997;
      // A moving mean can follow a slow turn. Bound the excursion from
      // the first sample too, with the same antipodal quaternion tolerance.
      if(!this.candidate||dt>172||Math.abs(dot(this.anchor,q))<stable||Math.abs(dot(this.candidate,q))<stable){
        this.stableFrom=now;this.anchor=this.candidate=q;this.anchorCount=1;
      }else this.candidate=blend(this.candidate,q,1/++this.anchorCount);
    }
  }
  lock(now=Date.now()){
    if(!Number.isFinite(now)||now<this.last||!this.candidate||this.anchorCount<4||now-this.last>180||this.last-this.stableFrom<256)return false;
    if(!this.origin)this.pose=this.origin=this.candidate;
    return true;
  }
  view(now=Date.now()){
    if(this.origin&&this.pose&&now>=this.last&&now-this.last<720){
      // A wide snap-to-centre threshold can itself cause a one-pixel jump.
      if(Math.abs(dot(this.origin,this.pose))>(this.responsive?1-1e-10:.99999994))return [1,0,0,0,0,1,0,0,0,0,1,0];
      return cameraMatrix(this.origin,this.pose);
    }
    return null;
  }
  stop(){
    const old=this.sensor,read=this.onReading,fail=this.onError;
    this.generation++;
    this.sensor=this.onReading=this.onError=null;
    this.recenter();
    this.stamp=null;this.pose=null;this.seq=0;this.last=0;
    // Stop may re-enter start. Never clear the replacement session.
    if(old){
      try{old.removeEventListener?.('reading',read)}catch{}
      try{old.removeEventListener?.('error',fail)}catch{}
      if(this.sensor!==old)try{old.stop()}catch{}
    }
  }
}

// A single eye-space transform for every object. Sensor input and manual orbit
// are independent. A simulator supplies samples explicitly, never via a global.


const forward=Object.freeze([1,0,0,0,0,1,0,0,0,0,1,0])
function orientationSensor(){
  if(typeof AbsoluteOrientationSensor!=='function')return null
  return new AbsoluteOrientationSensor({frequency:60})
}
// Submitted views must be rotations about one eye, in the current session.
// A reflected basis, a scaled forward row or an injected translation cannot
// qualify as a turn or as a gaze sample.
function rotationView(camera,view,maxAge=250){
  if(!camera?.visible||camera.focused===false||camera.checkTracking?.(maxAge,view?.readAt)===false||camera.disposed||camera.paused||
     !view||view.calibration!==camera.calibration||view.state!==camera.state||
     view.state!=='tracking'&&view.state!=='simulate')return false
  if(view.state==='tracking'&&(!Number.isFinite(view.readAt)||camera.head&&view.readAt!==camera.head.last))return false
  const m=view.matrix
  if(m?.length!==12||m[3]!==0||m[7]!==0||m[11]!==0)return false
  for(let i=0;i<12;i++)if(!Number.isFinite(m[i]))return false
  for(let i=0;i<12;i+=4){
    for(let j=i;j<12;j+=4){
      const dot=m[i]*m[j]+m[i+1]*m[j+1]+m[i+2]*m[j+2]
      if(!(Math.abs(dot-(i===j?1:0))<1e-5))return false
    }
  }
  return (m[1]*m[6]-m[2]*m[5])*m[8]+(m[2]*m[4]-m[0]*m[6])*m[9]+
    (m[0]*m[5]-m[1]*m[4])*m[10]>0
}

function turnTrigger({axis,degrees,dwellMs=650}){
  if(!['yaw','pitch','roll'].includes(axis)||!Number.isFinite(degrees)||!degrees||
     Math.abs(degrees)>90||!Number.isFinite(dwellMs)||dwellMs<0)throw RangeError('Invalid turn')
  return {axis,degrees,dwellMs}
}

// Inverse eye rotation, Y-X-Z. Positive yaw looks left, pitch up.
// Model orbit yaw never enters the calculation.
function turnDegrees(axis,m){
  const horizontal=Math.hypot(m[8],m[10])
  if(axis!=='pitch'&&horizontal<1e-8)return NaN
  const angle=axis==='yaw'?Math.atan2(m[8],m[10]):axis==='pitch'?
    Math.atan2(-m[9],horizontal):Math.atan2(m[1],m[5])
  return angle*180/Math.PI
}

class SceneCamera {
  constructor({sensor=orientationSensor,clock=()=>Date.now(),simulation=false}={}){
    this.make=sensor
    this.clock=clock
    this.simulation=simulation
    this.head=new Headset({responsive:true})
    this.mode=this.state='fixed'
    this.calibration=0
    this.focused=true
    this.visible=this.paused=this.disposed=false
    this.yaw=0
    this.session=null
    this.simulated=forward
  }
  // Independent consumers can share a submitted view, without a second
  // orientation read. Return the first qualifying declaration's index.
  createTurnTriggers(triggers){
    const states=Array.from(triggers,t=>({...turnTrigger(t),since:null,fired:false}))
    let last=null,read=null,session=this.calibration
    const reset=()=>{
      last=read=null
      session=this.calibration
      for(const s of states){s.since=s.angle=null;s.fired=false}
    }
    // When an overlapping hotspot wins, a slower rule on the same held
    // heading must wait for an exit too.
    function consume(){
      for(const s of states)if(s.since!=null)s.fired=true
    }
    return {reset,consume,update:(now,view)=>{
      if(session!==this.calibration)reset()
      if(!Number.isFinite(now)||!rotationView(this,view)){
        for(const s of states)s.since=null
        return -1
      }
      // A display callback can reuse a pose. Require the duration on both
      // clocks, without assuming that display and sensor share an epoch.
      const at=view.state==='tracking'?view.readAt:now
      const gap=last!=null&&(now<last||now-last>250||at<read||at-read>250)
      const repeat=read===at
      last=now;read=at
      let winner=-1
      for(const [i,s] of states.entries()){
        let angle=turnDegrees(s.axis,view.matrix)*Math.sign(s.degrees)
        // Keep the side of entry in the rear hemisphere. atan2 changes
        // sign at the seam even when the head moves by a fraction of a degree.
        if(Math.abs(angle)>90&&Math.abs(s.angle)>90)angle=Math.sign(s.angle)*Math.abs(angle)
        s.angle=angle
        const threshold=Math.abs(s.degrees)
        // A real exit (up to one degree of hysteresis) rearms a held turn.
        if(angle<threshold-Math.min(1,threshold/4))s.fired=false
        if(gap||!(angle+1e-9>=threshold))s.since=null
        if(s.fired||!(angle+1e-9>=threshold))continue
        if(s.since==null){s.since=now;s.start=at}
        if(now-s.since<s.dwellMs||at-s.start<s.dwellMs||repeat&&s.dwellMs)continue
        s.fired=true
        if(winner<0)winner=i
      }
      return winner
    }}
  }
  rotate(degrees){
    if(!Number.isFinite(degrees))throw RangeError('Orbit')
    this.yaw=((degrees%360)+360)%360
  }
  setMode(mode){
    if(mode!=='fixed'&&mode!=='head'&&!(mode==='simulate'&&this.simulation))
      throw RangeError('View mode')
    if(this.disposed)return
    this.mode=mode
    this.recenter()
  }
  simulate(q){
    const pose=unitQuaternion(q)
    if(this.mode!=='simulate'||!pose||this.disposed||!this.focused)return false
    this.simulated=cameraMatrix([0,0,0,1],pose)
    return true
  }
  show(){
    if(!this.disposed&&!this.visible){this.visible=true;this.recenter()}
  }
  hide(){this.visible=false;this.release()}
  setFocused(value){
    if(this.disposed||this.focused===!!value)return
    this.focused=!!value
    this.recenter()
  }
  pause(value=true){
    if(this.paused===!!value||this.disposed)return
    this.paused=!!value
    this.recenter()
  }
  release(){
    // Invalidate dwell time and borrowed views even when a pause/recenter
    // happens entirely between two interaction samples.
    const token=++this.calibration,s=this.session
    this.session=null
    this.head.stop()
    this.state='fixed'
    this.simulated=forward
    if(s){
      try{s.sensor.removeEventListener('reading',s.read)}catch{}
      try{s.sensor.removeEventListener('error',s.fail)}catch{}
      // Listener teardown can synchronously refocus a singleton sensor.
      if(this.session?.sensor!==s.sensor)try{s.sensor.stop()}catch{}
    }
    return token
  }
  recenter(){
    const token=this.release()
    if(token!==this.calibration||this.disposed||!this.visible||!this.focused)return
    if(this.mode==='simulate'){this.state='simulate';return}
    if(this.paused||this.mode!=='head')return
    const s={}
    try{s.start=this.clock()}catch{}
    if(token!==this.calibration)return
    if(!Number.isFinite(s.start)){this.state='unavailable';return}
    this.session=s
    s.fail=()=>{
      if(this.session!==s)return
      if(this.release()===this.calibration){
        this.state='unavailable'
        this.failedCalibration=token
      }
    }
    // Resolve the same deadline at every entry point. Neither a delayed
    // frame nor a late reading can conceal a lost or uncalibrated session.
    s.time=()=>{
      let now
      try{now=this.clock()}catch{}
      if(this.session!==s)return
      if(!Number.isFinite(now)||now<s.start||(this.head.origin?
          now<this.head.last||now-this.head.last>=720:now-s.start>3200))return s.fail()
      return now
    }
    s.read=e=>{
      if(this.session!==s)return
      try{
        const data=e&&(e.quaternion||e.x!=null)?e:s.sensor
        const q=data.quaternion||[data.x,data.y,data.z,data.w],stamp=data.timestamp
        const now=s.time()
        if(now!=null)this.head.read(q,stamp,now)
      }catch{s.fail()}
    }
    try{
      s.sensor=this.make()
      if(this.session!==s){
        if(this.session?.sensor!==s.sensor)s.sensor?.stop?.()
        return
      }
      if(!s.sensor)return s.fail()
      this.state='calibrating'
      s.sensor.addEventListener('reading',s.read)
      if(this.session===s)s.sensor.addEventListener('error',s.fail)
      if(this.session===s)s.sensor.start()
    }catch{s.fail()}
  }
  // Manual confirmation may arrive before the next display callback.
  checkTracking(maxAge=720,readAt){
    const s=this.session
    if(!s)return true
    const now=s.time()
    if(now==null)return false
    if(!this.head.origin)return true
    // Keep rendering the held orientation up to the existing timeout,
    // without mistaking a frozen sensor for a deliberate continuous dwell.
    return now-this.head.last<=maxAge&&
      (readAt==null||Number.isFinite(readAt)&&now>=readAt&&now-readAt<=maxAge)
  }
  view(){
    let matrix=this.state==='simulate'?this.simulated:forward
    if(this.session){
      const now=this.session.time()
      if(now==null&&this.state!=='unavailable')return {matrix:forward,yaw:this.yaw,state:'fixed',calibration:this.calibration}
      if(now!=null&&this.head.origin==null&&this.head.lock(now))this.state='tracking'
      if(now!=null&&this.head.origin)matrix=this.head.view(now)
    }
    // An unchanged orientation keeps the previous array, so owners can
    // compare views by identity. Never mutate a returned matrix.
    const held=this.heldMatrix
    if(held&&matrix!==held&&matrix.length===12){
      let i=0
      while(i<12&&Object.is(matrix[i],held[i]))i++
      if(i===12)matrix=held
    }
    this.heldMatrix=matrix
    const view={matrix,yaw:this.yaw,state:this.state,calibration:this.calibration}
    if(this.state==='tracking')view.readAt=this.head.last
    return view
  }
  dispose(){this.disposed=true;this.hide()}
}

// Misa source slots are 28 row-major world matrices. The compact Live
// raster has 27 joints: the unused slot 17 is replaced by thumb R.
const misaSlots=Object.freeze(Array.from({length:27},(_,i)=>i===17?26:i===26?27:i))
const maxGroups=512,maxVerts=4062,maxFaces=4110
const characterABI=1
// Byte offsets in the standalone Gym kernel. Its 28 world-space slots
// differ from the compact 27-joint orbit track, even at the same resolution.
const characterLayout=Object.freeze({
  camera:5400,metadata:5760,pose:6000,mesh:8192,vertices:153600,lines:269336,lineCount:380,
  width:480,height:352,depth:280000,rgba:960000,rgba2x:3000000,pages:25,pages2x:88
})

// every() skips holes and a finite double can overflow a Wasm f32.
function characterFloats(values,count){
  if(values?.length!==count)return false
  for(let i=0;i<count;i++){
    const v=values[i]
    if(!Number.isFinite(v)||!Number.isFinite(Math.fround(v)))return false
  }
  return true
}

// Build-time validation is usable without a compiler or Wasm runtime.
function inspectCharacter(groups){
  if(!Array.isArray(groups)||!groups.length||groups.length>maxGroups)throw RangeError('Group capacity')
  const vertices=[],idx=[],slots=new Set()
  for(const group of groups){
    if(!Array.isArray(group)||group.length!==4)throw TypeError('Mesh group')
    const [slot,tone,values,triangles]=group,bone=misaSlots.indexOf(slot)
    if(bone<0||!Number.isInteger(tone)||tone<1||tone>255)throw RangeError('Joint or tone')
    const n=vertices.length
    if(!Array.isArray(values)||!values.length||values.length%6||n+values.length/6>maxVerts||
       !Array.isArray(triangles)||!triangles.length||triangles.length%3||idx.length+triangles.length>maxFaces*3)
      throw RangeError('Mesh capacity')
    slots.add(slot)
    for(let i=0;i<values.length;i+=6){
      const v=values.slice(i,i+6)
      if(Array.from(v).some(x=>!Number.isInteger(x)||x< -32768||x>32767))throw RangeError('Vertex')
      const [x,u,y,vn,z,w]=v
      vertices.push({p:[x/16000,y/16000,z/16000,u/16384,vn/16384,w/16384],tone,bone})
    }
    for(const index of triangles){
      if(!Number.isInteger(index)||index<0||index>=values.length/6)throw RangeError('Group index')
      idx.push(n+index)
    }
  }
  return {vertices,idx,slots:[...slots].sort((a,b)=>a-b)}
}

// Fast accidental mismatch check for trusted bundled assets. The build and
// release manifests record independent SHA-256 digests for provenance.
function characterTag(bytes){
  let h=2166136261
  for(let i=0;i<bytes.length;i++)h=Math.imul(h^bytes[i],16777619)
  return h>>>0
}

function validate(d){
  if(!d||typeof d.id!=='string'||!/^[-a-z0-9]+$/.test(d.id)||d.abi!==characterABI||
    (d.scale!==1&&d.scale!==2)||d.rig!=='misa28'||!Array.isArray(d.slots)||!d.slots.length||
    d.slots.some((s,i)=>!misaSlots.includes(s)||i>0&&s<=d.slots[i-1]))throw TypeError('Character rig')
  for(const [x,limit] of [[d.groups,maxGroups],[d.vertices,maxVerts],[d.faces,maxFaces],[d.bytes,262144]])
    if(!Number.isSafeInteger(x)||x<1||x>limit)throw RangeError('Character capacity')
  if(!Number.isInteger(d.tag)||!Number.isInteger(d.meshTag))throw TypeError('Character tags')
  const size=((16+28*d.vertices+6*d.faces+3)&~3)+1248
  if(size!==d.meshBytes||characterLayout.mesh+size>characterLayout.vertices)throw RangeError('Character table')
}

// Do not let a numeric length, an array-like host reply or an unbounded
// iterator choose the size of the allocation before checking the descriptor.
function characterBytes(source,size){
  if(source instanceof Uint8Array)return source
  if(source instanceof ArrayBuffer)return new Uint8Array(source)
  if(source&&typeof source==='object'){
    if((Array.isArray(source)||ArrayBuffer.isView(source))&&source.length!==size)
      throw Error('Character module mismatch')
    if(source[Symbol.iterator]!=null){
      const bytes=new Uint8Array(size)
      let at=0
      for(const value of source){
        if(at===size)throw Error('Character module mismatch')
        bytes[at++]=value
      }
      if(at===size)return bytes
    }else if(source.length===size){
      const bytes=new Uint8Array(size)
      for(let i=0;i<size;i++)bytes[i]=source[i]
      return bytes
    }else if(source.byteLength===size){
      // A foreign ArrayBuffer need not pass instanceof. Check its native
      // brand before accepting it as a zero-copy buffer.
      return new Uint8Array(new DataView(source).buffer)
    }
  }
  throw Error('Character module mismatch')
}

async function loadCharacter(descriptor,source){
  validate(descriptor)
  const d=Object.freeze({...descriptor,slots:Object.freeze(descriptor.slots.slice())})
  const bytes=characterBytes(source,d.bytes)
  if(bytes.byteLength!==d.bytes||bytes.length!==d.bytes||characterTag(bytes)!==d.tag)
    throw Error('Character module mismatch')
  const result=await WebAssembly.instantiate(bytes,{})
  let w=(result.instance||result).exports
  const layout=characterLayout,meshStart=layout.mesh
  if(w.abi?.()!==characterABI||typeof w.render!=='function'||typeof w.init!=='function'||
    w.memory?.buffer?.byteLength!==(d.scale===2?layout.pages2x:layout.pages)*65536)throw Error('Character ABI')
  const buffer=w.memory.buffer
  const mesh=new Uint8Array(buffer,meshStart,d.meshBytes)
  const meta=new Uint32Array(buffer,layout.metadata,2)
  const head=new Uint32Array(buffer,meshStart,4)
  const mask=d.slots.reduce((m,s)=>m|(1<<s),0)
  if(meta[0]!==d.groups||meta[1]!==mask||head[0]!==d.vertices||head[1]!==d.faces||
    characterTag(mesh)!==d.meshTag)throw Error('Character mesh mismatch')
  let bindings=0
  const packed=new Uint16Array(buffer,meshStart,d.meshBytes/2)
  for(let i=0;i<d.vertices;i++){
    const slot=misaSlots[packed[20+i*14]]
    if(slot==null)throw Error('Mesh slot')
    bindings|=1<<slot
  }
  if(bindings!==mask)throw Error('Mesh bindings')
  w.init()
  let light=d.light
  if(light!==undefined&&(!Number.isInteger(light)||light<0||light>4095||typeof w.setLightV1!=='function'))
    throw Error('Character lighting ABI')
  if(light!==undefined)w.setLightV1(light)
  const output=d.scale===2?layout.rgba2x:layout.rgba
  const size=layout.width*layout.height*4*d.scale*d.scale
  let pose,camera,lines,pixels,installed,drawing=false
  // Even grow(0) can detach the views of a fixed-size heap. Publish pixels
  // last so that a failed rebind is retried before any input is written.
  function bind(){
    const memory=w.memory.buffer
    if(memory.byteLength<output+size)throw RangeError('Character storage')
    pose=new Float32Array(memory,layout.pose,336)
    camera=new Float32Array(memory,layout.camera,12)
    lines=new Float32Array(memory,layout.lines,layout.lineCount*7)
    pixels=new Uint8ClampedArray(memory,output,size)
    installed=undefined
  }
  bind()
  return {
    descriptor:d,
    // Lines contain world-space [ax,ay,az,bx,by,bz,green] records. Reuse
    // the same immutable array for a static scene. Rope endpoints follow hands.
    frame(matrices,view,{scene,rope=-1,lighting=d.light}={}){
      if(!w)throw Error('Disposed character')
      if(drawing)throw Error('Nested character frame')
      drawing=true
      try{
        const matrix=view?.matrix,angle=view?.yaw
        if(!characterFloats(matrices,336)||!characterFloats(matrix,12)||!Number.isFinite(angle)||
           !Number.isFinite(rope)||!Number.isFinite(Math.fround(rope)))throw RangeError('Character pose')
        const yaw=angle*Math.PI/180
        if(!Number.isFinite(yaw))throw RangeError('Character pose')
        if(pixels.buffer!==w.memory.buffer||pixels.byteLength!==size)bind()
        if(scene!==installed){
          if(scene&&(!Number.isSafeInteger(scene.length)||scene.length<0||scene.length%7||
             scene.length>lines.length||!characterFloats(scene,scene.length)))throw RangeError('Scene capacity')
          if(scene)lines.set(scene)
          installed=scene
        }
        if(lighting!==light){
          if(d.light===undefined||!Number.isInteger(lighting)||lighting<0||lighting>4095)
            throw RangeError('Character lighting')
          w.setLightV1(lighting)
          light=lighting
        }
        pose.set(matrices)
        camera.set(matrix)
        if(w.render(Math.cos(yaw),Math.sin(yaw),scene?scene.length/7:0,rope)!==output)
          throw Error('Character output')
        if(!w)throw Error('Disposed character')
        if(pixels.buffer!==w.memory.buffer||pixels.byteLength!==size)bind()
        return pixels
      }finally{drawing=false}
    },
    dispose(){w=pose=camera=lines=pixels=installed=null}
  }
}

// A packaged reader may ignore cancellation indefinitely. Only its first
// microtask needs the rack, never the continuations of an abandoned read.
function pendingCharacter(d,input){
  const job={cancelled:false}
  job.ready=new Promise((resolve,reject)=>{
    job.cancel=()=>{job.cancelled=true;resolve(null)}
    input.then(bytes=>job.cancelled?null:loadCharacter(d,bytes)).then(actor=>{
      // Cancellation may also arrive during Wasm instantiation.
      if(job.cancelled)actor?.dispose()
      else resolve(actor)
    },reject)
  })
  return job
}

// One owner per rack. Cache by immutable registered identity, not course
// number or display label. An uncommitted load cannot change the front frame.
class CharacterRack {
  constructor(descriptors,load,{capacity=2}={}){
    if(typeof load!=='function'||!Number.isInteger(capacity)||capacity<1)throw TypeError('Character rack')
    this.entries=new Map()
    for(const d of descriptors){
      validate(d)
      if(this.entries.has(d.id))throw Error('Duplicate character')
      this.entries.set(d.id,Object.freeze({...d,slots:Object.freeze(d.slots.slice())}))
    }
    this.capacity=capacity
    this.load=load
    this.cache=new Map()
    this.pending=new Map()
    this.current=null
    this.epoch=0
    this.disposed=false
  }
  async select(id,prepare=()=>{},commit=()=>{},handoff){
    if(this.disposed)throw Error('Disposed rack')
    const token=++this.epoch
    const d=this.entries.get(id)
    if(!d)throw RangeError('Unknown character')
    let actor=this.cache.get(id)
    if(!actor){
      let job=this.pending.get(id)
      if(!job){
        job=pendingCharacter(d,Promise.resolve().then(()=>job.cancelled?null:this.load(d)))
        this.pending.set(id,job)
      }
      job.token=token
      try{actor=await job.ready}catch(err){
        if(token!==this.epoch)return false
        throw err
      }finally{
        if(this.pending.get(id)===job)this.pending.delete(id)
      }
      // Only the latest waiter for this shared instance owns its release.
      if(!actor||token!==job.token)return false
      if(token!==this.epoch){actor.dispose();return false}
    }
    try{
      const prepared=prepare(actor)
      if(prepared?.then){
        // Report the contract violation synchronously, and observe a late
        // rejection without starting arbitrary work on a user thenable.
        try{Promise.prototype.then.call(prepared,undefined,()=>{})}catch{}
        throw TypeError('Prepare must be synchronous')
      }
    }catch(err){
      if(!this.cache.has(id))actor.dispose()
      throw err
    }
    if(token!==this.epoch){
      if(!this.cache.has(id))actor.dispose()
      return false
    }
    // A scheduler can defer publication until the previous callbacks have
    // been cancelled. A rejected cut must never evict the displayed actor,
    // even when the rack only holds a single model.
    let open=true,installed=false
    const publish=()=>{
      if(!open||installed||token!==this.epoch)return
      installed=true
      this.cache.delete(id)
      this.cache.set(id,actor)
      this.current=actor
      if(this.cache.size>this.capacity){
        const key=this.cache.keys().next().value
        this.cache.get(key).dispose()
        this.cache.delete(key)
      }
      commit(actor)
    }
    try{
      if(handoff)handoff(publish)
      else publish()
      return installed
    }finally{
      open=false
      if(!installed&&!this.cache.has(id))actor.dispose()
    }
  }
  cancel(){
    this.epoch++
    for(const job of this.pending.values())job.cancel()
    this.pending.clear()
  }
  pressure(){
    this.cancel()
    for(const [id,actor] of this.cache){
      if(actor===this.current)continue
      actor.dispose()
      this.cache.delete(id)
    }
  }
  dispose(){
    this.cancel()
    this.disposed=true
    for(const actor of this.cache.values())actor.dispose()
    this.cache.clear()
    this.entries.clear()
    this.current=this.load=null
  }
}

// Render cadence and motion time are independent. Feed a monotonic clock (ms).
// Use one instance per foreground scene. No dependency on wx or a browser.
// Timer owners never see rejected display opportunities. Keep their
// thresholds separate, including the recovery test for unused pulses.
const timerFeedback={work:.78,late:.32,span:1.15,recovery:.15,holdMs:250,
  countHolds:hz=>hz>15,hasSpare:()=>true}
const pulseFeedback={work:.72,late:.25,span:1.1,recovery:.10,holdMs:0,
  countHolds:()=>true,hasSpare:(spare,n)=>spare>=n*.4}

class FramePacer {
  constructor({rates=[40,30,20,15,10], recoveryMs=4500}={}) {
    if (!Array.isArray(rates)||!rates.length||rates.some((h,i)=>
        !Number.isFinite(h)||h<1||h>240||(i&&rates[i-1]<=h)) ||
        !Number.isFinite(recoveryMs)||recoveryMs<1500)
      throw new RangeError('rates must descend and recovery must be >= 1500 ms');
    this.rates=rates.slice();
    this.recoveryMs=recoveryMs;
    this.reset();
  }
  get hz(){return this.rates[this.level]}
  reset(){
    this.level=0;
    this.due=this.last=this.stable=this.now=null;
    this.skips=0;this.accepted=false;
    this.clearWindow();
  }
  clearWindow(){
    this.n=this.span=this.work=this.late=this.stalls=this.excess=this.repeated=this.spare=0;
    this.pose=this.segment=undefined;
  }
  // Call once per display opportunity. Keep phase through small jitter,
  // never submit a catch-up burst after suspension.
  ready(now){
    if(!Number.isFinite(now))throw new RangeError('time');
    if(this.now!=null&&now<this.now)this.reset();
    this.now=now;this.accepted=false;
    const period=1000/this.hz;
    if(this.due!=null&&now<this.due-Math.min(7,period*.22)){
      this.skips++;
      return false;
    }
    if(this.due==null||now-this.due>period*.55)this.due=now;
    this.due+=period;this.accepted=true;
    return true;
  }
  // A bounded preparation budget, usable after either a draw or a skip.
  idleMs(now,limit=6,reserve=6){
    if(![now,limit,reserve].every(Number.isFinite)||limit<0||reserve<0)
      throw new RangeError('invalid budget');
    return this.due==null?0:Math.max(0,Math.min(limit,this.due-now-reserve));
  }
  // Call exactly once after a successful ready(). Only pass a pose ID
  // when the actor is supposed to move. A held pose is not a dropped frame.
  submit(cost,pose,warm=true){
    if(!Number.isFinite(cost)||cost<0)throw new RangeError('cost');
    if(!this.accepted||this.last===this.now)throw new Error('call ready before submit');
    this.accepted=false;
    return this.advance(cost,pose,warm,false)
  }
  // For an owner that already schedules deadlines. Do not call ready()
  // on this path. There are no rejected display pulses to count as spare.
  // A source position identifies a cell, independent of visual equality.
  // Repeating a cell is expected while displaying a slower source.
  sample(now,cost,position,sourceHz=this.hz,warm=true,segment){
    if(!Number.isFinite(now)||!Number.isFinite(cost)||cost<0||
       !Number.isFinite(sourceHz)||sourceHz<=0)throw new RangeError('sample')
    if(now===this.now)return this.hz
    if(this.now!=null&&now<this.now)this.reset()
    this.now=now
    return this.advance(cost,sourceHz<this.hz?undefined:position,warm,true,segment)
  }
  advance(cost,pose,warm,timed,segment){
    const now=this.now,previous=this.last;
    this.last=now;
    // A cut may reuse a row number. Compare both fields without building a key.
    const repeats=pose!=null&&pose===this.pose&&segment===this.segment;
    this.pose=pose;
    this.segment=segment;
    if(previous==null)return this.hz;
    const gap=now-previous,period=1000/this.hz,n=++this.n;
    this.span+=gap;
    this.work+=Math.min(2*period,cost);
    if(!timed){this.spare+=this.skips;this.skips=0}
    if(repeats)this.repeated++;
    if(gap>period*1.36)this.late++;
    if(gap>=Math.max(90,period*1.8)){this.stalls++;this.excess=gap-period}
    // One delayed wake should not throttle a whole sequence. Count it at
    // its normal budget. Two or more stalls restore the original span.
    const elapsed=this.span-(this.stalls===1?this.excess:0);
    const urgent=gap>=600||this.stalls>=3||(n>=5&&this.repeated===n);
    const feedback=timed?timerFeedback:pulseFeedback
    const countHolds=feedback.countHolds(this.hz)
    const busy=(countHolds&&n>=5&&elapsed>=feedback.holdMs&&this.repeated>=n*.6)||(elapsed>=650&&(
      elapsed>period*n*1.28||this.work>n*period*feedback.work||
      (this.late>=3&&this.late>n*feedback.late&&elapsed>period*n*feedback.span)||
      (countHolds&&this.repeated>n*(elapsed<1200?.30:.15))));
    if(!warm)this.stable=null;
    // Only close a window when there is a decision or enough recovery data.
    const complete=urgent||busy||this.span>=1500
    if(complete)this.evaluateWindow(feedback,urgent,busy,warm)
    return this.hz
  }
  evaluateWindow(feedback,urgent,busy,warm){
    const {now,n}=this,before=this.level
    if(urgent||busy){
      this.level=Math.min(this.rates.length-1,urgent?this.rates.length-1:this.level+1);
      this.stable=null;
    }else{
      const higher=this.rates[this.level-1];
      if(higher&&warm&&this.stalls===0&&this.late<=n*feedback.recovery&&
         this.work<n*710/higher&&feedback.hasSpare(this.spare,n)&&this.repeated<=1){
        if(this.stable==null)this.stable=now-this.span;
        if(now-this.stable>=this.recoveryMs){this.level--;this.stable=null}
      }else this.stable=null;
    }
    if(this.level!==before)this.due=now+1000/this.hz;
    this.clearWindow();
  }
}

// A pose key is a stable scalar or an immutable view of the actual pose.
// Never include camera, time, clip name, cache slot or submission number.
function samePose(a,b){
  if(a==null||b==null)return false
  if(a===b)return true
  if(!ArrayBuffer.isView(a)||!ArrayBuffer.isView(b)||a.constructor!==b.constructor||
     a.length==null||a.length!==b.length)return false
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false
  return true
}

// A borrowed Wasm row can lose its backing store at the next flush, even
// on memory.grow(0). Keep independent first and previous comparison slots.
// TypedArray.slice copies even when a subclass overrides slice to alias.
function rememberPose(key,slot){
  if(!ArrayBuffer.isView(key)||key.length==null)return key
  if(slot?.constructor===key.constructor&&slot.length===key.length&&slot.buffer!==key.buffer){
    slot.set(key)
    return slot
  }
  return Uint8Array.prototype.slice.call(key)
}

function p95(values){
  if(!values.length)return null
  values.sort((a,b)=>a-b)
  return values[Math.ceil(.95*values.length)-1]
}

// Exact minimum over every (t, t+1000] wholly inside the observation.
// Counts can only fall when the left edge passes an observed event.
function series(times,start,end){
  let worst1s=null,worstAtMs=null,longestMs=0,last=start,right=0
  const gaps=[]
  for(let i=-1;i<times.length;i++){
    const at=i<0?start:times[i]
    if(i>0)gaps.push(at-last)
    longestMs=Math.max(longestMs,at-last)
    last=at
    if(at+1000>end||(i>=0&&at===(i?times[i-1]:start)))continue
    while(right<times.length&&times[right]<=at+1000)right++
    let left=i+1
    while(left<times.length&&times[left]===at)left++
    if(worst1s==null||right-left<worst1s){
      worst1s=right-left
      worstAtMs=at-start
    }
  }
  return {count:times.length,worst1s,worstAtMs,p95GapMs:p95(gaps),
    longestMs:Math.max(longestMs,end-last)}
}

function time(at,min){
  if(!Number.isFinite(at)||at<min)throw RangeError('Expected monotonic milliseconds')
}

// Optional, bounded capture. Start a fresh capture per measured foreground
// interval. No logging, sorting, or per-event history growth during a run.
class PlaybackMetrics {
  constructor(capacity=4096){
    if(!Number.isSafeInteger(capacity)||capacity<1)throw RangeError('Invalid capacity')
    this.capacity=capacity
    this.submissions=new Float64Array(capacity)
    this.changes=new Float64Array(capacity)
    this.layers=new Float64Array(capacity)
    this.costs=new Float64Array(capacity)
    this.reset()
  }
  reset(){
    this.start=this.request=this.first=this.different=this.last=this.lastLayer=null
    this.prev=this.initial=null
    this.n=this.changed=this.presented=this.hits=this.lookups=this.measured=0
    this.overflow=this.unknown=false
  }
  // A new request can finish asynchronously while the old clip keeps playing.
  input(at){
    time(at,-Infinity)
    this.start=this.start==null?at:Math.min(this.start,at)
    this.request=at
    this.first=this.different=this.initial=null
  }
  submit(at,key,{hit,costMs}={}){
    time(at,Math.max(this.last??-Infinity,this.request??-Infinity))
    if(costMs!=null)time(costMs,0)
    if(this.request==null)this.input(at)
    if(this.first==null){this.first=at;this.initial=rememberPose(key)}
    else if(this.different==null&&this.initial!=null&&key!=null&&!samePose(key,this.initial))
      this.different=at
    if(key==null)this.unknown=true
    // The first submitted pose seeds the comparison. It isn't a change.
    // Stop writing each full series independently. Counts, hit rate and
    // first-response times stay exact for the entire capture.
    if(this.prev!=null&&key!=null&&!samePose(key,this.prev)){
      if(this.changed<this.capacity)this.changes[this.changed]=at
      else this.overflow=true
      this.changed++
    }
    this.prev=rememberPose(key,this.prev)
    this.last=at
    if(this.n<this.capacity)this.submissions[this.n]=at
    else this.overflow=true
    this.n++
    if(typeof hit==='boolean'){this.lookups++;if(hit)this.hits++}
    if(costMs!=null){
      if(this.measured<this.capacity)this.costs[this.measured]=costMs
      else this.overflow=true
      this.measured++
    }
  }
  // Only independent actual-present timestamps belong here. Never call
  // this from draw(), flush(), a display pulse or a submission callback.
  present(at){
    time(at,this.lastLayer??this.start??-Infinity)
    if(at===this.lastLayer)return
    if(this.start==null)this.start=at
    this.lastLayer=at
    if(this.presented<this.capacity)this.layers[this.presented]=at
    else this.overflow=true
    this.presented++
  }
  // Optional player statistics are a lifetime snapshot. They do not reset
  // with this bounded capture and never stand in for actual layer presents.
  report(end,runtime){
    time(end,Math.max(this.last??-Infinity,this.lastLayer??-Infinity,this.request??-Infinity))
    const first=this.first,change=this.different,cache=runtime?.cache
    const summary=(a,n)=>n>a.length?{count:n,truncated:true,worst1s:null,worstAtMs:null,
      p95GapMs:null,longestMs:null}:series(a.subarray(0,n),this.start??end,end)
    return {
      ...(runtime?.load&&{load:runtime.load}),
      ...(runtime?.performance&&{performance:runtime.performance}),
      ...(runtime?.powerHints&&{powerHints:runtime.powerHints}),
      ...(Number.isSafeInteger(cache?.queries)&&{raster:{
        requests:cache.hits+cache.misses,queries:cache.queries,
        requestHitRate:cache.requestHitRate??null,queryHitRate:cache.queryHitRate??null}}),
      capacity:this.capacity,overflow:this.overflow,hitRateScope:'all',
      spanMs:end-(this.start??end),
      inputToFirstMs:first==null?null:first-this.request,
      inputToChangeMs:change==null?null:change-this.request,
      firstToChangeMs:change==null?null:change-first,
      submit:summary(this.submissions,this.n),
      pose:this.unknown?null:summary(this.changes,this.changed),
      layer:this.presented?summary(this.layers,this.presented):null,
      p95DrawMs:this.measured>this.costs.length?null:p95(Array.from(this.costs.subarray(0,this.measured))),
      hits:this.hits,lookups:this.lookups,hitRate:this.lookups?this.hits/this.lookups:null
    }
  }
}

// Optional power policy. A frame's elapsed synchronous work is a local
// scheduling signal, not a process CPU counter or a temperature reading.
function loadSettings(value,entry,exit){
  const config=value===true?{}:value
  if(!config||typeof config!=='object'||Array.isArray(config))throw RangeError('Invalid sustained load')
  const {afterMs=entry,recoveryMs=exit,busyRatio=.8,recoveryRatio=.55}=config
  if(![afterMs,recoveryMs].every(n=>Number.isFinite(n)&&n>=1000)||
     ![busyRatio,recoveryRatio].every(Number.isFinite)||
     recoveryRatio<0||recoveryRatio>=busyRatio||busyRatio>1)throw RangeError('Invalid load window')
  return Object.freeze({afterMs,recoveryMs,busyRatio,recoveryRatio})
}

function sustainedLoadProfile(value){
  return value===false?false:loadSettings(value,120000,60000)
}

function createLoadBudget(value,hz){
  if(value===false)return null
  const settings=sustainedLoadProfile(value)
  const {afterMs,recoveryMs,busyRatio,recoveryRatio}=settings
  const phase=()=>({activeMs:0,workMs:0,samples:0,submissions:0})
  const normal=phase(),limited=phase(),hint=phase()
  let hold=false,highMs=0,coolMs=0,windows=0,entries=0,exits=0
  let last=null,span=0,work=0,ticks=0,duty=null,projected=null
  function interrupt(){
    // A hidden interval is neither sustained load nor proof of recovery.
    last=null
    highMs=coolMs=span=work=ticks=0
  }
  function sample(start,end,submitted,external){
    // Explicit replacement may clear the scheduler's last callback time.
    if(last!=null&&start-last>=600)interrupt()
    const elapsed=end-(last??start),cost=end-start
    const part=external?hint:hold?limited:normal
    part.activeMs+=elapsed
    part.workMs+=cost
    part.samples++
    if(submitted)part.submissions++
    last=end
    if(external)return false
    span+=elapsed
    work+=cost
    ticks++
    if(span<1000)return false
    windows++
    duty=work/span
    // Testing only the capped duty cycle would oscillate under steady load.
    // Require headroom for the configured foreground rate before releasing.
    projected=work*hz/(ticks*1000)
    highMs=!hold&&duty>=busyRatio?highMs+span:0
    coolMs=hold&&Math.max(duty,projected)<=recoveryRatio?coolMs+span:0
    span=work=ticks=0
    if(highMs<afterMs&&coolMs<recoveryMs)return false
    hold=!hold
    if(hold)entries++
    else exits++
    highMs=coolMs=0
    return true
  }
  return {settings,sample,interrupt,get limited(){return hold},
    stats:()=>({limited:hold,entries,exits,windows,highMs,coolMs,duty,projected,
      phases:{normal:{...normal},limited:{...limited},hint:{...hint}}})}
}

// Short, consecutive foreground windows. A cap survives cuts but a pause,
// failed frame or external hold is never evidence for changing that cap.
function performanceProfile(value=true){
  if(value===false)return false
  const settings=loadSettings(value,2000,4000)
  if(Object.keys(value).some(key=>!Object.prototype.hasOwnProperty.call(settings,key)))
    throw RangeError('Unknown performance option')
  return settings
}

function createPerformanceBudget(value,hz,lowPowerHz){
  if(value===false)return null
  const settings=performanceProfile(value)
  const {afterMs,recoveryMs,busyRatio,recoveryRatio}=settings
  const rates=[hz,...[40,30,20,15,10].filter(n=>n<hz&&n>lowPowerHz)]
  if(lowPowerHz<hz)rates.push(lowPowerHz)
  Object.freeze(rates)
  let level=0,last=null,span=0,work=0,peak=0,ticks=0,highMs=0,coolMs=0
  let windows=0,downs=0,ups=0,duty=null,projected=null,activeMs=0,workMs=0,samples=0
  function interrupt(){
    last=null
    span=work=peak=ticks=highMs=coolMs=0
  }
  function sample(start,end,rate){
    if(last!=null&&start-last>=600)interrupt()
    const elapsed=end-(last??start),cost=end-start
    last=end
    activeMs+=elapsed
    workMs+=cost
    samples++
    span+=elapsed
    work+=cost
    peak=Math.max(peak,cost)
    ticks++
    // A single blocking call cannot establish a trend. A source hold
    // between callbacks is time, not work. Never infer load from fps alone.
    if(span<1000||ticks<3)return false
    windows++
    duty=work/span
    projected=work*(rates[level-1]??hz)/(ticks*1000)
    highMs=duty>=busyRatio&&work>=2*peak?highMs+span:0
    coolMs=level&&Math.max(duty,projected)<=recoveryRatio?coolMs+span:0
    span=work=peak=ticks=0
    if(highMs>=afterMs){
      // The legacy adaptive pacer may already be slower. A new load
      // ceiling must be strictly below the rate actually being serviced.
      const next=rates.findIndex(n=>n<rate)
      if(next<0){highMs=0;return false}
      level=next
      downs++
    }else if(coolMs>=recoveryMs){
      level--
      ups++
    }else return false
    highMs=coolMs=0
    return true
  }
  return {settings,sample,interrupt,get hz(){return rates[level]},
    stats:()=>({rates,level,capHz:rates[level],downs,ups,windows,highMs,coolMs,duty,projected,
      samples,activeMs,workMs})}
}

// Host events are supplied explicitly. Partial recovery and unknown readings
// leave the last thermal decision intact. Never interpret raw temperatures.
function thermalLimit(input){
  let value=input
  if(value&&typeof value==='object'){
    try{value=value.androidStatus??value.state??value.status}catch{return}
  }
  if(Number.isInteger(value)&&value>=0&&value<=6)
    return value===2?undefined:value>=3
  if(typeof value!=='string')return
  switch(value.toLowerCase()){
    case 'critical':case 'serious':case 'severe':case 'hot':case 'emergency':case 'shutdown':return true
    case 'normal':case 'nominal':case 'fair':case 'light':case 'none':return false
  }
}

// Legacy actors need only setLowPower(boolean). The three owners cannot
// release one another's holds. Nothing subscribes until the adapter mounts.
function createPowerHints(apply){
  const flags={manual:false,host:false,thermal:false}
  let limited=false
  function set(key,value){
    if(typeof value!=='boolean'||flags[key]===value)return
    flags[key]=value
    const active=flags.manual||flags.host||flags.thermal
    if(limited!==active){
      limited=active
      apply(active)
    }
  }
  return {setLowPower:value=>set('manual',!!value),
    onLowPower:value=>set('host',value),
    onThermal:value=>set('thermal',thermalLimit(value)),
    stats:()=>({...flags})}
}

// Optional onLowPower adapter for Ink/Web BatteryManager. No polling,
// global navigator access or implicit battery policy on an ordinary mount.
function batteryPower(source,{enter=.15,exit=.25,onError}={}){
  if(!Number.isFinite(enter)||!Number.isFinite(exit)||enter<0||enter>=exit||exit>1||
     (onError!=null&&typeof onError!=='function'))throw RangeError('Invalid battery policy')
  return listener=>{
    let battery,held=false
    function changed(){
      if(!battery||!listener)return
      let level,charging
      try{level=battery.level;charging=battery.charging}catch(e){failed(e);return}
      if(!Number.isFinite(level)||level<0||level>1||typeof charging!=='boolean')return
      const next=!charging&&(held?level<exit:level<=enter)
      if(next===held)return
      held=next
      listener(held)
    }
    function detach(){
      listener=null
      for(const key of ['levelchange','chargingchange'])
        try{battery?.removeEventListener(key,changed)}catch{}
      battery=null
    }
    function failed(error){
      if(!listener)return
      detach()
      try{onError?.(error)}catch{}
    }
    try{
      Promise.resolve(source.getBattery()).then(manager=>{
        if(!listener)return
        if(typeof manager?.removeEventListener!=='function')throw TypeError('Battery events unavailable')
        battery=manager
        manager.addEventListener('levelchange',changed)
        manager.addEventListener('chargingchange',changed)
        changed()
      }).catch(failed)
    }catch(e){failed(e)}
    return detach
  }
}

// Construct the host closure outside the owner/host scope. The gate is
// private to the slot. Once empty even an archived wake has no path back
// to a hidden page that the host destroys without calling unload.
function loopWake(gate){
  function wake(){
    if(gate.job!==wake)return
    if(!gate.ready){gate.early=true;return}
    // Snapshot before reentry. The host can overwrite wake.at but not
    // the private deadline, payload or generation.
    const {fn,at,token}=gate
    gate.job=gate.fn=null
    gate.at=gate.token=gate.id=undefined
    gate.ready=false
    if(token===undefined)fn()
    else fn(at,token)
  }
  return wake
}

// Shared by timer-driven, display-driven and mixed loops. Cancellation can
// synchronously replace a loop, even before the retiring handle is returned.
function createLoopJobs(host,owner,display=null){
  function slot(request,drop,pair){
    let active
    // Some hosts retain callbacks separately from object handles or add
    // annotations of their own. Keep readiness and the handle in the slot.
    const gate={job:null,fn:null,at:undefined,token:undefined,id:undefined,ready:false,early:false}
    function retire(id,prior){
      // A hot cancel hook owns the same request, never a different queue.
      const now=pair?.()
      if(!gate.ready||gate.id!==id&&!Object.is(gate.id,id)){
        try{
          if(prior)(now?.request===prior.request?now:prior).stop.call(host,id)
          else host[drop](id)
        }catch{}
      }
    }
    function cancel(){
      const {ready,id}=gate,prior=active
      active=null
      gate.job=gate.fn=null
      gate.at=gate.token=gate.id=undefined
      gate.ready=gate.early=false
      if(ready)retire(id,prior)
    }
    function queue(fn,delay,at,token=undefined){
      if(gate.job)return
      const wake=gate.job=loopWake(gate)
      gate.fn=fn
      gate.at=at
      gate.token=token
      try{
        const ops=pair?.()
        if(gate.job!==wake)return
        if(pair&&!ops){cancel();return}
        active=ops
        const id=ops?ops.request.call(host,wake):delay===undefined?host[request](wake):host[request](wake,delay)
        if(gate.job!==wake){retire(id,ops);return}
        gate.id=id
        gate.ready=true
        if(gate.early)throw Error('Synchronous '+request+' delivery')
      }catch(error){
        if(gate.job!==wake)return
        cancel()
        throw error
      }
    }
    return {queue,cancel,get job(){return gate.job},get at(){return gate.at}}
  }
  const timer=slot('setTimeout','clearTimeout')
  const raf=slot('requestAnimationFrame','cancelAnimationFrame',display)
  return {timer,raf,cancel(token){
    timer.cancel()
    if(token!==owner())return false
    raf.cancel()
    return token===owner()
  }}
}

// Record before invoking the host. Once a fatal event commits it belongs to
// the old owner even if cleanup synchronously starts a new one. A nonfatal
// observer may itself encounter a fatal. Never recurse on observer errors.
function createLoopFaults(onError,stop){
  let reporting=false,notifyingFatal=false
  const state={
    errors:0,lastError:null,lastErrorPhase:null,failures:0,stoppedByError:false,
    restart(){state.stoppedByError=false;state.failures=0},
    dispose(){onError=null},
    report(error,phase,frame,foreground=false,fatal=false){
      const consecutive=foreground?++state.failures:0
      fatal=fatal||consecutive>=3
      const notify=onError
      state.errors++
      state.lastError=error
      state.lastErrorPhase=phase
      if(fatal){
        state.stoppedByError=true
        stop()
      }
      if(!notify||reporting&&(!fatal||notifyingFatal))return
      const nested=reporting
      reporting=true
      notifyingFatal=fatal
      try{notify(error,{phase,frame,consecutive,fatal})}catch{}finally{
        reporting=nested
        notifyingFatal=false
      }
    }
  }
  return state
}

// Reading time never calls a reset hook. The loop consumes a rollback at
// the next safe transition. A clock may re-enter the host before returning.
function createLoopClock(host,owner){
  let last=null,correction=0
  function now(){
    const token=owner(),raw=host.now()
    if(token!==owner())return (last??raw)+correction
    if(!Number.isFinite(raw))throw RangeError('Invalid playback clock')
    if(last!=null&&raw<last){
      correction+=last-raw
      now.rolledBack=true
    }
    last=raw
    return raw+correction
  }
  now.rolledBack=false
  now.last=()=>(last??0)+correction
  return now
}

// Diagnostics are optional even on a failing host. A malformed observer
// must never turn a successful upload into a retry or take over the loop.
function loopTrace(observer){
  if(!observer)return null
  return {
    now(){try{return observer.now()}catch{return NaN}},
    span(name,start,end){try{observer.span(name,start,end)}catch{}},
    submit(at,key,hit){try{observer.submit(at,key,hit)}catch{}},
    dispose(){observer=null}
  }
}

// Optional (default off): space frame starts at least cost/limit apart, so
// paint, submit and page callback use at most `limit` of the time. Motion time
// is untouched. A long wait may hold an RG at ~30 Hz. Fast attack, slow decay.
function createDutyLimit(limit){
  if(limit==null||limit===false)return null
  if(typeof limit!=='number'||!(limit>=.2&&limit<=1))throw RangeError('dutyLimit must be between 0.2 and 1')
  let smooth=0,held=0
  return {
    limit,
    observe(cost){
      if(!Number.isFinite(cost)||cost<0)return
      smooth=cost>=smooth?cost:smooth*.75+cost*.25
    },
    spacing(){return smooth/limit},
    hold(){held++},
    reset(){smooth=0},
    stats(){return {limit,costMs:smooth,spacingMs:smooth/limit,held}}
  }
}



// A target inside a source cell tolerates timer jitter around its edge.
// At 40 Hz a 30/32 Hz source needs one additional display opportunity
// every 3/4 cells. A static camera still submits each distinct pose once.
function sourceDeadline(frame,hz,phaseMs,moving,repeat,clocked){
  const fps=frame.clip.fps
  if(frame.from)return
  if(phaseMs&&hz===40&&(fps===30||fps===32)&&(moving||clocked)){
    const cell=1000/fps
    const index=Math.floor(frame.timeMs/cell+1e-6)
    const half=(index+.5)*cell+phaseMs-frame.timeMs
    if(index%(fps===30?3:4)===0&&half>0)return half
    return frame.nextRowMs+phaseMs
  }
  if(phaseMs&&hz===fps&&(hz===30||hz===40))return frame.nextRowMs+phaseMs
  if(!moving&&(fps<=hz||(repeat&&!clocked)))return frame.nextRowMs+
    (hz===40&&(fps===30||fps===32)?phaseMs:0)
}

// A timeout owns the deadline. A display pulse may rescue it but must
// relinquish the timeout before drawing. A broken observer is optional.
function createDeadlineJobs(host,owner,clock,period,run,report,trace){
  const ask='requestAnimationFrame',drop='cancelAnimationFrame'
  // Accessors may be single-use. Keep ordinary methods live independently.
  function endpoint(name){
    let obj=host,desc
    while(obj&&!(desc=Object.getOwnPropertyDescriptor(obj,name)))obj=Object.getPrototypeOf(obj)
    if(desc&&'value' in desc)return ()=>host[name]
    const fn=host[name]
    return ()=>fn
  }
  let start,end,last
  function displayPair(){
    try{
      const request=(start||(start=endpoint(ask)))()
      if(typeof request!=='function')return
      const stop=(end||(end=endpoint(drop)))()
      if(typeof stop!=='function')return
      if(last?.request!==request||last.stop!==stop)last={request,stop}
      return last
    }catch{}
  }
  let watch=!!displayPair()
  const {timer,raf,cancel}=createLoopJobs(host,owner,displayPair)
  function pulse(){
    const job=timer.job,at=timer.at
    if(!job)return false
    const token=owner()
    try{
      if((clock()<at&&!clock.rolledBack)||job!==timer.job)return false
      timer.cancel()
      if(token!==owner())return false
      run(false,at,true)
      return true
    }catch(e){report(e,'pulse',null,token,false,true);return false}
  }
  function display(){
    if(!pulse())observe()
  }
  function timedDisplay(now,token){
    trace.span('displayWait',now)
    if(token===owner())display()
  }
  function observe(){
    if(!watch||!timer.job)return
    const token=owner()
    try{
      const now=clock()
      if(token!==owner()||!timer.job)return
      if(raf.job){
        if(now-raf.at<Math.max(100,period()*2))return
        raf.cancel()
        if(token!==owner()||!timer.job)return
      }
      if(trace)raf.queue(timedDisplay,undefined,now,token)
      else raf.queue(display,undefined,now)
    }catch(e){
      if(token!==owner())return
      watch=false
      report(e,ask,null,token)
    }
  }
  function fire(at,token){
    try{
      // Some hosts truncate fractional delays.
      const now=clock()
      if(token!==owner())return
      if(now<at&&!clock.rolledBack){schedule(at);return}
      run(false,at)
    }catch(e){report(e,'timer',null,token,false,true)}
  }
  function schedule(at){
    const token=owner()
    try{
      const start=clock(),delay=Math.max(1,Math.ceil(at-start))
      if(token!==owner())return
      timer.queue(fire,delay,at,token)
      trace?.span('schedule',start)
    }catch(e){
      report(e,'setTimeout',null,token,false,true)
      return
    }
    if(token===owner())observe()
  }
  return {pulse,schedule,cancel,get due(){return timer.job&&timer.at}}
}

// Playback deadlines, ownership and failure rules are in docs/HOST-COMPATIBILITY.md.






function nonnegative(ms){
  if(!Number.isFinite(ms)||ms<0)throw RangeError('Invalid playback time')
  return ms
}

function sampleClip(clip,timeMs,ended=false,elapsedMs,segment,serial,segmentMs,nextSegmentMs){
  const {count,fps,loop=true}=clip
  // Match Misa360.sample at floating point frame boundaries.
  const pos=timeMs*fps/1000
  // A one-shot ending exactly at a cycle boundary holds its final row.
  const step=ended?Math.max(0,Math.ceil(pos-1e-6)-1):Math.floor(pos+1e-6)
  const row=loop?step%count:Math.min(count-1,step)
  const phase=loop?pos/count%1:Math.min(1,pos/count)
  const poseKey=clip.poseKey?.(row)
  const nextRowMs=!loop&&row===count-1?Infinity:(step+1-pos)*1000/fps
  // One fresh, fully shaped frame. Callbacks may retain it indefinitely.
  // A transition source still exposes just its original six fields.
  if(elapsedMs===undefined)return {clip,timeMs,row,phase,poseKey,nextRowMs}
  return {clip,timeMs,row,phase,poseKey,nextRowMs,elapsedMs,segment,serial,
    segmentMs,ended,nextSegmentMs,weight:1,from:null}
}

// Time in a segment and time on its source track are separate. A short
// cycle may repeat several times inside one segment. Seeking is O(log n)
// even when multiple whole segments were missed.
function createTimeline(source,{repeat,offsetMs=0,from=null,blendMs=0}={}){
  const clips=Array.isArray(source)?source.slice():[source]
  if(!clips.length)throw RangeError('Empty timeline')
  if(repeat!==undefined&&typeof repeat!=='boolean')throw RangeError('Invalid repeat')
  // Generic unkeyed clips can still blend using the previous clip and row.
  if(from!=null&&(typeof from!=='object'||!from.clip||!Number.isInteger(from.row)||
     from.row<0||!Number.isSafeInteger(from.clip.count)||from.row>=from.clip.count))
    throw RangeError('Invalid transition source')
  const ends=[]
  let durationMs=0
  nonnegative(offsetMs)
  nonnegative(blendMs)
  for(const clip of clips){
    if(!clip||!Number.isSafeInteger(clip.count)||clip.count<1||
       !Number.isFinite(clip.fps)||clip.fps<=0||clip.fps>1000||
       (clip.loop!==undefined&&typeof clip.loop!=='boolean')||
       (clip.poseKey!=null&&typeof clip.poseKey!=='function'))throw RangeError('Invalid clip')
    const span=clip.durationMs??clip.count*1000/clip.fps
    nonnegative(clip.offsetMs??0)
    if(!Number.isFinite(span)||span<=0||nonnegative(clip.blendMs??0)>span||
       !Number.isFinite(durationMs+span))throw RangeError('Invalid segment')
    durationMs+=span
    ends.push(durationMs)
  }
  if(blendMs>ends[0])throw RangeError('Transition longer than first segment')
  const cycles=repeat??(clips.length>1||clips[0].loop!==false)
  function sample(elapsedMs){
    nonnegative(elapsedMs)
    const ended=!cycles&&elapsedMs>=durationMs
    const local=cycles?elapsedMs%durationMs:Math.min(elapsedMs,durationMs)
    let lo=0,hi=clips.length-1
    while(lo<hi){
      const mid=(lo+hi)>>1
      if(local<ends[mid])hi=mid
      else lo=mid+1
    }
    const clip=clips[lo],segmentMs=local-(ends[lo-1]||0)
    const first=!lo&&elapsedMs<durationMs
    const frame=sampleClip(clip,(lo?0:offsetMs)+(clip.offsetMs??0)+segmentMs,ended,
      ended?durationMs:elapsedMs,lo,cycles?Math.floor(elapsedMs/durationMs)*clips.length+lo:lo,
      segmentMs,ends[lo]-local)
    const fade=first?blendMs:clip.blendMs??0
    if(segmentMs<fade&&!ended){
      if(first&&from)frame.from=from
      else if(!first){
        const prev=(lo||clips.length)-1
        const span=ends[prev]-(ends[prev-1]||0)
        frame.from=sampleClip(clips[prev],(prev?0:offsetMs)+(clips[prev].offsetMs??0)+span+segmentMs)
      }
      if(frame.from){
        const t=segmentMs/fade
        frame.weight=t*t*(3-2*t)
      }
    }
    return frame
  }
  return {durationMs,sample,repeat:cycles,boundaries:Object.freeze(ends)}
}

function playbackHost(){
  const lexical=fn=>typeof fn==='function'?arg=>fn(arg):null
  return {now:()=>performance.now(),
    setTimeout:(fn,ms)=>setTimeout(fn,ms),clearTimeout:id=>clearTimeout(id),
    get requestAnimationFrame(){return lexical(requestAnimationFrame)},
    get cancelAnimationFrame(){return lexical(cancelAnimationFrame)}}
}

// A timer or a display pulse may advance playback. Neither owns motion time.
function createPlayback({host=playbackHost(),profile={},adaptive=profile.adaptive??false,
                                hz=profile.hz??(adaptive?40:44),draw,metrics,trace:observer,onSubmit,onEnd,onHold,
                                continuous=false,phaseMs=profile.phaseMs??(adaptive?7:0),
                                warm,warmMs=profile.warmMs??4,onReset,onError,
                                onDemand=profile.onDemand??false,lowPowerHz=profile.lowPowerHz??Math.min(15,hz),
                                sustainedLoad=profile.sustainedLoad??false,
                                performance:policy=profile.performance??false,
                                dutyLimit=profile.dutyLimit??null,turnHz=profile.turnHz??null}={}){
  if(!Number.isFinite(hz)||hz<1||hz>240||typeof draw!=='function'||
     (adaptive&&hz!==40&&hz!==30)||!Number.isFinite(phaseMs)||phaseMs<0||phaseMs>=12.5||
     !Number.isFinite(warmMs)||warmMs<0||
     typeof onDemand!=='boolean'||typeof profile!=='object'||Array.isArray(profile)||
     !Number.isFinite(lowPowerHz)||lowPowerHz<1||lowPowerHz>hz||
     [warm,onSubmit,onEnd,onHold,onReset,onError].some(fn=>fn!=null&&typeof fn!=='function')||
     turnHz!=null&&!(turnHz>=10&&turnHz<=hz)||
     !['now','setTimeout','clearTimeout'].every(k=>typeof host[k]==='function'))
    throw RangeError('Invalid playback host, draw or rate')
  const pacer=adaptive?new FramePacer({rates:hz===40?[40,30,15]:[30,15,10],recoveryMs:1800}):null
  const forecast=pacer&&warm&&warmMs?Object.create(FramePacer.prototype):null
  const duty=createDutyLimit(dutyLimit)
  const load=createLoadBudget(sustainedLoad,hz)
  const budget=createPerformanceBudget(policy,hz,lowPowerHz)
  const settings=Object.freeze({adaptive,hz,phaseMs,warmMs,onDemand,lowPowerHz,
    ...(budget&&{performance:budget.settings}),
    ...(duty&&{dutyLimit}),...(turnHz&&{turnHz}),
    ...(load&&{sustainedLoad:load.settings})})
  const tracked=Object.isFrozen(profile)&&profile.width===480&&profile.height===352&&
    typeof profile.character==='string'
  let downs=0,powerDowns=0
  let rate=hz,period=1000/hz,warmBlocked=false,lastEnd=null,missMs=0
  let resetting=false,redraw=false,sending
  let timeline=null,visible=true,paused=false,dead=false,finished=false,retry=false
  let pending=0,rev=0,base=null,held=0,previous=null,lastDraw=null
  let lowPower=false,powerHint=false,capped=false,limitedRate=lowPowerHz,idle=false,single=false,priorMs=0
  let lastStart=null,powerStart=0,powerTick=0,powerDue=-Infinity,dirty=false
  let lastCommit=null,returns=null,oldest=0
  let draws=0,submissions=0,unchanged=0,skipped=0,lookups=0,hits=0,warms=0,lastDrawMs=null,turnFrames=0

  // Each run captures its id before entering host code. A new revision
  // retires that run even when a host reuses the same numeric handle.
  const owner=()=>rev
  const clock=createLoopClock(host,owner)
  const trace=loopTrace(observer)
  const jobs=createDeadlineJobs(host,owner,clock,()=>period,run,report,trace)
  const {schedule,pulse}=jobs
  const faults=createLoopFaults(onError,()=>{
    load?.interrupt()
    held=elapsed(clock.last())
    base=null
    pending++
    cancel()
  })
  function elapsed(now){
    return base==null?held:Math.max(0,now-base)
  }
  function cancel(){return jobs.cancel(++rev)}
  function report(error,phase,frame,id,foreground=false,fatal=false){
    if(dead||id!==rev)return
    budget?.interrupt()
    faults.report(error,phase,frame,foreground,fatal)
  }
  function resetRate(){
    pacer?.reset()
    duty?.reset()
    if(tracked&&capped&&limitedRate<rate){downs++;if(powerHint)powerDowns++}
    rate=capped?limitedRate:hz
    period=1000/rate
  }
  function charge(end){
    returns[oldest]=end
    oldest=(oldest+1)%returns.length
  }
  function powerAt(){
    return Math.max(powerDue,returns[oldest]+1000)
  }
  function repaintAt(now){
    const step=Math.max(1000/(lastDraw?.hz||rate),duty?.spacing()||0)
    return Math.max(now,lastStart+step,capped?powerAt():0)
  }
  function powerChanged(){
    const hard=powerHint||!!load?.limited
    const ceiling=budget?.hz??hz
    const active=hard||ceiling<hz
    const target=hard?Math.min(rate,lowPowerHz):ceiling
    lowPower=hard||active&&target<=lowPowerHz
    if(capped===active&&(!active||limitedRate===target))return
    if(active)limitedRate=target
    capped=active
    resetRate()
    returns=capped?new Float64Array(Math.ceil(rate)).fill(-Infinity):null
    oldest=0
    if(capped&&lastCommit!=null)charge(lastCommit)
    if(capped&&lastStart!=null){
      powerStart=lastStart
      powerTick=1
      powerDue=powerStart+period
    }
  }
  function account(start,end,submitted,failed){
    const changed=load?.sample(start,end,submitted,powerHint)
    if(budget){
      if(changed||powerHint||load?.limited||failed||clock.rolledBack)budget.interrupt()
      else if(budget.sample(start,end,rate)){
        powerChanged()
        return true
      }
    }
    if(changed)powerChanged()
    return changed
  }
  function interrupt(){
    load?.interrupt()
    budget?.interrupt()
  }
  function reset(interrupted=clock.rolledBack){
    // play() can consume a clock rollback before the next run().
    if(interrupted)interrupt()
    resetRate()
    idle=warmBlocked=clock.rolledBack=false
    missMs=0
    lastEnd=null
    // Commit the new timeline and cancellation token before notifying.
    // A reset hook may synchronously hide, switch clips or dispose.
    const id=rev
    if(onReset&&!resetting){
      resetting=true
      try{onReset()}catch(e){report(e,'onReset',null,id)}finally{resetting=false}
    }
    return id===rev
  }
  function finishFrame(frame,id,now,sent,errors,sleep){
    if(load||budget){
      const end=clock()
      if(id!==rev)return
      account(now,end,submissions!==sent,faults.errors!==errors)
    }
    // Only static, looping single-pose scenes can sleep until invalidated.
    if(sleep){
      interrupt()
      idle=true
      cancel()
      return
    }
    finished=true
    held=timeline.durationMs
    base=null
    if(cancel()){
      const endId=rev
      try{onEnd?.(frame)}catch(e){report(e,'onEnd',frame,endId)}
      // A deferred command in the terminal submission owns one repaint
      // of the frozen clock. A cut, hide or disposal from onEnd wins.
      if(redraw&&rev===endId)schedule(repaintAt(now))
    }
    // A synchronous play() from cancellation or onEnd is a cut, not
    // downtime. Only an actual stop ends the current load window.
    if(finished)interrupt()
    return
  }
  function keepsDeadline(frame,next,now,cost,position,fps,serial){
    // Only the read-only rate table is shared. The live pacer must still
    // sample once, after warming, with the actual cost of this tick.
    const target=Object.assign(forecast,pacer).sample(now,cost,position,fps,true,serial)
    return target===rate||target>=30&&sourceTarget(frame,target,false,false,now+1000/target)===next
  }
  function speculate(id,next,frame,result,near,now,position,fps,serial){
    try{
      if(near===undefined)near=!result.distance
      if(id!==rev||!near||result.warmed||id!==rev)return
    }catch(e){
      if(id===rev){
        warmBlocked=true
        report(e,'warm',frame,id)
      }
      return
    }
    const begin=clock()
    if(id!==rev)return
    if(begin+warmMs+6<=next){
      let candidate
      try{
        // A tier change may replace this deadline. Check both ends of the
        // warm budget: more work can trigger a drop or prevent recovery.
        if(forecast&&(!keepsDeadline(frame,next,now,begin-now+warmMs,position,fps,serial)||
           rate<hz&&!keepsDeadline(frame,next,now,begin-now,position,fps,serial)))return
        if(id!==rev||capped)return
        candidate=timeline.sample(next-base)
        if(id!==rev)return
        if(!candidate.from&&!candidate.ended){
          const stop=begin+warmMs
          warms++
          const job=warm(candidate,stop)
          if(job?.then){
            Promise.resolve(job).catch(()=>{})
            throw TypeError('Warm must be synchronous')
          }
          if(id!==rev)return
          const end=clock()
          if(id!==rev)return
          trace?.span('warm',begin,end)
          if(end>stop)warmBlocked=true
        }
      }catch(e){
        if(id!==rev)return
        warmBlocked=true
        trace?.span('warm',begin)
        report(e,'warm',candidate,id)
        if(id!==rev)return
      }
    }
  }
  function deadline(frame,now,origin,rescued,moving,repeat){
    if(capped){
      const at=powerAt()
      if(budget&&!powerHint&&!load?.limited&&base!=null&&!retry&&!moving&&!frame.from&&frame.clip.fps<rate)
        return Math.max(at,base+frame.elapsedMs+Math.min(frame.nextRowMs,frame.nextSegmentMs))
      return at
    }
    const next=rescued&&now-origin<period*3?origin+period:Math.max(now-period*.45,origin)+period
    return sourceTarget(frame,rate,moving,repeat,next)
  }
  function sourceTarget(frame,target,moving,repeat,next){
    if(base!=null&&!retry){
      const start=base+frame.elapsedMs
      const wait=sourceDeadline(frame,target,phaseMs,moving,repeat,!!pacer)
      if(wait!=null)next=start+wait
      const noCut=single&&timeline.repeat&&!frame.clip.blendMs&&onDemand&&frame.clip.count===1
      if(!noCut)next=Math.min(next,start+frame.nextSegmentMs)
    }
    return next
  }
  function run(force,due,rescued=false,restore=false){
    if(!timeline||dead||!visible||faults.stoppedByError)return
    const id=rev,now=clock()
    if(id!==rev)return
    if(due!=null&&now>=due)trace?.span('wake',due,now)
    if(id!==rev)return
    if(clock.rolledBack||(lastEnd!=null&&now-lastEnd>=600)){
      if(!reset(true))return
      force=true
      due=now
    }
    if(capped){
      const available=powerAt()
      if(now<available&&!paused&&!finished&&!restore){
        if(force)dirty=true
        if(base==null)base=now-held
        schedule(available)
        return
      }
      if(now<powerDue||now>=powerDue+1){
        powerStart=now
        powerTick=0
      }
      powerDue=powerStart+(++powerTick)*1000/rate
    }
    if(dirty)force=true
    dirty=false
    lastStart=lastEnd=now
    const sent=submissions,errors=faults.errors
    let frame,moving,repeat,result,hit,near,drawStart,end=now,origin=due??now,phase='sample'
    try{
      frame=timeline.sample(elapsed(now))
      if(id!==rev)return
      frame.hz=rate
      phase='continuous'
      moving=typeof continuous==='function'?continuous(frame):continuous
      if(id!==rev)return
      // Optional turn cap: a moving view (e.g. a yaw turn) runs at turnHz.
      if(turnHz&&moving&&!capped&&turnHz<rate)frame.hz=turnHz
      // A cut may change the camera while retaining the same pose.
      repeat=!redraw&&!retry&&!frame.from&&!moving&&lastDraw?.segment===frame.segment&&
        samePose(previous,frame.poseKey)
      if(force||!repeat){
        phase='draw'
        // Consume the request before calling out. A new one from draw,
        // metrics or onSubmit belongs to the next tick, even on a hold.
        redraw=false
        if(trace){
          drawStart=trace.now()
          trace.span('sample',now,drawStart)
          if(id!==rev)return
        }
        draws++
        result=draw(frame)
        const then=id===rev&&result?.then
        if(id!==rev){
          try{Promise.prototype.then.call(result,null,()=>{})}catch{}
          return
        }
        if(then){
          if(typeof then==='function'){
            // Binding the intrinsic avoids probing a callable proxy's length and name.
            const invoke=Function.prototype.call.bind(then,result)
            Promise.resolve({then:invoke}).catch(()=>{})
          }
          throw TypeError('Prepare asynchronously before draw')
        }
        end=clock()
        if(id!==rev)return
        trace?.span('draw',drawStart,end)
        if(id!==rev)return
        // Accessors can replace this run. Commit only a complete result.
        hit=result?.hit
        if(id!==rev)return
        if(result!==false){
          let key=result?.poseKey
          if(id!==rev)return
          if(key==null){
            key=frame.from?null:result===frame?key:frame.poseKey
            if(id!==rev)return
          }
          const same=result?.unchanged===true
          if(id!==rev)return
          lastDrawMs=end-now
          if(typeof hit==='boolean'){
            lookups++
            if(hit)hits++
            else missMs=end-now
          }
          retry=false
          if(base==null&&!paused&&!finished){base=end-held;origin=end}
          previous=key
          lastDraw=frame
          // unchanged confirms the correct pixels are already on screen.
          // It advances the clock without inventing a submission or present.
          if(same)unchanged++
          else{
            submissions++
            lastCommit=end
            if(capped)charge(end)
            trace?.submit(end,key,hit)
            if(id!==rev)return
            phase='metrics.submit'
            metrics?.submit(end,key,{hit,costMs:end-now})
            if(id!==rev)return
            phase='onSubmit'
            if(onSubmit){
              // A failed distance read also rules out speculative work.
              near=false
              const distance=result?.distance
              if(id!==rev)return
              near=!distance
              sending=rev
              try{onSubmit(frame,{at:end,hit,distance,poseKey:key,costMs:end-now})}
              finally{sending=null}
              if(id!==rev)return
            }
            if(metrics||onSubmit)trace?.span('callback',end)
            if(id!==rev)return
          }
          faults.failures=0
        }else{
          lastDrawMs=end-now
          retry=true
        }
      }else{
        skipped++
        // A repeated source pose can carry new events. This notification
        // never runs for a draw (including unchanged), a retry or warm-up.
        if(onHold){
          const heldAt=trace?.now()
          if(id!==rev)return
          try{
            const job=onHold(frame)
            if(job?.then){
              Promise.resolve(job).catch(()=>{})
              throw TypeError('Hold must be synchronous')
            }
          }catch(e){report(e,'onHold',frame,id)}
          trace?.span('callback',heldAt)
          if(id!==rev)return
        }
      }
    }catch(e){
      if(id!==rev)return
      const committed=phase==='metrics.submit'||phase==='onSubmit'
      if(committed)trace?.span('callback',end)
      else if(phase==='draw')trace?.span('draw',drawStart)
      if(id!==rev)return
      retry=!committed
      report(e,phase,frame,id,true)
      if(id!==rev)return
      if(!committed){
        if(!paused&&!finished){
          const retryAt=clock()+period
          if(id===rev)schedule(retryAt)
        }
        return
      }
    }
    if(paused||finished){
      if(redraw)schedule(repaintAt(now))
      else if(due!=null)cancel()
      return
    }
    const sleep=onDemand&&single&&timeline.repeat&&!retry&&!redraw&&!frame.from&&!moving&&frame.clip.count===1
    if((frame.ended&&!retry)||sleep)
      return finishFrame(frame,id,now,sent,errors,sleep)
    let next=deadline(frame,now,origin,rescued,moving,repeat)
    const turning=turnHz&&moving&&!capped&&!retry&&turnHz<rate
    // A capped turn is no stall: keep the level, forget the gap.
    if(turning&&pacer){const l=pacer.level;pacer.reset();pacer.level=l}
    const pacing=pacer&&!capped&&!retry&&!turning&&(!force||pacer.last==null)
    let position,fps,serial
    if(pacing){
      const {clip,row}=frame
      const still=frame.from||clip.count===1||(clip.loop===false&&row===clip.count-1)
      position=still?undefined:row
      fps=clip.fps
      serial=frame.serial
      if(id!==rev)return
    }
    if(!force&&!capped&&warm&&warmMs&&missMs<=warmMs&&!warmBlocked&&!moving&&!frame.from&&rate>=30&&
       hit&&end-now<10){
      speculate(id,next,frame,result,near,now,position,fps,serial)
      if(id!==rev)return
    }
    if(pacing&&!capped){
      const spent=clock()-now
      if(id!==rev)return
      const target=pacer.sample(now,spent,position,fps,true,serial)
      if(target!==rate){
        if(tracked&&target<rate)downs++
        rate=target
        period=1000/rate
        origin=now
        next=deadline(frame,now,origin,rescued,moving,repeat)
      }
    }
    // A long foreground draw is real workload. Only idle time between
    // callbacks is a suspension, never charge it to the next sample.
    const complete=clock()
    if(id!==rev)return
    lastEnd=complete
    if((load||budget)&&account(now,lastEnd,submissions!==sent,retry||faults.errors!==errors)){
      origin=now
      next=deadline(frame,now,origin,rescued,moving,repeat)
    }
    if(redraw)next=Math.min(next,now+period)
    if(turning){
      const tp=1000/turnHz,at=Math.max(now-tp*.45,origin)+tp
      if(at>next)next=at
      turnFrames++
    }
    if(duty&&!retry){
      // The whole turn counts: sample, draw, upload, submit and the page callback.
      duty.observe(lastEnd-now)
      const spaced=now+duty.spacing()
      if(spaced>next){next=spaced;duty.hold()}
    }
    schedule(Math.max(lastEnd+1,next))
  }
  function play(source,options={},commit,valid){
    if(dead)return
    const owner=rev,now=clock(),inputAt=options.inputAt??now
    if(owner!==rev)return
    if(!Number.isFinite(inputAt)||inputAt>now)throw RangeError('Invalid input time')
    // Cut from the actual last submission, including interrupted fades.
    const from=lastDraw&&{clip:lastDraw.clip,row:lastDraw.row,timeMs:lastDraw.timeMs,
      phase:lastDraw.phase,poseKey:previous,mixed:!!lastDraw.from}
    const resume=options.preserveTime&&timeline
    const settings={repeat:options.repeat??resume?.repeat,offsetMs:options.offsetMs,
      blendMs:options.blendMs,from}
    let next=createTimeline(source,settings)
    if(resume&&(resume.repeat!==next.repeat||resume.boundaries.length!==next.boundaries.length||
       resume.boundaries.some((end,i)=>end!==next.boundaries[i])))throw RangeError('Timeline boundaries changed')
    if(options.matchPhase&&timeline){
      const id=rev,first=Array.isArray(source)?source[0]:source
      const last=timeline.sample(elapsed(now))
      if(id!==rev)return
      settings.offsetMs=last.phase*first.count*1000/first.fps
      next=createTimeline(source,settings)
    }
    if(owner!==rev)return
    const start=options.startMs
    if(start!==undefined&&(options.preserveTime||!Number.isFinite(start)||start<0||start>=next.durationMs))
      throw RangeError('Invalid playback start')
    if(owner!==rev)return
    // A checkpoint starts inside the same timeline, without rebasing the
    // source clips or counting the old session in this run's statistics.
    const previousMs=elapsed(now),at=resume?previousMs:start??0
    pending++
    if(!cancel())return
    // Clearing a host timer can start another async selection without
    // replacing this timeline yet. Retain and rearm the old clock in that
    // case. Only the owner of both the request and the loop can publish.
    if(typeof valid==='function'){
      const id=rev,accepted=valid()
      if(id!==rev)return
      if(!accepted){run(false);return}
    }
    priorMs+=previousMs-at
    timeline=next
    single=next.boundaries.length===1
    previous=base=lastDraw=null
    held=at
    if(resume&&visible&&!paused)base=now-at
    finished=retry=false
    faults.restart()
    // An adapter can publish selection-specific state only once cancellation
    // of the previous handles has completed, and before the first reset/draw.
    if(typeof commit==='function'){
      const id=rev
      commit()
      if(id!==rev)return
    }
    if(!reset())return
    const id=rev
    try{metrics?.input(inputAt)}catch(e){report(e,'metrics.input',null,id)}
    if(id===rev)run(true)
  }
  async function prepare(load,options={}){
    if(dead||!visible)return false
    const owner=pending,start=clock(),timeout=options.timeoutMs??Infinity
    if(owner!==pending)return false
    if(timeout!==Infinity)nonnegative(timeout)
    const ticket=++pending,inputAt=options.inputAt??start
    // Clock reads and option getters can synchronously replace the timeline.
    const stale=()=>ticket!==pending||options.signal?.aborted||clock()-start>=timeout||
      !!(options.preserveTime&&(finished||paused))||ticket!==pending
    if(stale())return false
    let clip
    try{clip=await load(stale)}catch(e){if(stale())return false;throw e}
    if(stale())return false
    const settings={...options,inputAt}
    if(ticket!==pending)return false
    let committed=false
    play(clip,settings,()=>{committed=true})
    return committed
  }
  function freeze(){
    interrupt()
    const id=rev
    let now
    try{now=clock()}catch(e){
      now=clock.last()
      report(e,'clock',null,id)
    }
    if(id!==rev)return false
    held=elapsed(now)
    base=null
    return cancel()&&reset()
  }
  function restart(resuming=true,restore=false){
    // Sample before consuming the reset. A time origin may have changed
    // while hidden, or since the last tick before an invalidation.
    const id=rev
    let now
    try{now=clock()}catch(e){report(e,'clock',null,id,false,true);return}
    if(id!==rev||!cancel()||!reset())return
    if(resuming&&!paused&&lastDraw&&!finished&&!faults.stoppedByError)base=now-held
    run(true,undefined,false,restore)
  }
  function stats(){
    const elapsedMs=base==null?held:elapsed(clock())
    const state=dead?'disposed':faults.stoppedByError?'error':!visible?'hidden':paused?'paused':
      finished?'ended':!timeline||idle?'idle':'running'
    const runtime=priorMs+elapsedMs
    const {errors,lastError,lastErrorPhase,stoppedByError,failures}=faults
    const snapshot={state,visible,paused,idle:state==='idle',hz:rate,profile:settings,lowPower,
      ...(load&&{load:load.stats()}),
      ...(duty&&{duty:duty.stats()}),...(turnHz&&{turn:{hz:turnHz,frames:turnFrames}}),
      ...(budget&&{performance:budget.stats()}),
      elapsedMs,runtimeMs:priorMs+elapsedMs,draws,submissions,unchanged,skipped,warms,
      hits,lookups,hitRate:lookups?hits/lookups:null,lastDrawMs,
      warmBlocked,errors,lastError,lastErrorPhase,stoppedByError,
      consecutiveFailures:failures}
    if(tracked)snapshot.quality={profile,targetHz:hz,currentHz:rate,downs,powerDowns,
      actualHz:runtime>0?Math.max(0,submissions-1)*1000/runtime:null,
      hitRate:snapshot.hitRate,warmAttempts:warms}
    return snapshot
  }
  return {
    play,prepare,pulse,stats,
    // A host power hint caps cadence and suppresses speculation. Leave the
    // current deadline and clip clock intact, including paused/hidden holds.
    setLowPower(value){
      if(dead||powerHint===!!value)return
      powerHint=!!value
      interrupt()
      powerChanged()
    },
    // Consumers that timestamp input and report metrics must share the
    // corrected time domain even after a host clock rollback.
    now:()=>dead?clock.last():clock(),
    get hz(){return rate},
    get repeat(){return timeline?.repeat},
    get canWarm(){return !dead&&!capped&&!warmBlocked},
    get elapsedMs(){return base==null?held:elapsed(clock())},
    setPaused(value){
      if(dead||paused===!!value)return
      paused=!!value
      if(paused){
        // Commit the hold time so a camera cut cannot advance a paused pose.
        if(freeze()&&visible&&lastDraw&&!finished)run(true)
      }else if(visible)restart()
    },
    hide(){if(visible&&!dead){pending++;visible=false;freeze()}},
    show(){if(!visible&&!dead){visible=true;restart()}},
    invalidate(options){if(visible&&!dead)restart(false,options?.surfaceLost===true)},
    // Draw the next sample even if it repeats, one step after the last start
    // at most (caps kept). Inside a callback there is no queued timeout
    // yet. The running tick will schedule the request itself.
    refresh(changed=true){
      if(!timeline||!visible||idle||faults.stoppedByError||(paused||finished)&&sending!==rev)return false
      if(!changed&&sending===rev)return true
      redraw=true
      const due=jobs.due
      if(due==null)return true
      const id=rev,now=clock()
      if(id!==rev)return true
      const at=repaintAt(now)
      if(due>at&&cancel())schedule(at)
      return true
    },
    dispose(){
      if(dead)return
      dead=true
      visible=false
      pending++
      cancel()
      try{held=elapsed(clock())}catch{held=elapsed(clock.last())}
      base=timeline=previous=lastDraw=returns=null
      if(!resetting)try{onReset?.()}catch{}
      trace?.dispose()
      faults.dispose()
      draw=metrics=onSubmit=onEnd=onHold=warm=onReset=onError=continuous=null
    }
  }
}

// Row-major 3x4, as in matrix.js. Factor out positive per-axis scale
// (e.g. eyelids) before extracting a unit quaternion. Reject reflections,
// singular axes and shear rather than silently twisting a joint.
function unpack(m,i,q){
  const sx=q[4]=Math.hypot(m[i],m[i+4],m[i+8])
  const sy=q[5]=Math.hypot(m[i+1],m[i+5],m[i+9])
  const sz=q[6]=Math.hypot(m[i+2],m[i+6],m[i+10])
  const a=m[i]/sx,b=m[i+1]/sy,c=m[i+2]/sz
  const d=m[i+4]/sx,e=m[i+5]/sy,f=m[i+6]/sz
  const g=m[i+8]/sx,h=m[i+9]/sy,k=m[i+10]/sz
  if(!(a*(e*k-f*h)-b*(d*k-f*g)+c*(d*h-e*g)>.999999)||
     !Number.isFinite(m[i+3]+m[i+7]+m[i+11]))throw RangeError('Expected a rigid transform')
  const trace=a+e+k
  if(trace>0){q[0]=h-f;q[1]=c-g;q[2]=d-b;q[3]=1+trace}
  else if(a>e&&a>k){q[0]=1+a-e-k;q[1]=b+d;q[2]=c+g;q[3]=h-f}
  else if(e>k){q[0]=b+d;q[1]=1+e-a-k;q[2]=f+h;q[3]=c-g}
  else{q[0]=c+g;q[1]=f+h;q[2]=1+k-a-e;q[3]=d-b}
  const n=Math.hypot(q[0],q[1],q[2],q[3])
  for(let j=0;j<4;j++)q[j]/=n
}

// SLERP along the short arc. The caller may supply its own output and
// work arrays. Endpoints copy the source values without decomposition.
function blendRigidPose(a,b,t,out=new Float32Array(a.length),work=new Float64Array(14)){
  if(!Number.isFinite(t)||t<0||t>1||!a.length||a.length%12||a.length!==b.length||
     out.length!==a.length||work.length<14)throw RangeError('Invalid pose or weight')
  if(t===0||t===1){out.set(t?b:a);return out}
  const p=work,q=work.subarray(7)
  for(let i=0;i<a.length;i+=12){
    unpack(a,i,p)
    unpack(b,i,q)
    const dot=p[0]*q[0]+p[1]*q[1]+p[2]*q[2]+p[3]*q[3]
    let u=1-t,v=t
    if(Math.abs(dot)<.9995){
      const angle=Math.acos(Math.abs(dot)),scale=1/Math.sin(angle)
      u=scale*Math.sin(u*angle)
      v=scale*Math.sin(v*angle)
    }
    if(dot<0)v=-v
    for(let j=0;j<4;j++)p[j]=u*p[j]+v*q[j]
    const n=Math.hypot(p[0],p[1],p[2],p[3])
    const x=p[0]/n,y=p[1]/n,z=p[2]/n,w=p[3]/n
    const sx=p[4]+t*(q[4]-p[4]),sy=p[5]+t*(q[5]-p[5]),sz=p[6]+t*(q[6]-p[6])
    out[i]=(1-2*(y*y+z*z))*sx;out[i+1]=2*(x*y-z*w)*sy;out[i+2]=2*(x*z+y*w)*sz
    out[i+4]=2*(x*y+z*w)*sx;out[i+5]=(1-2*(x*x+z*z))*sy;out[i+6]=2*(y*z-x*w)*sz
    out[i+8]=2*(x*z-y*w)*sx;out[i+9]=2*(y*z+x*w)*sy;out[i+10]=(1-2*(x*x+y*y))*sz
    for(let j=i+3;j<i+12;j+=4)out[j]=a[j]+t*(b[j]-a[j])
  }
  return out
}

// Optional Web and Ink adapters. Importing this module opens no files or sockets.
async function sha256(bytes){
  const subtle=globalThis.crypto?.subtle
  if(typeof subtle?.digest!=='function')throw Error('SHA-256 unavailable')
  const pending=subtle.digest('SHA-256',bytes)
  // A platform digest may remain pending after its caller cancelled.
  bytes=null
  const hash=await pending
  const digits='0123456789abcdef'
  let text=''
  for(const byte of new Uint8Array(hash))text+=digits[byte>>>4]+digits[byte&15]
  return text
}

const hex=/^[a-f0-9]{64}$/
function key(hash){
  if(typeof hash!=='string'||!hex.test(hash))throw RangeError('invalid content key')
  return hash
}
function chunkLimit(n,max){
  if(!Number.isSafeInteger(n)||n<1||!Number.isSafeInteger(max)||max<1||n>max)
    throw RangeError('invalid chunk size')
}
function binary(buffer){
  if(!(buffer instanceof ArrayBuffer))throw TypeError('expected binary chunk')
  return new Uint8Array(buffer)
}
function digestMismatch(hash){
  const error=Error('chunk SHA-256 mismatch '+hash)
  error.code='ASSET_DIGEST'
  return error
}
function ioAbort(){
  const error=Error('request aborted')
  error.name='AbortError'
  return error
}

// Reads and the cold usage scan have interruptible steps. Never race a mutation
// against cancellation. The native task may retain its reactions forever,
// so leave them with no references to the scanner, its waiter or its data.
function scanStep(task,scan){
  if(!scan)return task
  return new Promise((resolve,reject)=>{
    function finish(fn,value){
      if(!scan)return
      scan.stop=null
      scan=resolve=reject=null
      fn(value)
    }
    scan.stop=()=>finish(reject,ioAbort())
    Promise.resolve(task).then(value=>finish(resolve,value),error=>finish(reject,error))
    if(scan?.cancelled)scan.stop()
  })
}
function checkScan(scan){
  if(scan?.cancelled)throw ioAbort()
}

// Drive a read with one detachable continuation, rather than a separate
// abort race for every handle, snapshot, buffer and digest. A late native
// promise can retain the callbacks, never the old iterator or its bytes.
function runSnapshot(request,steps,finish){
  request.stop=()=>{request=steps=finish=null}
  function fail(error){
    if(!finish)return
    let missing=false
    try{missing=error?.name==='NotFoundError'}catch{}
    finish?.(missing,missing?null:error)
  }
  function advance(value){
    if(!steps)return
    try{
      const step=steps.next(value)
      // A synchronous host hook may already have cancelled this request.
      // Still observe a returned promise so its rejection is handled.
      if(step.done)finish?.(true,step.value)
      else Promise.resolve(step.value).then(advance,fail)
    }catch(error){fail(error)}
  }
  advance()
}

// One writer per namespace. Keep existing offline assets on a full volume.
// Enumerate the namespace once on first write, including after a cold restart.
function bounded(files,maxBytes){
  if(!Number.isSafeInteger(maxBytes)||maxBytes<0)throw RangeError('invalid cache budget')
  let sizes,used=0,peak=0,tail=Promise.resolve(),disposal,lastError=null,queued=0
  let known=false,readEpoch=0
  function queue(fn,epoch){
    if(disposal)return Promise.reject(Error('asset store disposed'))
    queued++
    const result=tail.then(fn)
    tail=result.then(()=>{queued--},error=>{
      queued--
      sizes=null
      known=false
      try{
        if(epoch!==undefined&&epoch!==readEpoch&&error?.name==='AbortError')return
        lastError=String(error?.message??error)
      }catch{lastError='storage error'}
    })
    return result
  }
  async function index(epoch){
    // An older queued usage() must not start another scan after pressure.
    // A put() must still index the namespace in its original queue slot.
    if(epoch!==undefined&&epoch!==readEpoch)throw ioAbort()
    const next=await files.list(epoch!==undefined)
    if(epoch!==undefined&&epoch!==readEpoch)throw ioAbort()
    sizes=next
    used=0
    for(const n of sizes.values())used+=n
    peak=Math.max(peak,used)
    known=true
  }
  const stats=()=>({bytes:files.clear?used:0,peak:files.clear?peak:0})
  function release(){
    files.clear?.()
    sizes=null
    if(files.clear)used=0
  }
  function remove(hash,onlyInvalid){
    key(hash)
    return queue(async()=>{
      const removing=files.remove(hash,onlyInvalid)
      if(removing&&await removing===false)return
      if(sizes){used-=sizes.get(hash)||0;sizes.delete(hash)}
      else known=false
    })
  }
  return {
    maxBytes,
    stats,
    resourceStats:()=>({queued,blocked:!!disposal,disposed:!!disposal,lastError,
      ...(files.clear?{...stats(),limit:maxBytes}:{...files.readStats(),persistentBytes:known?used:null,
        persistentLimit:maxBytes,indexed:!!sizes})}),
    // Wait for earlier writes and close their handles before dropping the
    // directory reference. Persistent files belong to the next session.
    dispose(){
      if(!disposal){
        disposal=queue(()=>{release();files.dispose?.()})
        readEpoch++
        files.cancelReads?.()
      }
      return disposal
    },
    // A pressure warning can drop RAM, never persistent offline assets.
    pressure(){
      if(disposal)return disposal
      readEpoch++
      files.cancelReads?.()
      if(queued||!files.clear)return queue(release)
      // Hiding a page may suspend its event loop immediately. Drop idle
      // RAM now, but never move a clear ahead of an outstanding mutation.
      release()
      return tail
    },
    usage(){
      const epoch=files.cancelReads?readEpoch:undefined
      return queue(async()=>{if(!sizes)await index(epoch);return used},epoch)
    },
    get(hash,n){
      if(disposal)throw Error('asset store disposed')
      return files.get(key(hash),n)
    },
    put(hash,data){
      key(hash)
      if(!(data instanceof Uint8Array)||!data.byteLength)throw TypeError('expected nonempty chunk')
      return queue(async()=>{
        // Even replacing the only existing entry cannot make this fit.
        // Do not block a verified first use on an unnecessary cold scan.
        if(data.byteLength>maxBytes)return false
        if(!sizes)await index()
        const next=used-(sizes.get(hash)||0)+data.byteLength
        if(next>maxBytes)return false
        // RAM mutations finish inline. Persistent adapters return a promise
        // that must commit before publishing the new size or unblocking I/O.
        const writing=files.put(hash,data)
        if(writing)await writing
        sizes.set(hash,data.byteLength)
        used=next
        peak=Math.max(peak,used)
        return true
      })
    },
    remove:hash=>remove(hash,false),
    removeInvalid:hash=>remove(hash,true)
  }
}

function memoryStore({maxBytes=4*1024*1024}={}){
  const data=new Map()
  return bounded({
    clear:()=>data.clear(),
    list:()=>new Map(Array.from(data,([k,v])=>[k,v.byteLength])),
    get(hash,n){
      const bytes=data.get(hash)
      return bytes&&bytes.byteLength===n?new Uint8Array(bytes):null
    },
    put:(hash,bytes)=>{data.set(hash,new Uint8Array(bytes))},
    remove:hash=>{data.delete(hash)}
  },maxBytes)
}

// Only the actual OPFS implementation can attest to a checked snapshot or
// commit. A duck-typed adapter, changed method or different digest must still
// go through the loader's independent checks. Never expose the registry.
const verifiedStores=typeof WeakMap==='function'?new WeakMap():null
function verifiedAssetStore(store,digest){
  const entry=verifiedStores?.get(store)
  if(entry&&entry.digest===digest&&entry.get===store.get&&entry.put===store.put)return entry.access
}

function opfsStore(storage,{maxBytes=16*1024*1024,directory='mono3d-assets',
  digest=sha256,maxChunkBytes=512*1024,managedKeys}={}){
  if(typeof directory!=='string'||!/^[a-z0-9_-]{1,64}$/i.test(directory))throw RangeError('cache directory')
  chunkLimit(1,maxChunkBytes)
  if(typeof digest!=='function')throw TypeError('invalid digest')
  // Existing users dedicate the directory's SHA-256 names to this cache.
  // A manifest-scoped consumer can narrow that set, including for repairs.
  const allowed=managedKeys==null?null:new Set(Array.from(managedKeys,key))
  const managed=name=>typeof name==='string'&&hex.test(name)&&(!allowed||allowed.has(name))
  const reads=new Set(),shared=new Map()
  let pending,openingRead,closed=false,reading=0,readPeak=0
  function reserve(n){
    reading+=n
    readPeak=Math.max(readPeak,reading)
  }
  function root(scan){
    if(pending)return scanStep(pending,scan)
    const opening=(async()=>{
      const top=await scanStep(storage.getDirectory(),scan)
      if(closed)throw Error('asset store disposed')
      if(pending!==opening)throw ioAbort()
      checkScan(scan)
      return scanStep(top.getDirectoryHandle(directory,{create:true}),scan)
    })()
    pending=opening
    opening.catch(()=>{if(pending===opening)pending=null})
    return opening
  }
  // Concurrent cold reads share one cancellable opening. A writer must not
  // join that ticket: it must finish even if pressure retires all readers.
  // Publish before calling a host that can synchronously hide or reopen.
  function readRoot(request){
    if(pending)return pending
    let opening=openingRead,start
    if(!opening){
      opening=openingRead={users:0,task:new Promise(resolve=>{start=resolve})}
      opening.task.then(()=>{
        if(openingRead!==opening)return
        openingRead=null
        pending??=opening.task
      },()=>{if(openingRead===opening)openingRead=null})
    }
    // No single file read owns the namespace. Its initiating subscriber may
    // leave while a different key is still waiting for the same open.
    request.opening=opening
    opening.users++
    if(start)start((async()=>{
      const top=await scanStep(storage.getDirectory(),opening)
      checkScan(opening)
      return scanStep(top.getDirectoryHandle(directory,{create:true}),opening)
    })())
    return opening.task
  }
  function leaveRoot(request){
    const opening=request.opening
    if(opening&&--opening.users===0&&openingRead===opening){
      openingRead=null
      opening.cancelled=true
      opening.stop?.()
    }
  }
  async function snapshot(dir,name,scan){
    const file=await scanStep(dir.getFileHandle(name,{create:false}),scan)
    checkScan(scan)
    return scanStep(file.getFile(),scan)
  }
  // Missing crypto, unreadable snapshots and inconsistent metadata are not
  // evidence of damage. Never delete a file on any of those failures.
  function snapshotBytes(buffer,size){
    const data=binary(buffer)
    if(data.length!==size)throw Error('OPFS read failed')
    return data
  }
  async function contents(file,hash,scan){
    checkScan(scan)
    if(file.size===0)return null
    chunkLimit(file.size,maxChunkBytes)
    const size=file.size
    reserve(size)
    try{
      const data=snapshotBytes(await scanStep(file.arrayBuffer(),scan),size)
      checkScan(scan)
      return key(await scanStep(digest(data),scan))===hash?data:null
    }finally{reading-=size}
  }
  async function remove(dir,name,onlyInvalid,scan){
    if(!managed(name))throw Error('unmanaged OPFS key')
    try{
      // A fresh file may have replaced a torn snapshot during enumeration.
      if(onlyInvalid){
        const file=await snapshot(dir,name,scan)
        if(file.size>maxChunkBytes||await contents(file,name,scan))return false
      }else{
        // removeEntry({recursive:false}) also accepts empty directories.
        // Confirm the entry is still a file before explicit removal.
        await dir.getFileHandle(name,{create:false})
      }
      checkScan(scan)
      shared.delete(name)
      try{await dir.removeEntry(name,{recursive:false})}
      finally{shared.delete(name)}
    }
    catch(error){if(error.name!=='NotFoundError')throw error}
  }
  function* read(hash,n,request){
    const dir=yield readRoot(request)
    const handle=yield dir.getFileHandle(hash,{create:false})
    const file=yield handle.getFile()
    if(file.size!==n)return null
    checkScan(request)
    let data=snapshotBytes(yield file.arrayBuffer(),n)
    // Isolate a shared verification from a host retaining its ArrayBuffer.
    if(request.shared)data=data.slice()
    if(key(yield digest(data))!==hash)throw digestMismatch(hash)
    return data
  }
  // Coalesce only live snapshots of the same key *and* length. Direct
  // store.get() calls keep their own snapshots. No successful result is
  // memoized across reads, even when a later file has the same metadata.
  // Keep this scope independent of the first subscriber. A remaining
  // reader may be parked on a host operation long after that caller left.
  function startRead(hash,n,share){
    const request={shared:share,waiters:new Set(),cancel(){
      request.cancelled=true
      request.stop?.()
      finish(false,ioAbort())
    }}
    reads.add(request)
    reserve(n)
    if(share){
      if(!shared.has(hash))shared.set(hash,new Map())
      shared.get(hash).set(n,request)
    }
    request.start=()=>runSnapshot(request,read(hash,n,request),finish)
    function finish(ok,value){
      if(!reads.delete(request))return
      request.stop=null
      const group=shared.get(hash)
      if(group?.get(n)===request){
        group.delete(n)
        if(!group.size)shared.delete(hash)
      }
      leaveRoot(request)
      reading-=n
      for(const waiter of request.waiters){
        request.waiters.delete(waiter)
        try{waiter.signal?.removeEventListener('abort',waiter.stop)}catch{}
        if(!ok)waiter.reject(value)
        else if(value&&request.waiters.size){
          try{waiter.resolve(value.slice())}catch(error){waiter.reject(error)}
        }else waiter.resolve(value)
      }
    }
    return request
  }
  function get(hash,n,signal){
    return new Promise((resolve,reject)=>{
      chunkLimit(n,maxChunkBytes)
      if(!managed(hash))throw Error('unmanaged OPFS key')
      if(signal?.aborted)throw ioAbort()
      let request=signal&&shared.get(hash)?.get(n)
      const fresh=!request
      if(fresh)request=startRead(hash,n,!!signal)
      function leave(error){
        if(!request.waiters.delete(waiter))return
        try{signal.removeEventListener('abort',waiter.stop)}catch{}
        reject(error)
        if(!request.waiters.size)request.cancel()
      }
      const waiter={resolve,reject,signal,stop:()=>leave(ioAbort())}
      request.waiters.add(waiter)
      try{
        signal?.addEventListener('abort',waiter.stop)
        if(signal?.aborted)waiter.stop()
      }catch(error){leave(error)}
      if(fresh&&!request.cancelled)request.start()
    })
  }
  async function list(scan){
    const dir=await root(scan),sizes=new Map(),damaged=[]
    if(scan)scan.opening=false
    checkScan(scan)
    // Ink exposes a synchronous iterator, browsers an asynchronous one.
    // Close either iterator even if next() itself never settles.
    const source=dir.keys(),iterator=source[Symbol.asyncIterator]?.()??source[Symbol.iterator]()
    let done=false
    try{
      for(;;){
        checkScan(scan)
        const step=await scanStep(iterator.next(),scan)
        checkScan(scan)
        if(step.done){done=true;break}
        const name=step.value
        if(!managed(name))continue
        let file
        try{file=await snapshot(dir,name,scan)}catch(error){
          if(error.name==='NotFoundError'||error.name==='TypeMismatchError')continue
          throw error
        }
        // Keep larger legacy objects charged without buffering or removing
        // them. Only a verified mismatch in our own key space is disposable.
        if(!Number.isSafeInteger(file.size)||file.size<0)throw Error('invalid OPFS size')
        if(file.size>maxChunkBytes||await contents(file,name,scan))sizes.set(name,file.size)
        else damaged.push(name)
      }
    }finally{
      if(!done)try{await scanStep(iterator.return?.(),scan)}catch{}
    }
    for(const name of damaged){
      checkScan(scan)
      const removed=await remove(dir,name,true,scan)
      checkScan(scan)
      if(removed===false)sizes.set(name,(await snapshot(dir,name,scan)).size)
    }
    return sizes
  }
  const store=bounded({
    dispose(){closed=true;pending=storage=digest=null;allowed?.clear();verifiedStores?.delete(store)},
    readStats:()=>({bytes:reading,peak:readPeak,active:reads.size}),
    cancelReads(){for(const request of [...reads])request.cancel()},
    async list(interruptible){
      if(!interruptible)return list()
      const scan={opening:true,cancel(){
        if(scan.cancelled)return
        scan.cancelled=true
        if(scan.opening)pending=null
        scan.stop?.()
      }}
      reads.add(scan)
      try{return await list(scan)}finally{
        reads.delete(scan)
      }
    },
    get,
    async put(hash,data){
      chunkLimit(data.byteLength,maxChunkBytes)
      if(!managed(hash))throw Error('unmanaged OPFS key')
      if(await digest(data)!==hash)throw Error('OPFS SHA-256 mismatch')
      const dir=await root()
      // Objects are immutable. Even an in-place Ink writer can never
      // truncate a good old copy. Do not assume support for move() or swap.
      let previous
      try{previous=await snapshot(dir,hash)}
      catch(error){if(error.name!=='NotFoundError')throw error}
      if(previous&&await contents(previous,hash)){
        if(previous.size!==data.byteLength)throw Error('OPFS size mismatch')
        return
      }
      let writer
      try{
        shared.delete(hash)
        const file=await dir.getFileHandle(hash,{create:true})
        writer=await file.createWritable()
        await writer.write(data)
        await writer.close()
        writer=null
        const copy=await snapshot(dir,hash)
        if(copy.size!==data.length||!await contents(copy,hash))throw Error('OPFS write mismatch')
      }catch(error){
        try{await writer?.abort?.()}catch{}
        // An open writer still owns an uncommitted target, even if a failed
        // close exposed all its bytes in place. Once close succeeds only a
        // verified mismatch permits removal. Preserve unreadable snapshots.
        try{await remove(dir,hash,!writer)}catch{}
        throw error
      }finally{shared.delete(hash)}
    },
    async remove(hash,onlyInvalid){
      return remove(await root(),hash,onlyInvalid)
    }
  },maxBytes)
  const status=store.resourceStats
  const access=Object.freeze({
    get(hash,n,signal){
      if(status().disposed)throw Error('asset store disposed')
      return get(key(hash),n,signal)
    },
    put:store.put
  })
  verifiedStores?.set(store,{get:store.get,put:store.put,digest,access})
  // Opening a namespace is much cheaper than enumerating and hashing it.
  // Do not expose the directory or weaken the normal per-file checks.
  store.ready=async()=>{
    if(store.resourceStats().disposed)throw Error('asset store disposed')
    const dir=await root()
    if(store.resourceStats().disposed)throw Error('asset store disposed')
    if(typeof dir?.getFileHandle!=='function'||typeof dir.keys!=='function')
      throw Error('incomplete OPFS directory')
  }
  return store
}

// An explicit opt-in for hosts where storage is advertised but unavailable
// (e.g. a private browsing session). Configuration errors never fall back.
async function openAssetStore(storage,{memoryBytes,onMode,...options}={}){
  if(memoryBytes!==undefined&&(!Number.isSafeInteger(memoryBytes)||memoryBytes<0))
    throw RangeError('invalid RAM cache budget')
  if(onMode!=null&&typeof onMode!=='function')throw TypeError('invalid store callback')
  const store=opfsStore(storage,options)
  try{await store.ready()}
  catch(error){
    await store.dispose()
    const ram=memoryStore({maxBytes:memoryBytes??Math.min(store.maxBytes,4*1024*1024)})
    onMode?.('memory',storage&&error?.name||'opfs-unavailable')
    return ram
  }
  onMode?.('opfs',null)
  return store
}

function webReader(){throw Error('Offline build')}
const inkReader=webReader
// Optional content-addressed byte loader. Keep manifests local and trusted.
// No entry point in the renderer imports this module.


function aborted(){
  const error=Error('asset load cancelled')
  error.name='AbortError'
  return error
}
function check(signal){
  if(signal?.aborted)throw aborted()
}
// Keep observing late rejections, but release our waiter even when the host
// ignores abort. A stale operation must not hold a slot or a queue permit.
function observeAsset(task,signal,resolve,reject){
  function finish(fn,value){
    if(!resolve)return
    // The observed promise may outlive this entire session. Do not keep
    // its former subscriber, cancellation signal or error graph attached.
    const source=signal
    resolve=reject=signal=null
    source?.removeEventListener('abort',stop)
    fn(value)
  }
  const stop=()=>finish(reject,aborted())
  signal?.addEventListener('abort',stop)
  Promise.resolve(task).then(value=>finish(resolve,value),error=>finish(reject,error))
  if(signal?.aborted)stop()
}
function untilAssetAbort(task,signal){
  return new Promise((resolve,reject)=>observeAsset(task,signal,resolve,reject))
}
// Raw bytes and primitive results have no pending work. Detach asynchronous
// host adapters so an ignored abort cannot hold the loader or a verified copy.
function adapterResult(value,signal){
  if(!signal||value==null||value instanceof Uint8Array||value instanceof ArrayBuffer||
     typeof value!=='object'&&typeof value!=='function')return value
  return untilAssetAbort(value,signal)
}
function size(n){
  return Number.isSafeInteger(n)&&n>0
}
function pin(item){
  if(!size(item?.bytes)||typeof item.sha256!=='string'||!/^[a-f0-9]{64}$/.test(item.sha256))
    throw RangeError('invalid asset pin')
  return {bytes:item.bytes,sha256:item.sha256}
}

// Copy the descriptors. A host mutating the JSON after construction must
// never change a request that has already passed validation.
function assetCatalog(manifest,version,maxChunkBytes){
  if(typeof version!=='string'||!version.trim()||manifest?.version!==version||manifest.format!==1)
    throw Error('asset manifest version mismatch')
  if(!Array.isArray(manifest.assets)||!manifest.assets.length)throw RangeError('empty manifest')
  const assets=new Map(),sizes=new Map()
  for(const item of manifest.assets){
    const asset=pin(item),{id,chunks}=item
    if(typeof id!=='string'||!id.trim()||assets.has(id)||!Array.isArray(chunks)||!chunks.length)
      throw RangeError('invalid or duplicate asset')
    let sum=0
    asset.chunks=chunks.map(chunk=>{
      const part=pin(chunk),old=sizes.get(part.sha256)
      if(part.bytes>maxChunkBytes||(old&&old!==part.bytes))throw RangeError('invalid chunk size')
      sizes.set(part.sha256,part.bytes)
      sum+=part.bytes
      return part
    })
    if(sum!==asset.bytes)throw RangeError('invalid asset length')
    assets.set(id,asset)
  }
  return assets
}

// Only a synchronous slot replacement may transfer work. No entry outlives
// the select() stack. Explicit cancellation still aborts immediately.
const assetSwitches=new Map()
function subscribe(job,signal,owner){
  return new Promise((resolve,reject)=>{
    function leave(error){
      if(!job.waiters.delete(waiter))return
      try{signal.removeEventListener('abort',waiter.stop)}catch{}
      reject(error)
      if(job.waiters.size||job.settled)return
      const next=owner&&assetSwitches.get(owner)
      if(next&&job.transfer&&job.transfer===next.loader&&
         next.loader.assets.get(next.id)?.chunks.some(part=>part.sha256===job.part.sha256)){
        job.offered=true
        next.jobs.push(job)
      }else job.cancel()
    }
    const waiter={resolve,reject,signal,stop:()=>leave(aborted())}
    // Remove each departing waiter instead of appending an unbounded number
    // of promise reactions to a slow transfer that still has other owners.
    job.waiters.add(waiter)
    try{
      signal?.addEventListener('abort',waiter.stop)
      if(signal?.aborted)waiter.stop()
    }catch(error){leave(error)}
  })
}

function* pendingParts(parts,jobs,offline){
  // Join active work first, including any offer from the departing slot.
  // Otherwise a later common chunk can finish before a one-permit loader
  // reaches it, forcing a second transfer when the cache is full or absent.
  for(const job of jobs.values()){
    if(!job.started||job.controller.signal.aborted||!!job.offline!==!!offline)continue
    const item=parts.get(job.part.sha256)
    if(!item)continue
    parts.delete(job.part.sha256)
    yield item
  }
  yield* parts.values()
}

class AssetLoader {
  constructor(manifest,{version,read,digest=sha256,store,builtin={},concurrency=2,
    maxBytes=8*1024*1024,maxChunkBytes=512*1024,maxCacheBytes,retries=1,encodings=['identity'],
    shareVerified=false}={}){
    if(typeof shareVerified!=='boolean')throw TypeError('invalid shareVerified option')
    if(!size(concurrency)||concurrency>32||!size(maxBytes)||!size(maxChunkBytes)||
       !Number.isInteger(retries)||retries<0||retries>8)throw RangeError('invalid asset budget')
    if(!Array.isArray(encodings)||encodings[encodings.length-1]!=='identity'||
       encodings.some(e=>!['br','gzip','identity'].includes(e))||new Set(encodings).size!==encodings.length)
      throw RangeError('expected unique encodings ending in identity')
    if(typeof digest!=='function'||(read!=null&&typeof read!=='function')||
       (store!=null&&(typeof store.get!=='function'||typeof store.put!=='function')))
      throw TypeError('invalid asset adapter')
    this.assets=assetCatalog(manifest,version,maxChunkBytes)
    // Borrow existing packaged bytes. Recheck each slice before use just
    // like a cache hit, without copying the built-in model into storage.
    this.builtin=new Map()
    for(const [id,data] of Object.entries(builtin)){
      const asset=this.assets.get(id)
      if(!asset||!(data instanceof Uint8Array)||data.byteLength!==asset.bytes)
        throw RangeError('invalid built-in asset '+id)
      let at=0
      for(const part of asset.chunks){
        this.builtin.set(part.sha256,data.subarray(at,at+part.bytes))
        at+=part.bytes
      }
    }
    Object.defineProperty(this,'version',{value:version,enumerable:true})
    this.read=read
    this.digest=digest
    this.ownsStore=store===undefined
    this.store=this.ownsStore?memoryStore({maxBytes:maxCacheBytes}):store
    this.encodings=encodings.slice()
    this.retries=retries
    this.concurrency=concurrency
    this.shareVerified=shareVerified
    this.maxBytes=maxBytes
    this.jobs=new Map()
    this.loads=new Set()
    this.disposed=false
    this.cachePeak=0
    this.queue=[]
    this.active=0
    this.reserved=0
    this.stats={requests:0,receivedBytes:0,builtin:0,hits:0,shared:0,invalid:0,writes:0,
      skipped:0,storageErrors:0,peakActive:0,peakBytes:0,lastError:null}
  }

  // Preserve the existing stats object. RAM cache and assembly are separate
  // budgets; neither includes returned arrays, native buffers or Wasm.
  resourceStats(){
    // An optional probe on a caller's store may be denied. Do not lose
    // the loader's own byte reservation when that happens.
    let cacheBytes,cachePeak
    try{
      const observe=this.store?.stats
      const cache=typeof observe==='function'?observe.call(this.store):null
      cacheBytes=cache?.bytes
      cachePeak=cache?.peak
    }catch{}
    return {bytes:this.reserved,peak:this.stats.peakBytes,limit:this.maxBytes,
      ownsStore:this.ownsStore,cacheKnown:!this.store||cacheBytes!=null,cacheBytes:cacheBytes??0,
      cachePeak:cachePeak??this.cachePeak,active:this.active,queued:this.queue.length,
      jobs:this.jobs.size,loads:this.loads.size,disposed:this.disposed,
      blocked:this.disposed||this.reserved>=this.maxBytes,lastError:this.stats.lastError}
  }
  // Links are identities, never extra charges. The default store is part of
  // this loader's teardown. The caller owns injected stores and transports.
  resourceLinks(){
    const links=[]
    if(this.store)links.push({resource:this.store,kind:'store',owned:this.ownsStore})
    if(this.read&&'resourceStats' in this.read)links.push({resource:this.read,kind:'io',owned:false})
    return links
  }
  async pressure(){
    for(const controller of [...this.loads])controller.abort()
    // Wait only for our cancelled jobs, never for a native task that
    // ignored its signal or for a new selection started by the host.
    const pending=[]
    for(const job of [...this.jobs.values()]){
      if(job.offered&&!job.waiters.size)job.cancel()
      if(job.controller.signal.aborted)pending.push(job.promise.catch(()=>{}))
    }
    // A caller-provided store may be shared by several loaders.
    if(this.ownsStore)pending.push(this.disposed?this.store?.dispose():this.store?.pressure())
    await Promise.all(pending)
  }
  dispose(){
    if(this.disposed)return this.disposal
    this.disposed=true
    if(this.ownsStore)this.cachePeak=this.store.stats().peak
    // pressure() dispatches abort synchronously. A listener can call
    // dispose() again before the first caller receives its promise.
    let finish
    this.disposal=new Promise(resolve=>{finish=resolve})
    finish(this.pressure())
    this.builtin.clear()
    this.assets.clear()
    this.read=this.store=this.digest=null
    return this.disposal
  }

  matches(data,part,signal=undefined){
    return new Promise((resolve,reject)=>{
      if(!(data instanceof Uint8Array)||data.byteLength!==part.bytes){resolve(false);return}
      const expected=part.sha256
      // A stalled platform digest needs neither the loader as its receiver
      // nor another promise between verification and the cancellation fence.
      const result=this.digest===sha256?sha256(data):this.digest(data)
      observeAsset(result,signal,hash=>resolve(hash===expected),reject)
    })
  }

  async resolve(part,offline,signal,job=undefined){
    check(signal)
    const {store,stats}=this,hash=part.sha256
    const local=this.builtin.get(hash)
    const storeSignal=this.ownsStore?undefined:signal
    if(local){
      const valid=await this.matches(local,part,signal)
      check(signal)
      if(valid){stats.builtin++;return local}
      this.builtin.delete(hash)
      stats.invalid++
    }
    if(store){
      let data,access
      try{
        access=this.shareVerified&&verifiedAssetStore(store,this.digest)
        if(access&&job)job.transfer=this
        data=access?await access.get(hash,part.bytes,signal)
          :await adapterResult(store.get(hash,part.bytes),storeSignal)
      }catch(error){
        check(signal)
        if(error?.code==='ASSET_DIGEST')stats.invalid++
        else stats.storageErrors++
      }
      check(signal)
      if(data!=null){
        const valid=access?data instanceof Uint8Array&&data.byteLength===part.bytes
          :await this.matches(data,part,signal)
        check(signal)
        if(valid){stats.hits++;return data}
        stats.invalid++
      }
    }
    check(signal)
    if(offline||!this.read)throw Error('offline cache miss '+hash)
    if(job&&this.shareVerified)job.transfer=this
    let error
    for(let round=0;round<=this.retries;round++)for(const encoding of this.encodings){
      check(signal)
      // A failed transport may attach its response buffer to the error.
      // Only the final attempt can surface it to this caller.
      error=null
      let data
      try{
        stats.requests++
        const request={...part,encoding,signal}
        const incoming=this.digest===sha256?this.read(request):this.read(request,this.digest)
        data=await adapterResult(incoming,signal)
        check(signal)
        if(data instanceof ArrayBuffer)data=new Uint8Array(data)
        if(data instanceof Uint8Array)stats.receivedBytes+=data.byteLength
      }catch(e){
        check(signal)
        if(e?.code==='ASSET_DIGEST')stats.invalid++
        error=e
        continue
      }
      // Keep the checked bytes outside the adapter's reach while a write
      // is pending. A partial-range successor has no whole-file fallback.
      const exact=data instanceof Uint8Array&&data.byteLength===part.bytes
      const candidate=this.shareVerified&&exact?new Uint8Array(data):data
      data=null
      const valid=await this.matches(candidate,part,signal)
      check(signal)
      if(!valid){
        stats.invalid++
        error=Error('chunk length or SHA-256 mismatch '+hash)
        error.code=exact?'ASSET_DIGEST':'ASSET_LENGTH'
        continue
      }
      // A full, unavailable or failing cache does not invalidate verified RAM.
      if(store){
        try{
          const access=this.shareVerified&&verifiedAssetStore(store,this.digest)
          check(signal)
          // The source may have changed during the digest. Write only the
          // verified bytes, without lending our private copy to the writer.
          const written=await adapterResult((access||store).put(hash,
            this.shareVerified?candidate.slice():candidate),storeSignal)
          check(signal)
          // Never transfer an opaque adapter's possibly stale readback.
          // OPFS already read the committed file and checked this exact pin.
          if(job)job.transfer=null
          if(written===false)stats.skipped++
          else if(access)stats.writes++
          else{
            const copy=await adapterResult(store.get(hash,part.bytes),storeSignal)
            check(signal)
            const verified=await this.matches(copy,part,signal)
            // An old readback must never delete a replacement from a retry.
            check(signal)
            if(verified)stats.writes++
            else{
              stats.storageErrors++
              // A delayed readback is not proof that the current file is
              // bad. Persistent stores can revalidate before removal.
              const discard=store.removeInvalid??store.remove
              await adapterResult(discard?.call(store,hash),storeSignal)
            }
          }
        }catch{check(signal);stats.storageErrors++}
      }
      return candidate
    }
    check(signal)
    throw error
  }

  pump(){
    while(this.queue.length&&this.active<this.concurrency){
      const job=this.queue.shift()
      job.started=true
      this.active++
      this.stats.peakActive=Math.max(this.stats.peakActive,this.active)
      // The job promise already races the last subscriber's cancellation.
      // Observe both late outcomes even if the adapter ignores its signal.
      const task=this.resolve(job.part,job.offline,job.controller.signal,job)
      Promise.resolve(task).then(job.resolve,job.reject)
    }
  }

  chunk(part,offline,signal,owner=undefined){
    check(signal)
    // An offline reader must never depend on an in-flight network request.
    const key=(offline?'local/':'')+part.sha256
    let job=this.jobs.get(key)
    if(job&&!job.controller.signal.aborted){
      this.stats.shared++
      job.offered=false
      return subscribe(job,signal,owner)
    }
    job={key,part,offline,controller:new AbortController(),waiters:new Set(),cancel:()=>{
      if(job.settled||job.controller.signal.aborted)return
      const index=this.queue.indexOf(job)
      if(index>=0){
        this.queue.splice(index,1)
        if(this.jobs.get(key)===job)this.jobs.delete(key)
      }
      job.reject(aborted())
      job.controller.abort()
    }}
    job.promise=new Promise((resolve,reject)=>{job.resolve=resolve;job.reject=reject})
    // Release a permit exactly once, before waking subscribers. A cancelled
    // job may already have been replaced under the same key.
    const finish=(ok,value)=>{
      job.settled=true
      if(this.jobs.get(key)===job)this.jobs.delete(key)
      if(job.started){this.active--;this.pump()}
      for(const waiter of job.waiters){
        job.waiters.delete(waiter)
        try{waiter.signal?.removeEventListener('abort',waiter.stop)}catch{}
        if(ok)waiter.resolve(value)
        else waiter.reject(value)
      }
    }
    job.promise.then(value=>finish(true,value),error=>finish(false,error))
    this.jobs.set(key,job)
    this.queue.push(job)
    const result=subscribe(job,signal,owner)
    this.pump()
    return result
  }

  // Range requests fetch and verify only intersecting whole chunks. A full
  // request also authenticates the ordering against the asset's own digest.
  async load(id,{offset=0,length,version=this.version,offline=false,signal:external,onProgress}={}){
    check(external)
    if(this.disposed)throw Error('asset loader disposed')
    if(version!==this.version)throw Error('asset version mismatch')
    const asset=this.assets.get(id)
    if(!asset)throw RangeError('unknown asset '+id)
    if(length===undefined)length=asset.bytes-offset
    if(!Number.isSafeInteger(offset)||offset<0||!size(length)||length>asset.bytes-offset)
      throw RangeError('invalid asset range')
    if(length>this.maxBytes-this.reserved)throw RangeError('asset byte budget exceeded')
    const controller=new AbortController(),signal=controller.signal
    let out
    const cancel=()=>controller.abort()
    const release=()=>{
      out=null
      if(this.loads.delete(controller))this.reserved-=length
    }
    // Release synchronously on cancellation, before the next selection
    // tests a single-asset budget. The old assembly can no longer publish.
    this.loads.add(controller)
    this.reserved+=length
    this.stats.peakBytes=Math.max(this.stats.peakBytes,this.reserved)
    try{
      signal.addEventListener('abort',release)
      external?.addEventListener('abort',cancel)
      if(external?.aborted)cancel()
      check(signal)
      out=new Uint8Array(length)
      const unique=new Map()
      let start=0
      for(const part of asset.chunks){
        const end=start+part.bytes
        if(end>offset&&start<offset+length){
          if(!unique.has(part.sha256))unique.set(part.sha256,{part,starts:[]})
          unique.get(part.sha256).starts.push(start-offset)
        }
        if(end>=offset+length)break
        start=end
      }
      let copied=0,failure
      const pending=this.shareVerified?pendingParts(unique,this.jobs,offline):unique.values()
      const next=async()=>{
        for(const {part,starts} of pending){
          check(signal)
          try{
            const chunk=await this.chunk(part,offline,signal,this.shareVerified?external:undefined)
            check(signal)
            for(const at of starts){
              const view=chunk.subarray(Math.max(0,-at),Math.min(part.bytes,length-at))
              out.set(view,Math.max(0,at))
              copied+=view.byteLength
            }
            onProgress?.({id,loaded:copied,total:length})
          }catch(error){
            check(signal)
            // Finish independent chunks so retry needs only the missing ones.
            if(!failure)failure=error||Error('chunk failed')
          }
        }
      }
      await Promise.all(Array.from({length:Math.min(unique.size,this.concurrency)},next))
      check(signal)
      if(failure)throw failure
      if(copied!==length||(length===asset.bytes&&!await this.matches(out,asset,signal)))
        throw Error('asset length or SHA-256 mismatch')
      check(signal)
      return out
    }catch(error){
      check(signal)
      this.stats.lastError=String(error?.message??error)
      throw error
    }finally{
      release()
      signal.removeEventListener('abort',release)
      external?.removeEventListener('abort',cancel)
    }
  }
}

// Install the replacement before dispatching abort. A listener can select
// a newer actor, cancel, or dispose this slot synchronously.
function replaceSelection(slot,next){
  const request=slot.pending
  // A caller may observe the old rejection after its replacement finishes.
  slot.selection?.catch(()=>{})
  slot.loading=slot.selection=null
  slot.pending=next
  request?.abort()
}

// One slot per visible actor. Publish only after asynchronous preparation
// (e.g. Wasm instantiation) completes, retaining the last good frame on error.
class AssetSlot {
  constructor(builtin){this.current=this.builtin=builtin;this.generation=0;this.disposed=false;this.lastError=null}
  // The selected actor belongs to its consumer. The loader accounts for
  // assembly and cache bytes; this slot only owns the pending selection.
  resourceStats(){
    return {bytes:0,peak:0,pending:!!this.pending,loading:!!this.loading,generation:this.generation,
      blocked:this.disposed,disposed:this.disposed,lastError:this.lastError}
  }
  cancel(){replaceSelection(this,null)}
  pressure(){this.cancel()}
  reset(){
    if(this.disposed)return
    this.current=this.builtin
    this.generation++
    this.cancel()
  }
  dispose(){
    if(this.disposed)return
    this.disposed=true
    this.cancel()
    this.current=this.builtin=null
  }
  select(loader,id,options={}){
    if(options.signal?.aborted)return Promise.reject(aborted())
    if(this.disposed)return Promise.reject(Error('asset slot disposed'))
    const request=new AbortController(),old=this.pending
    const next=old&&{loader,id,jobs:[]}
    if(old)assetSwitches.set(old.signal,next)
    try{
      replaceSelection(this,request)
      if(this.pending!==request||options.signal?.aborted){
        if(this.pending===request)this.cancel()
        const stale=Promise.reject(aborted())
        stale.catch(()=>{})
        return stale
      }
      const result=this.prepareAsset(request,loader,id,options)
      if(this.pending===request)this.selection=result
      else if(request.signal.aborted)result.catch(()=>{})
      return result
    }finally{
      if(old){
        assetSwitches.delete(old.signal)
        // A version, range or budget error, or reentrant selection, can
        // leave an offer unclaimed. Never let it survive this call stack.
        for(const job of next.jobs)if(!job.waiters.size)job.cancel()
      }
    }
  }
  async prepareAsset(request,loader,id,{prepare=bytes=>bytes,signal,...options}){
    const stop=()=>{if(this.pending===request)this.cancel()}
    try{
      signal?.addEventListener('abort',stop)
      if(signal?.aborted)stop()
      check(request.signal)
      const task=loader.load(id,{...options,signal:request.signal})
      const loading=untilAssetAbort(task,request.signal)
      if(this.pending===request)this.loading=loading
      const bytes=await loading
      check(request.signal)
      this.loading=null
      const candidate=await untilAssetAbort(prepare(bytes,request.signal),request.signal)
      check(request.signal)
      this.current=candidate
      this.generation++
      return candidate
    }catch(error){
      check(request.signal)
      this.lastError=String(error?.message??error)
      throw error
    }finally{
      if(this.pending===request)this.pending=this.loading=this.selection=null
      signal?.removeEventListener('abort',stop)
    }
  }
}

// World coordinates in metres. Window mullions, far hills, side rails and
// the split training circle occupy different depths. No screen-space backdrop.
function studioLines(){
  const lines=[]
  const line=(a,b,tone)=>lines.push(...a,...b,tone)
  const polar=(r,t,y)=>[r*Math.cos(t),y,r*Math.sin(t)]
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4,b=(i+1)*Math.PI/4
    const post=(phase,y)=>polar(3.65,phase,y)
    for(const [y,g] of [[.01,53],[.09,32],[.55,25],[2.5,54],[2.58,28],[2.84,41]])
      line(post(a,y),post(b,y),g)
    for(const [offset,g] of [[0,53],[.02,31],[.37,20]])
      line(post(a+offset,0),post(a+offset,2.84),g)
    line(post(a,2.84),polar(1.6,a,2.84),36)
    line(polar(1.6,a,2.84),polar(1.6,b,2.84),75)
  }
  for(let i=0;i<36;i++){
    const hill=k=>polar(4.8,k*Math.PI/18,1.1+.18*Math.sin(k*3.49)+.26*Math.cos(k*1.4))
    line(hill(i),hill((i+1)%36),26)
  }
  for(let i=-3;i<=3;i++){
    const u=.85*i,v=Math.sqrt(3.4**2-u*u)
    line([u,0,-v],[u,0,v],23)
    line([-v,0,u],[v,0,u],23)
  }
  for(let i=0;i<64;i++){
    const a=i*Math.PI/32,b=(i+1)*Math.PI/32
    line(polar(1.18,a,.01),polar(1.18,b,.01),64)
    if(i%16<11)line(polar(1.24,a,.01),polar(1.24,b,.01),94)
    if(i%2===0)line(polar(1.27,a,.01),polar(i%8?1.32:1.4,a,.01),i%8?58:122)
  }
  return new Float32Array(lines)
}





// Never execute bytes supplied by a chunk reader. Only packaged, versioned
// Wasm is instantiated, and optional external data is limited to raw poses.
async function internal(pin,input){
  const bytes=new Uint8Array(input)
  if(bytes.length!==pin.bytes||characterTag(bytes)!==pin.tag)throw Error('Motion mismatch')
  const result=await WebAssembly.instantiate(bytes,{})
  return (result.instance||result).exports
}
// The host's whole-file reader has no abort contract. Detach its waiters
// without retaining the gym or decoding bytes that arrive after cancellation.
function pendingMotion(id,pin,input){
  const job={id}
  job.ready=new Promise((resolve,reject)=>{
    job.cancel=()=>{job.cancelled=true;resolve()}
    input.then(bytes=>job.cancelled?undefined:internal(pin,bytes)).then(resolve,reject)
  })
  return job
}
function forms(meta,w){
  if(meta.tracks[0].frames!==9450||meta.tracks[0].fps!==30)throw Error('Tai Chi timeline')
  w.init()
  const compact=new Float32Array(w.memory.buffer,w.sample(0),324)
  let last=-1,pose
  return row=>{
    if(last===row)return pose
    w.sample(row)
    // Keys outlive the decoder's scratch buffer. Slot 17 has no geometry.
    pose=new Float32Array(336)
    pose[204]=pose[209]=pose[214]=1
    for(let j=0;j<27;j++)pose.set(compact.subarray(j*12,j*12+12),misaSlots[j]*12)
    last=row
    return pose
  }
}

function gymTracks(meta,read,{base,wx,readChunk,store,digest,offline=false}={}){
  const slot=new AssetSlot(null),cache=new Map()
  const transport=readChunk||(base&&(wx?inkReader(base,wx,{digest}):webReader(base,{digest})))
  let loader,source,pending,closed=false,epoch=0
  function setup(memory){
    const builtin={}
    let end=0
    for(const t of meta.tracks.slice(1)){
      if(t.offset!==end||!Number.isSafeInteger(t.frames)||t.frames<2||
         !Number.isFinite(t.fps)||t.fps<=0||t.fps>120)throw Error('Motion track')
      end+=t.frames*1344
      if(end>meta.files.motion.bytes)throw RangeError('Motion capacity')
      if(memory)builtin[t.id]=new Uint8Array(memory,t.offset,t.frames*1344)
    }
    if(closed)return
    // Older engines may lack one of these capabilities. Only immutable,
    // packaged poses can use that fallback. External bytes always need SHA.
    if(transport||typeof AbortController==='function'&&(digest||globalThis.crypto?.subtle?.digest)){
      loader=new AssetLoader(meta.manifest,{version:meta.version,read:transport,builtin,
        store,digest,retries:0,concurrency:2,maxBytes:2*1024*1024})
    }
    return builtin
  }
  function replace(file){
    const token=++epoch
    // A switch between clips in the same package can share the cold read.
    // Explicit cancellation, pressure or disposal always retires it.
    if(pending&&pending.id!==file){
      pending.cancel()
      pending=null
    }
    slot.cancel()
    return token
  }
  function cancel(){replace()}
  function ready(track,bytes){
    if(bytes.length!==track.frames*1344)throw RangeError('Clip size')
    return row=>new Float32Array(bytes.buffer,bytes.byteOffset+row*1344,336)
  }
  return {
    cancel,
    stats:()=>loader?{...loader.stats,...loader.resourceStats()}:null,
    pressure(){
      if(closed)return
      cancel()
      slot.reset()
      cache.clear()
      return loader?.pressure()
    },
    async select(track){
      if(closed)return
      const id=track.id,cached=cache.get(id)
      const file=id==='taichi'?id:!transport&&!source?'motion':null
      const token=replace(cached?null:file)
      if(token!==epoch)return
      if(cached)return cached
      let sample
      if(file){
        let job=pending
        if(!job){
          const input=Promise.resolve().then(()=>job.cancelled?undefined:read(file))
          pending=job=pendingMotion(file,meta.files[file],input)
        }
        let w
        try{w=await job.ready}catch(err){
          if(token!==epoch)return
          throw err
        }finally{
          if(pending===job)pending=null
        }
        if(token!==epoch)return
        if(file==='taichi')sample=forms(meta,w)
        else source=Promise.resolve(setup(w.memory.buffer))
      }
      if(id!=='taichi'){
        if(!source)source=Promise.resolve(setup())
        // Keep the existing async boundary. A selection started by an abort
        // callback must outlive the outer slot reset and pressure sweep.
        const builtin=await source
        if(token!==epoch)return
        if(loader){
          await slot.select(loader,id,{offline:offline||!transport,prepare:b=>ready(track,b)})
          sample=slot.current
        }else sample=ready(track,builtin[id])
      }
      if(token!==epoch)return
      cache.set(id,sample)
      return sample
    },
    dispose(){
      if(closed)return
      closed=true;cancel();slot.dispose();cache.clear()
      const done=loader?.dispose()
      loader=source=null
      return done
    }
  }
}

// Native Gym ABI 1. The private character exposes its RGBA view after
// render. Only restore both completed planes in that same, live heap.
// The room has lines across the whole screen. Keep an exact reference,
// then save one differing span per scanline, including depth-only writes.
const layout={width:480,height:352,pose:6000,depth:280000,rgba:960000,heap:25*65536}
const count=layout.width*layout.height
const budget=16*1024*1024

function sameValues(saved,input){
  if(saved.length!==input?.length)return false
  for(let i=0;i<saved.length;i++)if(!Object.is(saved[i],input[i]))return false
  return true
}

// The optional integer scanner has no imports and never touches the actor.
// Its entire fixed memory, including scratch and pack space, counts against
// the cycle budget. Rebuild the embedded bytes from rope-spans.wat with
// tools/ink-scenes/rebuild.mjs. Old engines keep the original scalar path.
const scanBytes=62*65536
let spanModule
function makeSpanBase(rgba,depth,available){
  if(available<scanBytes)return
  let instance
  try{
    if(typeof WebAssembly.Module!=='function'||typeof WebAssembly.Instance!=='function')return
    spanModule??=new WebAssembly.Module(Uint8Array.from([0,97,115,109,1,0,0,0,1,5,1,96,0,1,127,3,2,1,0,5,4,1,1,62,62,7,17,2,6,109,101,109,111,114,121,2,0,4,115,99,97,110,0,0,10,167,2,1,164,2,1,6,127,3,64,32,0,33,1,32,0,65,128,15,106,33,0,32,0,33,2,2,64,2,64,3,64,32,1,41,3,0,32,1,41,3,128,192,82,133,32,1,41,3,8,32,1,41,3,136,192,82,133,132,32,1,41,3,128,160,41,32,1,41,3,128,224,123,133,32,1,41,3,136,160,41,32,1,41,3,136,224,123,133,132,132,80,69,13,1,32,1,65,16,106,33,1,32,1,32,2,73,13,0,12,2,11,11,3,64,32,2,65,16,107,33,2,32,2,41,3,0,32,2,41,3,128,192,82,133,32,2,41,3,8,32,2,41,3,136,192,82,133,132,32,2,41,3,128,160,41,32,2,41,3,128,224,123,133,32,2,41,3,136,160,41,32,2,41,3,136,224,123,133,132,132,80,13,0,11,32,2,65,16,106,32,1,107,33,4,32,3,65,128,128,165,1,106,33,5,32,5,32,1,65,2,118,54,2,0,32,5,32,4,65,2,118,54,2,4,32,5,65,8,106,33,5,32,5,32,1,65,128,192,210,0,106,32,4,252,10,0,0,32,5,32,4,106,32,1,65,128,224,251,0,106,32,4,252,10,0,0,32,3,65,8,106,32,4,65,1,116,106,33,3,11,32,0,65,128,160,41,73,13,0,11,32,3,65,2,118,11]))
    instance=new WebAssembly.Instance(spanModule).exports
  }catch{return}
  const buf=instance.memory.buffer
  if(buf.byteLength!==scanBytes)return
  const base={rgba:new Uint32Array(buf,0,count),depth:new Uint32Array(buf,count*4,count)}
  base.rgba.set(rgba)
  base.depth.set(depth)
  const input=new Uint32Array(buf,count*8,2*count),output=new Uint32Array(buf,count*16)
  base.pack=limit=>{
    input.set(rgba)
    input.set(depth,count)
    const words=instance.scan()
    // The scanner emits at most one run per row. Reserve 192 bytes per
    // view (including its index) in addition to every byte of the backing
    // store. The private run array never aliases a live actor or a host.
    const bytes=words*4+layout.height*2*192
    if(bytes>limit)return
    const packed=output.slice(0,words),runs=[]
    for(let p=0;p<words;){
      const first=packed[p++],n=packed[p++]
      runs.push(first,new Uint32Array(packed.buffer,p*4,n),new Uint32Array(packed.buffer,(p+n)*4,n))
      p+=2*n
    }
    return {runs,bytes}
  }
  return base
}

function difference(base,rgba,depth,limit){
  const spans=new Uint32Array(layout.height*2)
  let size=0,n=0
  for(let i=0;i<count;i+=layout.width){
    let start=i,end=i+layout.width
    while(start<end&&rgba[start]===base.rgba[start]&&depth[start]===base.depth[start])start++
    if(start===end)continue
    while(rgba[end-1]===base.rgba[end-1]&&depth[end-1]===base.depth[end-1])end--
    spans[n++]=start
    spans[n++]=end
    size+=end-start
  }
  const bytes=spans.byteLength+size*8
  if(bytes>limit)return
  const data=new Uint32Array(size*2)
  for(let i=0,p=0;i<n;i+=2){
    for(let k=spans[i];k<spans[i+1];k++){
      data[p++]=rgba[k]
      data[p++]=depth[k]
    }
  }
  return {spans,data,n,bytes}
}

function restore(base,{spans,data,n,runs},rgba,depth){
  rgba.set(base.rgba)
  depth.set(base.depth)
  if(runs){
    for(let j=0;j<runs.length;j+=3){
      rgba.set(runs[j+1],runs[j])
      depth.set(runs[j+2],runs[j])
    }
    return
  }
  for(let i=0,p=0;i<n;i+=2){
    for(let k=spans[i];k<spans[i+1];k++){
      rgba[k]=data[p++]
      depth[k]=data[p++]
    }
  }
}

function ropeCycle(limit){
  if(!Number.isSafeInteger(limit)||limit<0||limit>budget)throw RangeError('Gym cycle budget')
  let state,bytes=0,hits=0,misses=0,peak=0,blocked=false
  function clear(){
    state=null
    bytes=0
  }
  function stop(){
    clear()
    blocked=true
  }
  function get(actor,view,row,rope,pose){
    if(blocked)return
    if(state&&(state.actor!==actor||state.base&&!state.pixels.byteLength||
      !Object.is(state.yaw,view.yaw)||!sameValues(state.matrix,view.matrix)))clear()
    if(state?.base&&!state.base.rgba.byteLength)return stop()
    const entry=state?.rows?.get(row)
    if(!entry||!Object.is(entry.rope,rope)||!sameValues(entry.pose,pose)){
      misses++
      return
    }
    state.pose.set(pose)
    restore(state.base,entry,state.rgba,state.depth)
    hits++
    return state.pixels
  }
  function save(actor,view,row,rope,pose,pixels){
    if(blocked)return
    // Avoid allocating or scanning a frame on a continuously changing view.
    if(!state){
      state={actor,yaw:view.yaw,matrix:Array.from(view.matrix)}
      return
    }
    if(state.rows?.has(row))return
    if(actor.descriptor.abi!==1||pixels.byteOffset!==layout.rgba||
      pixels.buffer.byteLength!==layout.heap||pixels.byteLength!==count*4||
      state.pixels&&state.pixels!==pixels)return stop()
    try{
      const slot=pose.byteLength+256
      if(!state.base){
        if(8*count+slot>limit)return stop()
        const depth=new Uint32Array(pixels.buffer,layout.depth,count)
        const rgba=new Uint32Array(pixels.buffer,layout.rgba,count)
        const input=new Float32Array(pixels.buffer,layout.pose,336)
        // Preserve cache capacity for applications with a smaller budget.
        const pending=state
        const accelerated=limit===budget?makeSpanBase(rgba,depth,limit-slot):null
        // Host wrappers may deliver a pressure or clear callback synchronously.
        if(state!==pending)return
        const base=accelerated??{depth:depth.slice(),rgba:rgba.slice()}
        state={...state,pose:input,depth,rgba,pixels,rows:new Map(),base}
        bytes=base.pack?scanBytes:8*count
      }
      const room=limit-bytes-slot
      let delta
      if(!state.rows.size)delta={n:0,bytes:0}
      else if(state.base.pack){
        // Only the disposable scanner can fail here. The original actor has
        // already painted both surfaces, so keep them and retire this cache.
        const pending=state,used=bytes
        try{delta=pending.base.pack(room)}
        catch{if(state===pending)stop();return}
        if(state!==pending||bytes!==used)return
      }else delta=difference(state.base,state.rgba,state.depth,room)
      if(!delta)return stop()
      state.rows.set(row,{...delta,rope,pose:new Float32Array(pose)})
      bytes+=slot+delta.bytes
      peak=Math.max(bytes,peak)
    }catch(e){
      if(!(e instanceof RangeError||e?.name==='OutOfMemoryError'||e?.code==='ENOMEM'))throw e
      stop()
    }
  }
  return {get,save,clear,stop,stats:()=>({limit,bytes,hits,misses,peak,blocked,scanner:state?.base?.pack?'i64':state?.base?'scalar':null})}
}











const gymSports=Object.freeze(['taichi','boxing','jog','rope'])
const gymModels=Object.freeze(['original','songfeng','boxing'])
const wardrobe=[1,2,0,0]

function matchesGymInput(saved,values){
  if(saved.length!==values?.length)return false
  for(let i=0;i<saved.length;i++)if(!Object.is(saved[i],values[i]))return false
  return true
}

// A single timeline drives both hosts. Pose identity comes from world
// matrices, never the view, a wall clock or the number of Canvas flushes.
function createGym(ctx,{meta,read,camera=new SceneCamera(),schedule=createPlayback,startMs=0,
  scene=studioLines(),onChange=()=>{},onSubmit,onError,onView,onHold,layer,capacity=2,host,assets,adaptive=false,hz=adaptive?40:44,
  phaseMs,lowPowerHz,sustainedLoad,performance:policy,surface,canRender,cycleBytes=0,blendMs=100,metrics=new PlaybackMetrics()}={}){
  if(meta.cast.length!==gymModels.length||meta.cast.some((d,i)=>d.id!==gymModels[i])||
    meta.tracks.length!==gymSports.length||meta.tracks.some((d,i)=>d.id!==gymSports[i]))
    throw Error('Gym catalog')
  const initial=layer?{sport:gymSports.indexOf(layer.clip),model:gymModels.indexOf(layer.asset)}:{sport:0,model:1}
  if(initial.sport<0||initial.model<0)throw RangeError('Gym scene')
  const first=meta.tracks[initial.sport]
  if(!Number.isFinite(startMs)||startMs<0||startMs>=first.frames*1000/first.fps)throw RangeError('Gym start')
  const rack=new CharacterRack(meta.cast,d=>read(d.id),{capacity})
  let poses=gymTracks(meta,read,assets)
  const scale=meta.scale
  let lighting=meta.cast[0].light
  if((scale!==1&&scale!==2)||meta.cast.some(d=>d.scale!==scale))throw Error('Gym scale')
  if(!Number.isFinite(blendMs)||blendMs<0)throw RangeError('Transition')
  const width=480*scale,height=352*scale,bytes=width*height*4
  let image=ctx.createImageData(width,height)
  if(image.data.length!==bytes)throw Error('Canvas size')
  const display=bindDisplay(ctx,host)
  let submit=display.capabilities?.flush===false?null:()=>display.submit?.()
  // Only the owner can promise that the canvas survives a draw. A separate
  // promise is required to lend the private Wasm output until put returns.
  const exclusive=surface?.exclusive===true&&display.capabilities?.exclusive!==false
  const retain=exclusive&&surface.retained===true&&display.capabilities?.retained!==false&&schedule===createPlayback
  // An adapter that reads the ImageData after put returns cannot lend
  // the actor heap or receive another frame through the same backing store.
  const delayed=surface?.synchronous===false||display.capabilities?.synchronous===false
  const outstanding=delayed?new WeakSet():null
  const lend=!delayed&&display.allowImageDataView!==false&&(!host?.bindContext||display.capabilities?.imageDataView!==false)
  let View=exclusive&&lend&&surface.synchronous===true?surface.ImageData:null
  let borrowed=null,front=null,joints=null,matrix=null
  const cycle=cycleBytes!==0&&scale===1&&schedule===createPlayback?ropeCycle(cycleBytes):null
  function dirty(){front=borrowed=joints=matrix=null;cycle?.clear()}
  let active=null,target=initial,request=0,visible=false,dead=false
  let session=0,paint=0,visit=0,source,originMs=0
  let retryOnShow=false,release,disposal
  let paused=false,loading=false,error=false,time=0,viewState='fixed'
  function status(){
    return {sport:active?.sport,model:active?.model,target:{...target},loading,error,paused,
      visible,mode:camera.mode,view:camera.state,yaw:camera.yaw,time,frame:active?.frame}
  }
  const notify=()=>{if(!dead&&visible)onChange(status())}
  function raster(actor,clip,pose,row,view,frame){
    const rope=clip.sport===3?row*2*Math.PI/clip.count:-1
    // One immutable room per Gym. Every other render input, including the
    // cord angle and all components of a borrowed camera, must match. Any
    // change goes through the full depth-tested scene, even a tiny turn.
    if(front&&front.actor===actor&&front.sport===clip.sport&&front.lines===scene?.length&&
      front.pixels.byteLength===bytes&&Object.is(front.rope,rope)&&Object.is(front.yaw,view?.yaw)&&
      matchesGymInput(matrix,view.matrix)&&matchesGymInput(joints,pose))return front.pixels
    front=null
    const cache=cycle&&frame&&!frame.from&&camera.mode==='fixed'&&clip.sport===3&&
      clip.count===30&&pose instanceof Float32Array&&pose.length===336
    if(!cache)cycle?.clear()
    let pixels=cache&&cycle.get(actor,view,row,rope,pose)
    if(!pixels){
      pixels=actor.frame(pose,view,{scene,rope,lighting})
      if(cache)cycle.save(actor,view,row,rope,pose,pixels)
    }
    if(retain){
      joints??=new Float32Array(336)
      matrix??=new Float64Array(12)
      joints.set(pose)
      matrix.set(view.matrix)
      front={actor,pixels,sport:clip.sport,lines:scene?.length,rope,yaw:view.yaw}
    }
    return pixels
  }
  function picture(pixels,token){
    if(View){
      // A constructor accepting a scratch pixel might still reject or copy
      // this heap. Recheck the actual view after a switch or a memory rebind.
      try{
        const next=borrowed?.data===pixels?borrowed:new View(pixels,width,height)
        if(next.data===pixels&&next.width===width&&next.height===height&&pixels.byteLength===bytes){
          if(token===paint)borrowed=next
          return next
        }
      }catch{}
      if(token!==paint)return
      View=borrowed=null
    }
    if(!image?.data.byteLength){
      const next=ctx.createImageData(width,height)
      if(token!==paint)return
      image=next
    }
    const buffer=image.data.buffer
    if(image.data.byteLength!==bytes||buffer===pixels.buffer||outstanding?.has(buffer))throw Error('Canvas storage')
    outstanding?.add(buffer)
    image.data.set(pixels)
    const frame=image
    // Take the image out of circulation during reentrant put/flush.
    image=null
    return frame
  }
  function submitted(frame,info){
    // A trial raster, a failed flush or an interrupted callback cannot
    // authorize a skip. Playback owns the successful submission boundary.
    if(front?.pending===frame){
      front.pending=null
      front.committed=true
    }
    onSubmit?.(frame,info)
  }
  function draw(frame){
    if(!active||dead||!visible||canRender?.()===false)return false
    const token=++paint,view=camera.view()
    if(token!==paint)return false
    let pose=frame.poseKey
    if(frame.from&&frame.weight<1){
      // Some third-party files omit unused joint bases. In that case cut
      // to the real destination pose instead of blending singular axes.
      try{pose=blendRigidPose(frame.from.poseKey,pose,frame.weight)}catch(e){
        if(!(e instanceof RangeError))throw e
      }
    }
    const pixels=raster(rack.current,active,pose,frame.row,view,frame)
    const unchanged=front?.committed===true
    if(!unchanged){
      try{
        const data=picture(pixels,token)
        if(token!==paint)return false
        ctx.putImageData(data,0,0)
        if(token!==paint)return false
        submit?.()
        if(token!==paint)return false
        if(!delayed&&data!==borrowed)image=data
        if(front)front.pending=frame
      }catch(err){
        // Preserve the original draw error. Retry through the copying path
        // on the next opportunity, never issue a second upload in this one.
        if(token===paint){dirty();View=null}
        throw err
      }
    }
    const previousTime=time
    active.frame=frame.row
    time=frame.phase*active.count/active.fps
    // A held simulation sample can still advance the web timeline without
    // an upload. The Ink HUD has no time control to refresh on head polls.
    if(view.state!==viewState||unchanged&&previousTime!==time&&camera.mode==='simulate'){
      viewState=view.state
      notify()
    }
    if(onView&&token===paint)onView(view,frame,source)
    return unchanged?{poseKey:pose,unchanged:true}:{poseKey:pose}
  }
  const loop=schedule({host,hz,adaptive,phaseMs,lowPowerHz,sustainedLoad,performance:policy,
    onHold:onHold?frame=>{
      if(!dead&&visible&&active===frame.clip)return onHold(camera.view(),frame,source)
    }:undefined,
    metrics,onSubmit:retain&&(onSubmit==null||typeof onSubmit==='function')?submitted:onSubmit,
    // Equal actor keys can still require a different cord angle.
    onError,draw,continuous:f=>camera.mode==='head'||active?.sport===3&&active.frame!==f?.row})
  const now=()=>loop.now?.()??(host?host.now():performance.now())
  // Only the latest request can reveal a hidden timeline. A cancelled
  // retry may settle before its replacement has loaded the new actor.
  function reveal(){
    if(!visible||!retryOnShow)return
    retryOnShow=false
    loop.show()
  }
  async function select(sport,model=wardrobe[sport]){
    if(dead)return false
    if(!Number.isInteger(sport)||!gymSports[sport]||!Number.isInteger(model)||!gymModels[model])
      throw RangeError('Gym selection')
    const token=++request
    // A load can publish its first frame synchronously, before any clock
    // callback. Let the host retire the visit before publication as well.
    const valid=()=>token===request&&visible&&!dead&&canRender?.()!==false
    try{
      const inputAt=now()
      if(token!==request)return false
      rack.cancel()
      target={sport,model}
      if(!visible)retryOnShow=true
      loading=visible;error=false;notify()
      if(!valid())return false
      const track=meta.tracks[sport]
      // An outfit change needs only the currently displayed track. It
      // remains playable offline after optional caches have been trimmed.
      const keep=active?.sport===sport
      if(keep)poses.cancel()
      const poseKey=await (keep?active.poseKey:poses.select(track))
      if(!valid())return false
      const next={sport,model,poseKey,count:track.frames,fps:track.fps}
      // A first upload can fail after publication but before active.frame
      // exists. A retry of that track still starts at its published origin.
      const start=keep?originMs:!active&&sport===initial.sport&&model===initial.model?startMs:0
      let offsetMs
      const accepted=await rack.select(gymModels[model],actor=>{
        const row=keep&&active.frame!=null?active.frame:Math.floor(start*next.fps/1000+1e-6)%next.count
        const view=camera.view()
        if(valid())raster(actor,next,poseKey(row),row,view)
      },()=>{
        borrowed=null
        active=next
        originMs=offsetMs
        if(onView)source={clip:track.id,visit:++visit,offsetMs,seek:keep||start>0}
        loading=false
      },publish=>{
        const fade=active&&!keep&&!paused?Math.min(blendMs,next.count*1000/next.fps):0
        offsetMs=keep&&active.frame!=null?time*1000:start
        const settings={inputAt,offsetMs,blendMs:fade}
        if(schedule!==createPlayback){
          // External adapters keep the original synchronous two-argument API.
          publish()
          loop.play(next,settings)
          return
        }
        loop.play(next,settings,publish,valid)
        // Pausing or changing the view can interrupt cancellation without
        // invalidating the selection. Retry once against the new loop state.
        if(valid()&&active!==next)loop.play(next,settings,publish,valid)
      })
      if(!valid())return false
      loading=false
      reveal()
      if(valid())notify()
      return accepted&&valid()
    }catch(err){
      if(!valid())return false
      error=true;loading=false
      reveal()
      if(valid())notify()
      return false
    }finally{
      // A cancelled trial can belong to an evicted or unpublished actor.
      if(front&&front.actor!==rack.current)front=null
    }
  }
  return {
    status,select,pulse:loop.pulse,stats:loop.stats,
    // The stopped clock includes time since the last display wake. Keep
    // the actual selection, never an uncommitted request or camera data.
    checkpoint(){
      if(visible||active?.frame==null||schedule!==createPlayback)return null
      const state=loop.stats()
      if(state.stoppedByError||!state.submissions)return null
      const {sport,model,count,fps}=active
      return {sport,model,paused,startMs:(originMs+state.elapsedMs)%(count*1000/fps)}
    },
    // A scene cut retains the actor selected by the application.
    tracks:meta.tracks,
    selectClip:id=>select(gymSports.indexOf(id),target.model),
    report(){
      const runtime=loop.stats?.()
      return {playback:metrics?.report(now(),runtime),assets:poses?.stats()??null,runtime,
        characters:rack.cache.size,...cycle&&{cycle:cycle.stats()}}
    },
    setLowPower:value=>loop.setLowPower?.(value),
    setLighting(mode){
      if(dead||mode===lighting)return false
      if(!Number.isInteger(mode)||mode<0||mode>4095||meta.cast.some(d=>d.light===undefined))
        throw RangeError('Gym lighting')
      lighting=mode
      ++paint
      dirty()
      if(active)loop.invalidate({surfaceLost:true})
      return true
    },
    pressure(){
      if(dead)return
      dirty()
      const token=++request
      cycle?.stop()
      rack.pressure()
      const done=poses.pressure()
      // A transport abort listener may already have chosen the next clip.
      if(token!==request)return done
      // Cancel a pending change without discarding the active frame.
      if(active)target={sport:active.sport,model:active.model}
      loading=false
      if(visible)reveal()
      else retryOnShow=false
      if(token===request)notify()
      return done
    },
    show(){
      if(dead||visible)return
      const owner=++session,token=request
      visible=true
      // show() can arrive inside hide()'s timer cancellation, before
      // the old head-tracking subscription has been retired.
      if(owner>1&&camera.visible)camera.hide()
      if(owner!==session)return false
      camera.show()
      if(owner!==session)return false
      // Retry while the old timeline is still hidden. Showing it first
      // would paint the old clip once, or even against the new wardrobe.
      if(token!==request&&loading){retryOnShow=true;return false}
      if(retryOnShow&&token===request)return select(target.sport,target.model)
      loop.show()
      if(owner!==session||token!==request)return false
      if(!active)return select(target.sport,target.model)
      notify()
    },
    hide(){
      if(!visible)return release
      const owner=++session
      ++request;++paint;visible=false
      dirty()
      retryOnShow=loading
      loading=false
      loop.hide()
      if(owner!==session)return disposal
      camera.hide()
      if(owner!==session)return disposal
      rack.pressure()
      const done=poses.pressure()
      if(owner===session)release=done
      return done
    },
    pause(value=!paused){
      if(dead)return
      paused=!!value
      camera.pause(paused)
      loop.setPaused(paused)
      notify()
    },
    // Call after an external write, clear, resize or context restoration.
    invalidate(){
      if(dead)return
      dirty()
      if(active)loop.invalidate({surfaceLost:true})
    },
    rotate(yaw){if(dead)return;camera.rotate(yaw);if(active)loop.invalidate();notify()},
    view(mode){if(dead)return;camera.setMode(mode);if(active)loop.invalidate();notify()},
    recenter(){if(dead)return;camera.recenter();if(active)loop.invalidate();notify()},
    simulate(q){if(!dead&&camera.simulate(q)&&active)loop.invalidate()},
    seek(seconds){
      if(!active||!Number.isFinite(seconds)||seconds<0)return
      const offsetMs=seconds*1000
      const publish=()=>{
        originMs=offsetMs
        if(onView)source={clip:gymSports[active.sport],visit:++visit,offsetMs,seek:true}
      }
      if(schedule===createPlayback)loop.play(active,{offsetMs},publish)
      else{publish();loop.play(active,{offsetMs})}
      notify()
    },
    dispose(){
      if(dead)return disposal
      ++request;++session;++paint;dead=true;visible=false
      loading=retryOnShow=false
      dirty()
      loop.dispose();camera.dispose();rack.dispose()
      active=image=ctx=scene=onChange=onView=onHold=onSubmit=submit=View=surface=null
      disposal=poses.dispose()
      poses=null
      return disposal
    }
  }
}

// One vocabulary for the public input API, Stage, Ink and browser previews.
// Gesture and voice values are already resolved by the host. Never infer a
// second Enter from GlobalHook, a wake word or raw audio.
function semanticInput(type,value,profile='stage'){
  if(type==='key'){
    const gym=profile==='gym',live=profile==='dynamic'
    if(value==='Backspace')return {type:'back'}
    if(value==='Enter'||live&&(value==='Space'||value==='NumpadEnter'))return {type:'confirm'}
    if(value==='ArrowUp'||value==='ArrowDown'||live&&(value==='ArrowLeft'||value==='ArrowRight'))
      return {type:'swipe',value:value==='ArrowUp'||value==='ArrowLeft'?-1:1}
    if(gym&&['ArrowLeft','ArrowRight','Space','KeyP','KeyR'].includes(value))return {type:'shortcut',value}
    return null
  }
  if(type==='voice'&&['back','confirm','swipe'].includes(value?.type))
    return semanticInput(value.type,value.value,profile)
  if(type==='gesture')return value==='nod'?{type:'confirm'}:null
  if(type==='swipe'&&value!==1&&value!==-1)return null
  return ['tap','swipe','focus','confirm','back','voice'].includes(type)?{type,value}:null
}

// Dynamic has historically left native defaults intact. Gym and Stage
// cancel exactly those key releases they handled, including explicit Back.
function stageKeyUp(dispatch,event,page){
  if(!event||event.repeat||!semanticInput('key',event.code,page))return false
  if(!dispatch('key',event.code))return false
  if(page!=='dynamic'||event.code==='Backspace')event.preventDefault?.()
  return true
}

// A host can supply an explicit control id or a tap on the 480 x 352
// canvas (activate current focus). Keep applyKey as the one action table.
function stagePageInput(page,gym,type,value,clips){
  if(page.dead||page.blurred||(gym?!page.visible:page.hidden||!page.player))return false
  const action=semanticInput(type,value,gym?'gym':'dynamic')
  if(!action||page.handlingInput)return false
  ;({type,value}=action)
  page.handlingInput=true
  try{
    if(type==='back')return typeof page.onBack==='function'&&page.onBack()!==false
    if(type==='tap'){
      if(value?.id!=null)value=value.id
      else if(Number.isFinite(value?.x)&&Number.isFinite(value.y)&&
        value.x>=0&&value.y>=0&&value.x<480&&value.y<352)type='confirm'
      else return false
    }
    if(type==='focus'||type==='tap'||type==='voice'){
      const ids=gym?['sport','model','view','rotate','pause']:clips?.map(c=>c.id)
      const index=Number.isInteger(value)?value:ids?.indexOf(value)
      if(!ids||index<0||index>=ids.length)return false
      if(!gym){
        if(typeof page.player.select!=='function')return false
        page.player.select(index)
        return true
      }
      if(!page.gym)return false
      page.focus=index
      if(type==='focus'){page.hud(page.gym.status());return true}
      type='confirm'
    }
    const code=type==='confirm'?'Enter':type==='swipe'?(value===1?'ArrowDown':'ArrowUp'):value
    if(gym&&!page.gym&&code!=='Enter')return false
    page.applyKey({code,preventDefault(){}})
    return true
  }finally{page.handlingInput=false}
}

// Desktop shortcuts have narrower bindings than their corresponding Ink
// pages. The owner still decides which widget receives the action.
function browserKey(event,profile,handle){
  if(!event||event.repeat||event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return false
  const code=event.code
  if(!['Space','ArrowLeft','ArrowRight'].includes(code)&&
     !(profile==='gym'&&(code==='ArrowUp'||code==='ArrowDown')))return false
  const action=semanticInput('key',code,profile)
  if(!action||handle(action.type,action.value)===false)return false
  event.preventDefault?.()
  return true
}

//# sourceMappingURL=gym-engine.js.map
