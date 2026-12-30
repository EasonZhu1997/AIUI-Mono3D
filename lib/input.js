import {focalFor} from './mono3d.js'
import {rotationView} from './camera.js'
import {semanticInput,stageKeyUp} from './stage-keys.js'
export {semanticInput,stageKeyUp}

export function sceneHotspots(hotspots,dwellMs=650){
  if(!Array.isArray(hotspots)||!Number.isFinite(dwellMs)||dwellMs<0)
    throw RangeError('Invalid hotspots')
  const ids=new Set()
  return Array.from(hotspots,({id,x,y,width,height,dwellMs:delay=dwellMs})=>{
    if(!(Number.isSafeInteger(id)||typeof id==='string'&&id.length)||ids.has(id)||
       ![x,y,width,height,delay].every(Number.isFinite)||width<=0||height<=0||
       x<0||y<0||x+width>480||y+height>352||delay<0)
      throw RangeError('Invalid hotspot')
    ids.add(id)
    return {id,x,y,width,height,dwellMs:delay}
  })
}

// Hotspots live in the unrotated 480 x 352 reference image, in priority
// order. Head pointing is a single ray from the eye, never a translation.
// Feed the view already used for rendering to avoid a second sensor read.
export class GazeController {
  constructor({camera,hotspots,focal=focalFor(),dwellMs=650,maxGapMs=250,dwellConfirm=true,pick,onConfirm,onBack}={}){
    if(typeof camera?.view!=='function'||!Array.isArray(hotspots)||
       !Number.isFinite(focal)||focal<=0||!Number.isFinite(dwellMs)||dwellMs<0||
       !Number.isFinite(maxGapMs)||maxGapMs<=0||maxGapMs>720||typeof dwellConfirm!=='boolean'||
       [pick,onConfirm,onBack].some(f=>f!=null&&typeof f!=='function'))
      throw RangeError('Invalid gaze controller')
    this.hotspots=sceneHotspots(hotspots,dwellMs)
    this.camera=camera
    this.focal=focal
    this.maxGapMs=maxGapMs
    this.dwellConfirm=dwellConfirm
    this.pick=pick
    this.onConfirm=onConfirm
    this.onBack=onBack
    this.ray=new Float64Array(3)
    this.reset()
  }
  reset(){
    this.calibration=this.camera?.calibration
    this.revision=(this.revision??0)+1
    this.index=this.latched=-1
    this.readAt=this.firstRead=null
    this.elapsed=0
    this.pointing=this.fired=false
    this.ray.fill(0)
    this.last=this.since=this.x=this.y=null
  }
  // Signal loss breaks dwell, but is not evidence that a held target
  // was actually left. Keep a fired latch across short invalid samples.
  loseRay(){
    const latch=this.fired?this.index:this.latched
    this.reset()
    this.latched=latch
  }
  get focus(){
    if(!this.available())return null
    return this.hotspots[this.index]?.id??null
  }
  get dwellProgress(){
    if(!this.available()||!this.dwellConfirm||!this.pointing||this.index<0||this.last==null)return 0
    if(this.fired)return 1
    return this.elapsed===0?0:this.elapsed/this.hotspots[this.index].dwellMs
  }
  hit(x,y,source='tap'){
    // Optional picking uses the latest submitted screen, already rotated
    // by the camera. Its gaze ray goes through the centre of that image.
    let id
    if(this.pick){
      if(source==='gaze'){x=240;y=176}
      if(!(x>=0&&x<480&&y>=0&&y<352))return -1
      try{id=this.pick(x,y,source)}catch(error){this.reset();throw error}
      if(id==null||this.calibration!==this.camera?.calibration)return -1
    }
    for(let i=0;i<this.hotspots.length;i++){
      const h=this.hotspots[i]
      if((!this.pick||id===h.id)&&x>=h.x&&x<h.x+h.width&&y>=h.y&&y<h.y+h.height)return i
    }
    return -1
  }
  available(){
    const c=this.camera
    if(this.calibration!==c?.calibration){
      // A failed sensor must drop its ray, but a keyboard focus chosen
      // in this exact session can still be confirmed without a sensor.
      const keep=!this.pointing&&c?.state==='unavailable'&&this.calibration===c.failedCalibration
      const index=this.index
      this.reset()
      if(keep)this.index=index
    }
    return !!c&&c.visible&&c.focused!==false&&!c.disposed
  }
  // Returns the confirmed id once per dwell, including id 0, or null.
  update(now,view){
    if(this.busy)return null
    this.busy=true
    try{return this.sample(now,view)}finally{this.busy=false}
  }
  sample(now,view){
    if(!this.available()||this.camera.paused){
      this.reset()
      return null
    }
    if(!Number.isFinite(now)){
      if(this.pointing)this.loseRay()
      return null
    }
    view??=this.camera.view()
    if(!rotationView(this.camera,view,this.maxGapMs)){
      if(this.pointing)this.loseRay()
      return null
    }
    const tracked=view.state==='tracking',at=tracked?view.readAt:now
    const repeat=tracked&&at===this.readAt
    if(this.last!=null&&(now<this.last||now-this.last>this.maxGapMs||
        tracked&&(at<this.readAt||at-this.readAt>this.maxGapMs))){
      if(tracked)this.loseRay()
      else this.reset()
    }
    this.last=now
    this.readAt=view.readAt
    const m=view.matrix
    // Inverse rotation of (0,0,-1) is (-m8,-m9,-m10). The pinhole
    // projection uses the same signs and visibility bound as reproject().
    if(m[10]<.24){
      this.reset()
      return null
    }
    this.x=240-this.focal*m[8]/m[10]
    this.y=176+this.focal*m[9]/m[10]
    this.ray[0]=-m[8]
    this.ray[1]=-m[9]
    this.ray[2]=-m[10]
    const token=this.revision,index=this.hit(this.x,this.y,'gaze')
    if(token!==this.revision||!this.camera||this.calibration!==this.camera.calibration)return null
    if(!this.pointing||index!==this.index){
      // A tap or resolved voice confirmation can beat the first sample.
      // Keep its latch for the same region until the ray actually exits.
      this.fired=index>=0&&(index===this.latched||index===this.index&&this.fired)
      this.latched=-1
      this.index=index
      this.pointing=true
      this.since=now
      this.firstRead=at
      this.elapsed=0
    }else if(!repeat){
      // The sensor may stop between two frames, or the first view may
      // arrive late. Only count time supported by both observations.
      this.elapsed=Math.min(now-this.since,at-this.firstRead)
    }
    // Even a zero-delay head target needs a second observation. An
    // explicitly supplied simulator pose retains its immediate semantics.
    if(!this.dwellConfirm||index<0||this.fired||tracked&&at===this.firstRead||
       this.elapsed<this.hotspots[index].dwellMs)return null
    this.fired=true
    const id=this.focus
    this.onConfirm?.(id,'dwell')
    return id
  }
  // Semantic host events. Voice accepts an already resolved hotspot id.
  // Explicit controls also work when orientation is unavailable or fixed.
  dispatch(type,value){
    if(this.busy)return false
    const action=semanticInput(type,value)
    if(!action)return false
    this.busy=true
    try{return this.applyInput(action.type,action.value)}finally{this.busy=false}
  }
  applyInput(type,value){
    if(this.camera?.checkTracking?.(this.maxGapMs,this.readAt)===false&&this.pointing)this.loseRay()
    if(!this.available())return false
    let i=this.index
    if(type==='back'){
      this.reset()
      return this.onBack?.()!==false
    }
    if(type==='tap'){
      if(!Number.isFinite(value?.x)||!Number.isFinite(value?.y))return false
      const token=this.revision
      i=this.hit(value.x,value.y)
      if(token!==this.revision||this.calibration!==this.camera?.calibration)return false
    }else if(type==='swipe'){
      const n=this.hotspots.length
      if(!n||(value!==1&&value!==-1))return false
      i=i<0?(value===1?0:n-1):(i+value+n)%n
    }else if(type==='voice'||type==='focus'){
      i=this.hotspots.findIndex(h=>h.id===value)
    }else if(type!=='confirm')return false
    if(i<0)return false
    this.index=i
    if(type==='focus'||type==='swipe')this.fired=this.pointing=false
    else{
      this.fired=true
      this.onConfirm?.(this.focus,type)
    }
    return true
  }
  dispose(){
    this.camera=this.pick=this.onConfirm=this.onBack=null
    this.hotspots.length=0
    this.reset()
  }
}

