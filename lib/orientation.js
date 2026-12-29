// Calibrate once from a stable set of real samples. The only movement is rotation
// about the wearer's eye, so the scene never gains artificial translation.
export function unitQuaternion(q){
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
export function cameraMatrix([a,b,c,d],[u,v,r,t]){
  // Inverse current orientation composed with the orientation of the starting ray.
  const x=t*a-u*d-v*c+r*b, y=t*b+u*c-v*d-r*a;
  const z=t*c-u*b+v*a-r*d, w=t*d+u*a+v*b+r*c;
  return [1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w),0,
    2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w),0,
    2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y),0];
}
export class Headset{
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
