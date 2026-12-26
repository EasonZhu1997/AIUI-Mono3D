// Mono3D's stock Misa rasterizer owns projection, lighting, skinning,
// depth and RGBA. This adapter reconstructs rigid Songfeng world poses.
import {init as setup,skin,draw} from '../misa-live/live'
const motion:i32=isDefined(MISA_RETINA)?5800000:1664000, camera:i32=5400, pose:i32=6000
let ready:bool=false
@inline function begin(j:i32):i32{return motion+load<i32>(motion+j*4)}
export function init():void{
  if(ready)return
  setup()
  // Lift the cloth and hair midtones while retaining the dark rim and eyes.
  for(let i=1;i<256;i++){
    const g=i32(Mathf.round(0.55*f32(i)+0.45*Mathf.sqrt(f32(i)*255)))
    store<i32>(3072+4*i,0xff000000|((g*90/255)<<16)|(g<<8)|(g*43/255))
  }
  store<f32>(camera,1);store<f32>(camera+20,1);store<f32>(camera+40,1)
  for(let j=0;j<27;j++){
    const end=begin(j+1)
    for(let p=begin(j)+16;p<end;p+=2)store<u16>(p,load<u16>(p)+load<u16>(p-16))
  }
  ready=true
}
@inline function blend(p:i32,t:f32):f32{
  const a=f32(load<i16>(p))
  return a+(f32(load<i16>(p+16))-a)*t
}
export function sample(frame:i32):i32{
  if(!ready||u32(frame)>=9450)unreachable()
  for(let j=0;j<27;j++){
    let lo=begin(j),hi=begin(j+1)-16
    while(hi-lo>16){
      const mid=lo+(((hi-lo)>>5)<<4)
      if(i32(load<u16>(mid))<=frame)lo=mid
      else hi=mid
    }
    const start=i32(load<u16>(lo)),t=f32(frame-start)/f32(i32(load<u16>(hi))-start)
    const x=blend(lo+2,t),y=blend(lo+4,t),z=blend(lo+6,t),w=blend(lo+8,t)
    const s:f32=2/(x*x+y*y+z*z+w*w),dst=pose+j*48
    store<f32>(dst,1-s*(y*y+z*z));store<f32>(dst+4,s*(x*y-z*w));store<f32>(dst+8,s*(x*z+y*w))
    store<f32>(dst+16,s*(x*y+z*w));store<f32>(dst+20,1-s*(x*x+z*z));store<f32>(dst+24,s*(y*z-x*w))
    store<f32>(dst+32,s*(x*z-y*w));store<f32>(dst+36,s*(y*z+x*w));store<f32>(dst+40,1-s*(x*x+y*y))
    store<f32>(dst+12,blend(lo+10,t)/16000)
    store<f32>(dst+28,blend(lo+12,t)/16000)
    store<f32>(dst+44,blend(lo+14,t)/16000)
  }
  return pose
}
// Accept the exact 27 compact world transforms as well as decoded keys.
export function render(c:f32,s:f32,scale:f32):i32{
  if(!ready||!(scale>0&&scale<=141))unreachable()
  for(let j=0;j<27;j++){
    const src=pose+48*j,dst=j==26?5504:4096+48*j
    for(let i=0;i<16;i+=4){
      const x=load<f32>(src+i), y=load<f32>(src+i+16), z=load<f32>(src+i+32)
      store<f32>(dst+i,c*x+s*z)
      store<f32>(dst+i+16,i==12?y-<f32>1.06:y)
      store<f32>(dst+i+32,c*z-s*x)
    }
  }
  if(isDefined(MISA_RETINA)){
    skin(480,344,scale*11.2,0,5.6,0)
    return draw(960,704)
  }
  skin(240,172,scale*5.6,0,5.6,0)
  return draw(480,352)
}