// ---- Rokid Ring (AIUI 0.22). Optional, opt-in, no effect unless wired. ----
// A normal Page receives gestures through onRingEvent(event). Each gesture
// arrives twice (keydown, keyup) with the same code and parameters. Handle
// keyup only, and call preventDefault() synchronously, in the same call,
// only for a gesture the Page actually consumed. A host older than 0.22
// never calls onRingEvent, so a Page that merely defines the hook is unchanged.
export const RING_GESTURES=Object.freeze(['Swipe','Tap','DoubleTap','Snap','Fist','Pinch','DrawCircle'])
// Swipe moves focus, Tap confirms, Fist goes back. DoubleTap keeps the
// platform default (back / close on the root page) and the rest have none.
export const defaultRingMap=Object.freeze({Swipe:'swipe',Tap:'confirm',Fist:'back'})
const ringActions=['swipe','confirm','back']
const ringDirection={left:-1,counterclockwise:-1,right:1,clockwise:1}

export function checkRingMap(map){
  if(!map||typeof map!=='object'||Array.isArray(map))throw RangeError('Invalid ring map')
  for(const [code,rule] of Object.entries(map)){
    if(!RING_GESTURES.includes(code)||typeof rule!=='function'&&!ringActions.includes(rule))
      throw RangeError('Invalid ring map')
    if(rule==='swipe'&&code!=='Swipe'&&code!=='DrawCircle')throw RangeError('Invalid ring map')
  }
  return map
}

