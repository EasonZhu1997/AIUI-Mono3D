import {Headset} from '../../lib/orientation.js'

// Diagnostic input only. Two passes per six seconds, half a second at
// centre after each pass. The regular spatial build never imports this.
export function trajectoryPose(ms){
  const phase=ms%6000,fast=phase>=3000,t=phase%3000
  if(t>=2500)return [0,0,0,1]
  const a=2*Math.PI*t/2500,halfRad=Math.PI/360
  const x=(fast?2.4:1.1)*Math.sin(2*a)*halfRad
  const y=(fast?10.4:7)*Math.sin(a)*halfRad
  const z=(fast?6:3.5)*Math.sin(a)*halfRad
  const c=Math.cos,s=Math.sin
  return [s(x)*c(y)*c(z)-c(x)*s(y)*s(z),c(x)*s(y)*c(z)+s(x)*c(y)*s(z),
    c(x)*c(y)*s(z)-s(x)*s(y)*c(z),c(x)*c(y)*c(z)+s(x)*s(y)*s(z)]
}

export function trajectory(locale,notify,now){
  const head=new Headset({responsive:true})
  const labels={zh:['预热','轨迹回放'],en:['Warm-up','Replay'],fr:['Préparation','Relecture'],ja:['準備中','軌道再生']}[locale]
  let start,running
  return {
    start(){head.stop();head.recenter();start=now();running=false;notify(labels[0])},
    stop(){head.stop()},
    view(){
      const at=now(),ms=at-start-12000
      if(!running&&ms>=0&&head.origin){running=true;notify(labels[1])}
      head.read(trajectoryPose(running?ms:0),at,at)
      if(!head.origin)head.lock(at)
      return head.view(at)
    }
  }
}
