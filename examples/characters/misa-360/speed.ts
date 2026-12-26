// RG P40. Standard Misa 360 only. Keep kernel.ts as the independent oracle.
// Fixed lighting, full projection, identical f32 operation order and depth test.
import {init as setup,pose} from './kernel'

export {pose}
const vertices:i32=931,faces:i32=1000
export function init():void{
  if(load<i32>(8192)!=vertices||load<i32>(8196)!=faces)unreachable()
  setup()
}
const idx:i32=220000,depth:i32=280000,rgba:i32=960000
export function render(frame:i32,a:f32,b:f32,c:f32,d:f32,zoom:f32,w:i32,h:i32):i32{
  if(u32(w-1)>=480||u32(h-1)>=352)unreachable()
  project(pose(frame),a,b,c,d,zoom,w,h)
  memory.fill(depth,0,w*h*4);memory.fill(rgba,0,w*h*4)
  for(let at=idx;at<idx+faces*12;at+=12)face(load<i32>(at),load<i32>(at+4),load<i32>(at+8),w,h)
  return rgba
}
// Projected vertex layout: x, y, inverse depth and intensity.
@inline function f(p:i32):f32{return load<f32>(p)}
@inline function face(a:i32,b:i32,c:i32,W:i32,H:i32):void{
 let x=f(a),y=f(a+4),u=f(b),v=f(b+4),p=f(c),q=f(c+4)
 if((u-x)*(q-y)>=(p-x)*(v-y))return
 if(y>v){let o=a;a=b;b=o;let t=y;y=v;v=t;t=x;x=u;u=t}
 if(v>q){let o=b;b=c;c=o;let t=v;v=q;q=t;t=u;u=p;p=t}
 if(y>v){let o=a;a=b;b=o;let t=y;y=v;v=t;t=x;x=u;u=t}
 let line=max<i32>(0,i32(Mathf.ceil(y))),end=min<i32>(H,i32(Mathf.ceil(q)))
 if(line>=end)return
 const az=f(a+8),al=f(a+12),dz=f(c+8)-az,dl=f(c+12)-al
 if(az<=0||f(b+8)<=0||f(c+8)<=0)return
 const dy=q-y,dx=p-x,along=dx/dy,rel=(v-y)/dy,w=u-x-rel*dx
 if(abs(w)<.000001)return
 const zstep=(f(b+8)-az-dz*rel)/w,lstep=(f(b+12)-al-dl*rel)/w
 const top=(u-x)/(v-y),bottom=(p-u)/(q-v)
 // For an integer scanline, line < v iff line < ceil(v).
 const zs=dz/dy,ls=dl/dy,mid=i32(Mathf.ceil(v))
 for(;line<end;line++){
   const la=f32(line)-y,ax=x+along*la,bx=line<mid?x+top*la:u+bottom*(f32(line)-v)
   let lo=i32(Mathf.ceil(min<f32>(ax,bx))),hi=i32(Mathf.ceil(max<f32>(ax,bx)))
   if(lo<0)lo=0
   if(hi>W)hi=W
   if(lo>=hi)continue
   const off=f32(lo)-ax
   let z=az+zs*la+zstep*off,l=al+ls*la+lstep*off
   let at=(line*W+lo)<<2
   const limit=(line*W+hi)<<2
   // Four pixels per loop, then two and one. Constant Wasm memory
   // offsets avoid separate base additions. Do not reassociate z or l.
   const stop=limit-12
   if(at<stop)do{
     if(z>load<f32>(at,depth)){
       store<f32>(at,z,depth)
       store<u32>(at,load<u32>((i32(l)&255)<<2,3072),rgba)
     }
     z+=zstep;l+=lstep
     if(z>load<f32>(at,depth+4)){
       store<f32>(at,z,depth+4)
       store<u32>(at,load<u32>((i32(l)&255)<<2,3072),rgba+4)
     }
     z+=zstep;l+=lstep
     if(z>load<f32>(at,depth+8)){
       store<f32>(at,z,depth+8)
       store<u32>(at,load<u32>((i32(l)&255)<<2,3072),rgba+8)
     }
     z+=zstep;l+=lstep
     if(z>load<f32>(at,depth+12)){
       store<f32>(at,z,depth+12)
       store<u32>(at,load<u32>((i32(l)&255)<<2,3072),rgba+12)
     }
     z+=zstep;l+=lstep
     at+=16
   }while(at<stop)
   if(at+4<limit){
     if(z>load<f32>(at,depth)){
       store<f32>(at,z,depth)
       store<u32>(at,load<u32>((i32(l)&255)<<2,3072),rgba)
     }
     z+=zstep;l+=lstep
     if(z>load<f32>(at,depth+4)){
       store<f32>(at,z,depth+4)
       store<u32>(at,load<u32>((i32(l)&255)<<2,3072),rgba+4)
     }
     z+=zstep;l+=lstep;at+=8
   }
   if(at<limit){
     if(z>load<f32>(at,depth)){
       store<f32>(at,z,depth)
       store<u32>(at,load<u32>((i32(l)&255)<<2,3072),rgba)
     }
   }
 }
}
// Same 27-joint orbit as kernel.ts. The Live-only eye and smile are
// always zero and the secondary camera is identity after kernel.init().
const rig:i32=4096
@inline function project(src:i32,a:f32,b:f32,c:f32,d:f32,zoom:f32,w:i32,h:i32):void{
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
  skin(f32(w)*.5,f32(h)*.5,min<f32>(f32(h)/2.55,f32(w)/2.38)*5.6*zoom)
}

function skin(cx:f32,cy:f32,zoom:f32):void{
 let p=8208,v=153600
 const end=p+28*vertices

 while(p<end){
  const id=i32(load<u16>(p+24)),j=id==26?5504:rig+id*48
  const a=f(j),b=f(j+4),c=f(j+8),d=f(j+16),e=f(j+20),g=f(j+24),h=f(j+32),k=f(j+36),l=f(j+40)
  const tx=f(j+12),ty=f(j+28),tz=f(j+44)-5.6
  const lx:f32=-.47*a+.52*d+.70*h,ly:f32=-.47*b+.52*e+.70*k,lz:f32=-.47*c+.52*g+.70*l
  do{
   const x=f(p),y=f(p+4),z=f(p+8)
   const tone=i32(load<u16>(p+26))
   const inv:f32=-1/(h*x+k*y+l*z+tz),s=zoom*inv
   store<f32>(v,cx+(a*x+b*y+c*z+tx)*s)
   store<f32>(v+4,cy-(d*x+e*y+g*z+ty)*s)
   store<f32>(v+8,inv)
   const u=f(p+12),r=f(p+16),w=f(p+20)
   const diffuse=max<f32>(0,lx*u+ly*r+lz*w),front=h*u+k*r+l*w
   const rim=max<f32>(0,1-abs(front)),r2=rim*rim
   const spec=max<f32>(0,.66*diffuse+.42*front)
   const s2=spec*spec,s4=s2*s2,s8=s4*s4
   const light=f32(tone)*(.49+.58*diffuse)+(tone<26?<f32>6:61)*r2*r2+(tone<26?<f32>11:tone<90?<f32>43:15)*s8*s8
   store<f32>(v+12,min<f32>(255,max<f32>(3,light)))
   p+=28;v+=16
  }while(p<end&&load<u16>(p+24)==id)
 }
}
