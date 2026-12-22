// Misa 360 shares the tested z-buffer and lighting equations with Misa Live.
// A rigid orbit rotates the actor around its centre before lighting, leaving
// the eye at the origin. Never clamp the yaw to the warm-up field of view.
import {init as setup, skin, draw} from '../misa-live/live'
const track:i32=1664000,rig:i32=4096,cam:i32=5400
export function init():void{
  setup()
  memory.fill(cam,0,48)
  store<f32>(cam,1);store<f32>(cam+20,1);store<f32>(cam+40,1)
  store<f32>(rig+1248,0)
}
// 27 x row-major 3x4. Slot 17 and the former support-rail slot are thumbs.
export function pose(frame:i32):i32{
  if(u32(frame)>=1350)unreachable()
  return track+648*frame
}
export function render(frame:i32,a:f32,b:f32,c:f32,d:f32,zoom:f32,w:i32,h:i32):i32{
  const src=pose(frame)
  for(let j=0;j<27;j++){
    const k=src+j*24, dst=j==26?5504:rig+48*j
    for(let n=0;n<4;n++){
      const off=k+2*n, scale:f32=n==3?.0001:1.0/30000
      const x=f32(load<i16>(off))*scale
      const y=f32(load<i16>(off+8))*scale-(n==3?<f32>1.078:0)
      const z=f32(load<i16>(off+16))*scale
      const depth=-b*x+a*z, t=dst+4*n
      store<f32>(t,a*x+b*z)
      store<f32>(t+16,c*y-d*depth)
      store<f32>(t+32,d*y+c*depth)
    }
  }
  skin(f32(w)*.5,f32(h)*.5,min<f32>(f32(h)/2.55,f32(w)/2.38)*5.6*zoom,0,5.6,0)
  return draw(w,h)
}
