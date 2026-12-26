import {focalFor} from './mono3d.js'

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
    this.index=-1
    this.pointing=this.fired=false
    this.ray.fill(0)
    this.last=this.since=this.x=this.y=null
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
    return !!c&&c.visible&&!c.disposed
  }
  // Returns the confirmed id once per dwell, including id 0, or null.
  update(now,view){
    if(!this.available()||this.camera.paused||!Number.isFinite(now)){
      this.reset()
      return null
    }
    view??=this.camera.view()
    if(view.calibration!==this.camera.calibration||view.state!==this.camera.state)return null
    if(view.state!=='tracking'&&view.state!=='simulate'){
      if(this.pointing)this.reset()
      return null
    }
    if(this.last!=null&&(now<this.last||now-this.last>this.maxGapMs))this.reset()
    this.last=now
    const m=view.matrix
    // Inverse rotation of (0,0,-1) is (-m8,-m9,-m10). The pinhole
    // projection uses the same signs and visibility bound as reproject().
    if(m?.length!==12||!Number.isFinite(m[8])||!Number.isFinite(m[9])||
       !Number.isFinite(m[10])||m[10]<.24||m[3]!==0||m[7]!==0||m[11]!==0){
      this.reset()
      return null
    }
    this.x=240-this.focal*m[8]/m[10]
    this.y=176+this.focal*m[9]/m[10]
    this.ray[0]=-m[8]
    this.ray[1]=-m[9]
    this.ray[2]=-m[10]
    const index=this.hit(this.x,this.y,'gaze')
    if(!this.pointing||index!==this.index){
      this.index=index
      this.pointing=true
      this.fired=false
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
    if(!this.available())return false
    let i=this.index
    if(type==='back'){
      this.reset()
      this.onBack?.()
      return true
    }
    if(type==='tap'){
      if(!Number.isFinite(value?.x)||!Number.isFinite(value?.y))return false
      i=this.hit(value.x,value.y)
    }else if(type==='swipe'){
      const n=this.hotspots.length
      if(!n||(value!==1&&value!==-1))return false
      i=i<0?(value===1?0:n-1):(i+value+n)%n
    }else if(type==='voice'||type==='focus'){
      i=this.hotspots.findIndex(h=>h.id===value)
    }else if(type!=='confirm')return false
    if(i<0)return false
    this.index=i
    if(type==='focus'||type==='swipe')this.pointing=false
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