// Pure. Returns {type,value?} for semanticInput/dispatch, or null when the
// event is not a completed, mapped gesture.
export function ringAction(event,map=defaultRingMap){
  if(!event||event.type!=='keyup'||typeof event.code!=='string'||!Object.hasOwn(map,event.code))return null
  const rule=map[event.code]
  if(typeof rule==='function'){
    const action=rule(event),known=action&&semanticInput(action.type,action.value)
    return known?known.value===undefined?{type:known.type}:known:null
  }
  if(rule==='swipe'){
    const value=ringDirection[event.parameters?.direction]
    return value?{type:'swipe',value}:null
  }
  return ringActions.includes(rule)?{type:rule}:null
}

// target: anything with dispatch(type,value)->boolean (GazeController,
// a Stage, a scene player). preventDefault() is called only when the
// target consumed the action, so an unavailable target leaves the platform
// default (scroll, back) alone.
export function createRingInput(target,{map=defaultRingMap}={}){
  if(typeof target?.dispatch!=='function')throw TypeError('Ring input needs a dispatch target')
  checkRingMap(map)
  let busy=false,disposed=false
  return {
    handle(event){
      if(disposed||busy)return false
      const action=ringAction(event,map)
      if(!action)return false
      busy=true
      try{if(target.dispatch(action.type,action.value)!==true)return false}finally{busy=false}
      event.preventDefault?.()
      return true
    },
    dispose(){disposed=true;target=null}
  }
}

// XR session path. A session that was granted 'rokid-ring' delivers the
// controller as an XRInputSource and reports one completed selection as
// 'select' (selectstart/selectend are ignored). It carries no gesture
// code, so the only action is confirm. A source is accepted only while
// it is in session.inputSources, which drops a disconnected controller.
// Returns null when the session has no event interface.
export function ringSelectInput(session,target,{onSource}={}){
  if(typeof session?.addEventListener!=='function'||typeof session.removeEventListener!=='function'||
     typeof target?.dispatch!=='function')return null
  let live=true,busy=false
  const sources=()=>{
    try{return Array.from(session.inputSources??[])}catch{return []}
  }
  const select=event=>{
    const source=event?.inputSource
    if(!live||busy||!source||!sources().includes(source))return
    busy=true
    try{
      if(target.dispatch('confirm')===true)onSource?.(source)
    }finally{busy=false}
  }
  session.addEventListener('select',select)
  return {
    get sources(){return sources()},
    dispose(){
      if(!live)return
      live=false
      try{session.removeEventListener('select',select)}catch{}
      target=null
    }
  }
}
