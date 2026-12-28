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
  constructor({camera,hotspots,focal=focalFor(),dwellMs=650,maxGapMs=250,pick,onConfirm,onBack}={}){
    if(typeof camera?.view!=='function'||!Array.isArray(hotspots)||
       !Number.isFinite(focal)||focal<=0||!Number.isFinite(dwellMs)||dwellMs<0||
       !Number.isFinite(maxGapMs)||maxGapMs<=0||maxGapMs>720||
       [pick,onConfirm,onBack].some(f=>f!=null&&typeof f!=='function'))
      throw RangeError('Invalid gaze controller')
    this.hotspots=sceneHotspots(hotspots,dwellMs)
    this.camera=camera
    this.focal=focal
    this.maxGapMs=maxGapMs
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
    this.readAt=null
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
  get focus(){return this.hotspots[this.index]?.id??null}
  get dwellProgress(){
    if(!this.pointing||this.index<0||this.last==null)return 0
    if(this.fired)return 1
    return (this.last-this.since)/this.hotspots[this.index].dwellMs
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
    if(this.calibration!==c?.calibration)this.reset()
    return !!c&&c.visible&&c.focused!==false&&!c.disposed
  }
  // Returns the confirmed id once per dwell, including id 0, or null.
  update(now,view){
    if(this.busy)return null
    this.busy=true
    try{return this.sample(now,view)}finally{this.busy=false}
  }
  sample(now,view){
    if(!this.available()||this.camera.paused||!Number.isFinite(now)){
      this.reset()
      return null
    }
    view??=this.camera.view()
    if(!rotationView(this.camera,view,this.maxGapMs)){
      if(this.pointing)this.loseRay()
      return null
    }
    if(this.last!=null&&(now<this.last||now-this.last>this.maxGapMs))this.reset()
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
    }
    if(index<0||this.fired||now-this.since<this.hotspots[index].dwellMs)return null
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
