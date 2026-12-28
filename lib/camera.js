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

// Submitted views must be rotations about one eye, in the current session.
// A reflected basis, a scaled forward row or an injected translation cannot
// qualify as a turn or as a gaze sample.
export function rotationView(camera,view,maxAge=250){
  if(!camera?.visible||camera.focused===false||camera.checkTracking?.(maxAge,view?.readAt)===false||camera.disposed||camera.paused||
     view?.calibration!==camera.calibration||view?.state!==camera.state||
     view.state!=='tracking'&&view.state!=='simulate')return false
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

export function turnTrigger({axis,degrees,dwellMs=650}){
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

export class SceneCamera {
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
    let last=null,session=this.calibration
    const reset=()=>{
      last=null
      session=this.calibration
      for(const s of states){s.since=null;s.fired=false}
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
      const gap=last!=null&&(now<last||now-last>250)
      last=now
      let winner=-1
      for(const [i,s] of states.entries()){
        const angle=turnDegrees(s.axis,view.matrix)*Math.sign(s.degrees)
        const threshold=Math.abs(s.degrees)
        // A real exit (up to one degree of hysteresis) rearms a held turn.
        if(angle<threshold-Math.min(1,threshold/4))s.fired=false
        if(gap||!(angle+1e-9>=threshold))s.since=null
        if(s.fired||!(angle+1e-9>=threshold))continue
        if(s.since==null)s.since=now
        if(now-s.since<s.dwellMs)continue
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
    const pose=unit(q)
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
      try{s.sensor.stop()}catch{}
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
      if(this.release()===this.calibration)this.state='unavailable'
    }
    s.read=e=>{
      if(this.session!==s)return
      try{
        const data=e&&(e.quaternion||e.x!=null)?e:s.sensor
        const q=unit(data.quaternion||[data.x,data.y,data.z,data.w])
        if(!q||data.timestamp!=null&&!Number.isFinite(data.timestamp))return
        const now=this.clock()
        if(this.session!==s)return
        // A new reading must not conceal a timeout between display frames.
        if(!Number.isFinite(now)||now<s.start||this.head.origin&&(now-this.head.last>=720||now<this.head.last))return s.fail()
        this.head.read(q,data.timestamp,now)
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
    if(this.state!=='tracking'||!s)return true
    let now
    try{now=this.clock()}catch{s.fail();return false}
    const age=now-this.head.last
    if(!(age>=0&&age<720))s.fail()
    // Keep rendering the held orientation up to the existing timeout,
    // without mistaking a frozen sensor for a deliberate continuous dwell.
    return s===this.session&&age<=maxAge&&
      (readAt==null||Number.isFinite(readAt)&&now>=readAt&&now-readAt<=maxAge)
  }
  view(){
    let matrix=this.state==='simulate'?this.simulated:forward
    if(this.session){
      const s=this.session
      let now
      try{now=this.clock()}catch{}
      if(!Number.isFinite(now)||now<s.start)s.fail()
      if(this.session!==s)return {matrix:forward,yaw:this.yaw,state:'fixed',calibration:this.calibration}
      if(!this.head.origin&&this.head.lock(now))this.state='tracking'
      const tracked=now>=this.head.last&&this.head.view(now)
      if(tracked)matrix=tracked
      else if(this.head.origin||now-this.session.start>3200)this.session.fail()
    }
    const view={matrix,yaw:this.yaw,state:this.state,calibration:this.calibration}
    if(this.state==='tracking')view.readAt=this.head.last
    return view
  }
  dispose(){this.disposed=true;this.hide()}
}
