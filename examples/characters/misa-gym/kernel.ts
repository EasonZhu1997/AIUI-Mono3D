// Reuse the Live mesh, lights and depth plane. World segments and coach
// share the same orbit, eye rotation, projection and depth comparison.
import {init as setup,skin,draw} from '../misa-live/live'
import {finishLight} from '../misa-live/lighting'
const pose:i32=6000,cam:i32=5400,depth:i32=280000,rgba:i32=isDefined(MISA_RETINA)?3000000:960000
const width:i32=isDefined(MISA_RETINA)?960:480,height:i32=isDefined(MISA_RETINA)?704:352
const cx:f32=isDefined(MISA_RETINA)?480:240
const focal:f32=isDefined(MISA_RETINA)?1276.8:638.4,dist:f32=5.6,eye:f32=1.06,cy:f32=isDefined(MISA_RETINA)?346:173
let c:f32=1,s:f32=0
@inline function f(p:i32):f32{return load<f32>(p)}
export function abi():i32{return 1}
export function init():void{
  setup()
  for(let i=1;i<256;i++){
    const g=i32(Mathf.round(.58*f32(i)+.42*Mathf.sqrt(f32(i)*255)))
    store<i32>(3072+4*i,0xff000000|((g*90/255)<<16)|(g<<8)|(g*43/255))
  }
}

// For finite endpoints the *original rounded integer* is monotone in i.
// Find its first crossing, including the truncation toward zero near -1.
function crossing(x:f32,d:f32,n:f32,limit:i32,lo:i32,hi:i32):i32{
  const up=d>0
  while(lo<hi){
    const mid=(lo+hi)>>1
    if((i32(x+d*(f32(mid)/n)+.5)<limit)==up)lo=mid+1
    else hi=mid
  }
  return lo
}
@inline function clip(x:f32,d:f32,n:f32,last:f32,size:i32,lo:i32,hi:i32):i32{
  // The second endpoint at t=1 is never sampled. Use the actual last
  // rounded coordinate to avoid false crossings on a fully visible line.
  const a=i32(x+.5),b=i32(x+d*last+.5)
  if(d>0){
    if(a<0)lo=crossing(x,d,n,0,lo,hi)
    if(b>=size)hi=crossing(x,d,n,size,lo,hi)
  }else{
    if(a>=size)lo=crossing(x,d,n,size,lo,hi)
    if(b<0)hi=crossing(x,d,n,0,lo,hi)
  }
  return lo|(hi<<16)
}
// Project both endpoints before stepping screen pixels in inverse depth.
function segment(x:f32,y:f32,z:f32,u:f32,v:f32,w:f32,g:i32):void{
  const ax=c*x+s*z,ay=y-eye,az=c*z-s*x-dist
  const bx=c*u+s*w,by=v-eye,bz=c*w-s*u-dist
  const a=-(f(cam+32)*ax+f(cam+36)*ay+f(cam+40)*az)
  const b=-(f(cam+32)*bx+f(cam+36)*by+f(cam+40)*bz)
  if(!(a>.15&&b>.15)||max(a,b)<4.05)return
  const x0=cx+focal*(f(cam)*ax+f(cam+4)*ay+f(cam+8)*az)/a
  const y0=cy-focal*(f(cam+16)*ax+f(cam+20)*ay+f(cam+24)*az)/a
  const x1=cx+focal*(f(cam)*bx+f(cam+4)*by+f(cam+8)*bz)/b
  const y1=cy-focal*(f(cam+16)*bx+f(cam+20)*by+f(cam+24)*bz)/b
  if(max(x0,x1)<0||max(y0,y1)<0||min(x0,x1)>=f32(width)||min(y0,y1)>=f32(height))return
  const steps=i32(min<f32>(4096,Mathf.ceil(max(abs(x1-x0),abs(y1-y0)))))
  if(isDefined(MISA_RETINA))g=min<i32>(255,g+37)
  const color=0xff000000|((g/3)<<16)|(g<<8)|(g/6)
  // Keep short runs (especially the cord) and overflow on the scalar path.
  // The two 16-bit fields can hold both ends of a 4096-step segment.
  if(isDefined(MISA_CLIP_SEGMENTS)&&steps>=16){
    const dx=x1-x0,dy=y1-y0,n=f32(steps)
    if(isFinite(dx)&&isFinite(dy)){
      const last=f32(steps-1)/n
      const h=clip(x0,dx,n,last,width,0,steps)
      const v=clip(y0,dy,n,last,height,h&65535,h>>>16)
      for(let i=v&65535;i<(v>>>16);i++){
        const t=f32(i)/n
        const px=i32(x0+dx*t+.5),py=i32(y0+dy*t+.5)
        const at=(px+py*width)*4,d=(<f32>1-t)/a+t/b
        if(d>load<f32>(at,depth)){
          store<f32>(at,d,depth)
          store<u32>(at,color,rgba)
        }
      }
      return
    }
  }
  for(let i=0;i<steps;i++){
    const t=f32(i)/f32(steps)
    const px=i32(x0+(x1-x0)*t+.5),py=i32(y0+(y1-y0)*t+.5)
    if(u32(px)>=u32(width)||u32(py)>=u32(height))continue
    const at=(px+py*width)*4,d=(<f32>1-t)/a+t/b
    if(d>f(depth+at)){
      store<f32>(depth+at,d)
      store<u32>(rgba+at,color)
    }
  }
}
@inline function grip(j:i32,i:i32):f32{
  const p=pose+48*j+i*16
  return f(p+12)-.063*f(p+4)
}
function cord(angle:f32):void{
  const x=grip(7,0),y=grip(7,1),z=grip(7,2)
  const dx=grip(14,0)-x,dy=grip(14,1)-y,dz=grip(14,2)-z
  const a=Mathf.cos(angle),b=Mathf.sin(angle)
  let u=x,v=y,w=z
  for(let i=1;i<=52;i++){
    const t=f32(i)/52
    const height=(<f32>1.21-.18*a)*Mathf.sin(t*3.14159265)
    const X=x+dx*t-.19*Mathf.sin(t*6.2831853)
    const Y=y+dy*t-height*a
    const Z=z+dz*t-height*b
    segment(u,v,w,X,Y,Z,i<4||i>49?237:158)
    u=X;v=Y;w=Z
  }
}
export function render(cosine:f32,sine:f32,n:i32,rope:f32):i32{
  if(u32(n)>380)unreachable()
  c=cosine;s=sine
  for(let j=0;j<27;j++){
    const slot=j==17?26:j==26?27:j
    const src=pose+slot*48,dst=j==26?5504:4096+j*48
    for(let i=0;i<16;i+=4){
      const x=f(src+i),z=f(src+i+32)
      store<f32>(dst+i,c*x+s*z)
      store<f32>(dst+i+16,f(src+i+16))
      store<f32>(dst+i+32,c*z-s*x)
    }
  }
  skin(cx,cy,focal,eye,dist,0)
  draw(width,height)
  if(isDefined(MISA_LIGHT))finishLight(width,height,1,cx,cy,focal,f(cam+4),f(cam+20),f(cam+36),false)
  for(let i=0;i<n;i++){
    const p=269336+i*28
    segment(f(p),f(p+4),f(p+8),f(p+12),f(p+16),f(p+20),min<i32>(255,max<i32>(1,i32(f(p+24)))))
  }
  if(rope>=0)cord(rope)
  return rgba
}
