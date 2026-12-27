// A single eye-space transform for every object. Sensor input and manual orbit
// are independent. A simulator supplies samples explicitly, never via a global.
import {Headset,cameraMatrix} from './orientation.js'

const forward=Object.freeze([1,0,0,0,0,1,0,0,0,0,1,0])
function orientationSensor(){
  if(typeof AbsoluteOrientationSensor!=='function')return null
  return new AbsoluteOrientationSensor({frequency:60})
}
function unit(q){
  if(!q||q.length!==4||!Array.from(q).every(Number.isFinite))return null
  const n=Math.hypot(...q)
  if(n<.2||n>3)return null
  return Array.from(q,x=>x/n)
}

export class SceneCamera {
  constructor({sensor=orientationSensor,clock=()=>Date.now(),simulation=false}={}){
    this.make=sensor
    this.clock=clock
    this.simulation=simulation
    this.head=new Headset({responsive:true})
    this.mode=this.state='fixed'
    this.calibration=0
    this.visible=this.paused=this.disposed=false
    this.yaw=0
    this.session=null
    this.simulated=forward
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
    const pose=unit(q)
    if(this.mode!=='simulate'||!pose||this.disposed)return false
    this.simulated=cameraMatrix([0,0,0,1],pose)
    return true
  }
  show(){
    if(!this.disposed&&!this.visible){this.visible=true;this.recenter()}
  }
  hide(){this.visible=false;this.release()}
  pause(value=true){
    if(this.paused===!!value||this.disposed)return
    this.paused=!!value
    this.recenter()
  }
  release(){
    // Invalidate dwell time and borrowed views even when a pause/recenter
    // happens entirely between two interaction samples.
    this.calibration++
    const s=this.session
    this.session=null
    if(s){
      try{s.sensor.removeEventListener('reading',s.read)}catch{}
      try{s.sensor.removeEventListener('error',s.fail)}catch{}
      try{s.sensor.stop()}catch{}
    }
    this.head.stop()
    this.head.recenter()
    this.state='fixed'
    this.simulated=forward
  }
  recenter(){
    this.release()
    if(this.disposed||!this.visible)return
    if(this.mode==='simulate'){this.state='simulate';return}
    if(this.paused||this.mode!=='head')return
    const s={start:this.clock()}
    this.session=s
    s.fail=()=>{
      if(this.session!==s)return
      this.release()
      this.state='unavailable'
    }
    s.read=e=>{
      if(this.session!==s)return
      try{
        const data=e&&(e.quaternion||e.x!=null)?e:s.sensor
        const q=unit(data.quaternion||[data.x,data.y,data.z,data.w])
        if(!q||data.timestamp!=null&&!Number.isFinite(data.timestamp))return
        this.head.read(q,data.timestamp,this.clock())
      }catch{s.fail()}
    }
    try{
      s.sensor=this.make()
      if(!s.sensor)return s.fail()
      this.state='calibrating'
      s.sensor.addEventListener('reading',s.read)
      s.sensor.addEventListener('error',s.fail)
      s.sensor.start()
    }catch{s.fail()}
  }
  view(){
    let matrix=this.state==='simulate'?this.simulated:forward
    if(this.session){
      const now=this.clock()
      if(!this.head.origin&&this.head.lock(now))this.state='tracking'
      const tracked=this.head.view(now)
      if(tracked)matrix=tracked
      else if(this.head.origin||now-this.session.start>3200)this.session.fail()
    }
    return {matrix,yaw:this.yaw,state:this.state,calibration:this.calibration}
  }
  dispose(){this.disposed=true;this.hide()}
}
