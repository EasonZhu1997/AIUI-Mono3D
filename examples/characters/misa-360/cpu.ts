// RG R2. Specialization of speed.ts for the dedicated eye-v3 surface.
// Full projection. Optional lighting never alters positions or the depth test.
import {init as setup,pose} from './kernel'

import {visible} from '../misa-eye-v3/sides'
import {scan} from '../misa-live/turn'
import {lightMode,shade,finishLight,glowLeft,glowRight,glowTop,glowBottom} from '../misa-live/lighting'
export {pose}
const vertices:i32=869,faces:i32=1000
export function init():void{
  if(load<i32>(8192)!=vertices||load<i32>(8196)!=faces)unreachable()
  if(isDefined(MISA_MISS)&&(load<u32>(2818048)!=0x31584f42||load<u32>(2818052)!=32000))unreachable()
  if(isDefined(MISA_ORBIT)&&load<u32>(141536)!=0x3142524f)unreachable()
  if(isDefined(MISA_TURN_MASK)){
    let h:u32=2166136261
    for(let i=248384;i<262912;i++)h=(h^load<u8>(i))*16777619
    if(h!=0x7dfb8c3e)unreachable()
  }
  if(isDefined(MISA_OCCLUSION)){
    let h:u32=2166136261
    for(let i=262912;i<277312;i++)h=(h^load<u8>(i))*16777619
    for(let i=1635840;i<1664000;i++)h=(h^load<u8>(i))*16777619
    for(let i=141536;i<153568;i++)h=(h^load<u8>(i))*16777619
    if(h!=0x1f2050fa)unreachable()
  }
  setup()
}
const idx:i32=220000,depth:i32=280000,rgba:i32=960000
export function render(frame:i32,a:f32,b:f32,c:f32,d:f32,zoom:f32,w:i32,h:i32):i32{
  if(u32(w-1)>=480||u32(h-1)>=352)unreachable()
  wide=w!=480||h!=352
  project(pose(frame),a,b,c,d,zoom,w,h)
  // The optional half-row entry compiles this source a second time.
  // Keep the full loop free of run-time stride checks and mutable mode.
  if(isDefined(MISA_HALF_ROWS)){
    if(wide)return 0
    memory.fill(depth,0,480*176*4);memory.fill(rgba,0,480*176*4)
  }else{
    memory.fill(depth,0,w*h*4);memory.fill(rgba,0,w*h*4)
  }
  // Walk set bits in the same order as the source mesh, without touching
  // hidden faces. Other cameras keep both sides of every triangle.
  // A build-only ID pass collects winning face indices without any pruning.
  let codes=0,sectorWord=0,fineCodes=0,fineWord=0
  let mask=isDefined(MISA_CLASSIFY)?0:visible(a,b,c,d,zoom,w,h,frame)
  if(!isDefined(MISA_CLASSIFY)&&!mask&&w==480&&h==352&&c==1&&d==0&&(zoom==<f32>.95||zoom==<f32>1.025)&&abs(a*a+b*b-1)<.000001){
    mask=sector(a,b,frame)
    // The two-scale Jog proof only refines moving sectors. Never touch
    // a fixed mask, another pose, or an arbitrary full-mesh camera.
    if(isDefined(MISA_TURN_MASK)&&u32(frame-900)<150){
      codes=248384+((frame-900)<<5)
      sectorWord=253184+(((mask-202768)&4095)>>5)
    }
    // The finer proof only covers the default moving camera. Each code
    // represents one complete pose row and one 32-face source word.
    if(isDefined(MISA_OCCLUSION)&&frame>=900&&zoom==<f32>.95){
      const base=frame<1050?202768:232000
      fineCodes=262912+((frame-900)<<5)
      fineWord=(frame<1050?1635840:141536)+(((mask-base)&4095)>>5)
    }
    // Only refine a moving R2 sector. Keep the exact camera, pose,
    // fixed-view masks, clipping, ties and 1.025x path unchanged.
    if(isDefined(MISA_ORBIT)&&zoom==<f32>.95){
      const row=frame-load<i32>(141540),count=load<i32>(141544)
      if(u32(row)<u32(count)){
        const groups=load<i32>(141548),part=row*groups/count
        const block=groups==32?2818048+(part<<12):part==0?141568:248384+((part-1)<<12)
        mask=block+((mask-load<i32>(141552))&4095)
      }
    }
  }
  // Opt in only in the experimental B build. Keep the original mask as
  // an upper bound even when a 3-row union crosses a motion quarter.
  let extra=0
  if(isDefined(MISA_MISS)&&zoom==<f32>1.025&&mask!=0){
    if(mask==65536)extra=2818056+(frame/3)*128
    else if(mask==68352)extra=2818056+(50+(frame-900)/3)*128
    else if(frame>=900&&frame<1050&&b>0&&abs(a)<=.21&&mask>=202768){
      // Only the three original side sectors. Never substitute a rotation.
      const k=((mask-202768)&4095)>>7
      if(k>=7&&k<=9)extra=2818056+((k-5)*50+(frame-900)/3)*128
    }
  }
  for(let group=0;group<32;group++){
    let bits=mask?load<u32>(mask+group*4):(group==31?255:0xffffffff)
    if(isDefined(MISA_MISS)&&extra)bits&=load<u32>(extra+group*4)
    if(isDefined(MISA_TURN_MASK)&&codes)
      bits&=load<u32>(sectorWord+(i32(load<u8>(codes+group))<<7))
    if(isDefined(MISA_OCCLUSION)&&fineCodes)
      bits&=load<u32>(fineWord+(i32(load<u8>(fineCodes+group))<<7))
    while(bits){
      const i=(group<<5)+i32(ctz(bits))
      bits&=bits-1
      const at=idx+i*12
      face(load<i32>(at),load<i32>(at+4),load<i32>(at+8),w,h,i+1)
    }
  }
  if(isDefined(MISA_LIGHT)){
    const focal=min<f32>(f32(h)/2.55,f32(w)/2.38)*5.6*zoom
    finishLight(w,isDefined(MISA_HALF_ROWS)?176:h,isDefined(MISA_HALF_ROWS)?2:1,
      f32(w)*.5,f32(h)*.5,focal,0,c,d,true)
    if(glowLeft<144||glowRight>=336){
      wide=true
      if(isDefined(MISA_HALF_ROWS))return 0
    }
  }
  return rgba
}
// Projected vertex layout: x, y, inverse depth and intensity.
@inline function f(p:i32):f32{return load<f32>(p)}
// Optional alternative to trapping f32-to-i32 conversions inside the span.
// Round exactly as before, THEN add 3*2^22 (f32 bits 0x4b400000). On
// [2^23,2^24] adjacent integers have adjacent representations. Subtraction
// recovers the integer exactly, including negative edges. The palette uses
// only its low byte. Outliers and NaNs keep the original conversion/trap.
@inline function spanEdge(x:f32):i32{
 const v=Mathf.ceil(x)
 if(isDefined(MISA_BIASED_CONVERSION)&&abs(v)<=4194304)
   return reinterpret<i32>(v+12582912)-0x4b400000
 return i32(v)
}
@inline function paletteIndex(light:f32):i32{
 if(isDefined(MISA_BIASED_CONVERSION)&&abs(light)<4194304)
   return reinterpret<i32>(Mathf.trunc(light)+12582912)&255
 return i32(light)&255
}
@inline function face(a:i32,b:i32,c:i32,W:i32,H:i32,id:i32):void{
 let x=f(a),y=f(a+4),u=f(b),v=f(b+4),p=f(c),q=f(c+4)
 if(y>v){let o=a;a=b;b=o;let t=y;y=v;v=t;t=x;x=u;u=t}
 if(v>q){let o=b;b=c;c=o;let t=v;v=q;q=t;t=u;u=p;p=t}
 if(y>v){let o=a;a=b;b=o;let t=y;y=v;v=t;t=x;x=u;u=t}
 let line=max<i32>(0,load<i32>(a-108000)),end=min<i32>(H,load<i32>(c-108000))
 if(isDefined(MISA_HALF_ROWS))line=(line+1)&~1
 if(line>=end)return
 const az=f(a+8),al=f(a+12),dz=f(c+8)-az,dl=f(c+12)-al
 if(az<=0||f(b+8)<=0||f(c+8)<=0)return
 const dy=q-y,dx=p-x,along=dx/dy,rel=(v-y)/dy,w=u-x-rel*dx
 if(abs(w)<.000001)return
 const zstep=(f(b+8)-az-dz*rel)/w,lstep=(f(b+12)-al-dl*rel)/w
 const top=(u-x)/(v-y),bottom=(p-u)/(q-v)
 // For an integer scanline, line < v iff line < ceil(v).
 const zs=dz/dy,ls=dl/dy,mid=load<i32>(b-108000)
 if(isDefined(MISA_TURN)&&!wide&&x==x&&u==u&&p==p&&y>=1&&q<=352&&
    abs(al)<=255&&abs(dl)<=255&&abs(lstep)<=1000){
   if(isDefined(MISA_TURN_MASK)||w>0)scan(line,mid,end,x,y,u,v,along,top,bottom,az,zs,zstep,al,ls,lstep,true)
   else scan(line,mid,end,x,y,u,v,along,top,bottom,az,zs,zstep,al,ls,lstep,false)
   return
 }
 for(;line<end;line+=isDefined(MISA_HALF_ROWS)?2:1){
   const la=f32(line)-y,ax=x+along*la,bx=line<mid?x+top*la:u+bottom*(f32(line)-v)
   let lo=spanEdge(ax),hi=spanEdge(bx)
   if(lo==hi)continue
   if(lo>hi){const swap=lo;lo=hi;hi=swap}
   if(wide){
     if(lo<0)lo=0
     if(hi>W)hi=W
     if(lo>=hi)continue
   }
   const off=f32(lo)-ax
   let z=az+zs*la+zstep*off,l=al+ls*la+lstep*off
   let at=(line*(isDefined(MISA_HALF_ROWS)?240:W)+lo)<<2
   if(hi-lo==1){
     if(z>load<f32>(at,depth)){
       store<f32>(at,z,depth)
       store<u32>(at,isDefined(MISA_CLASSIFY)?id:load<u32>(paletteIndex(l)<<2,3072),rgba)
     }
     continue
   }
   const limit=at+((hi-lo)<<2)
   // Four pixels per loop, then two and one. Constant Wasm memory
   // offsets avoid separate base additions. Do not reassociate z or l.
   const stop=limit-12
   if(at<stop)do{
     if(z>load<f32>(at,depth)){
       store<f32>(at,z,depth)
       store<u32>(at,isDefined(MISA_CLASSIFY)?id:load<u32>(paletteIndex(l)<<2,3072),rgba)
     }
     z+=zstep;l+=lstep
     if(z>load<f32>(at,depth+4)){
       store<f32>(at,z,depth+4)
       store<u32>(at,isDefined(MISA_CLASSIFY)?id:load<u32>(paletteIndex(l)<<2,3072),rgba+4)
     }
     z+=zstep;l+=lstep
     if(z>load<f32>(at,depth+8)){
       store<f32>(at,z,depth+8)
       store<u32>(at,isDefined(MISA_CLASSIFY)?id:load<u32>(paletteIndex(l)<<2,3072),rgba+8)
     }
     z+=zstep;l+=lstep
     if(z>load<f32>(at,depth+12)){
       store<f32>(at,z,depth+12)
       store<u32>(at,isDefined(MISA_CLASSIFY)?id:load<u32>(paletteIndex(l)<<2,3072),rgba+12)
     }
     z+=zstep;l+=lstep
     at+=16
   }while(at<stop)
   if(at+4<limit){
     if(z>load<f32>(at,depth)){
       store<f32>(at,z,depth)
       store<u32>(at,isDefined(MISA_CLASSIFY)?id:load<u32>(paletteIndex(l)<<2,3072),rgba)
     }
     z+=zstep;l+=lstep
     if(z>load<f32>(at,depth+4)){
       store<f32>(at,z,depth+4)
       store<u32>(at,isDefined(MISA_CLASSIFY)?id:load<u32>(paletteIndex(l)<<2,3072),rgba+4)
     }
     z+=zstep;l+=lstep;at+=8
   }
   if(at<limit){
     if(z>load<f32>(at,depth)){
       store<f32>(at,z,depth)
       store<u32>(at,isDefined(MISA_CLASSIFY)?id:load<u32>(paletteIndex(l)<<2,3072),rgba)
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
   const sx=cx+(a*x+b*y+c*z+tx)*s
   store<f32>(v,sx)
   if(abs(sx-240)>95)wide=true
   const sy=cy-(d*x+e*y+g*z+ty)*s
   store<f32>(v+4,sy)
   store<i32>(v-108000,i32(Mathf.ceil(sy)))
   store<f32>(v+8,inv)
   const u=f(p+12),r=f(p+16),w=f(p+20)
   const diffuse=max<f32>(0,lx*u+ly*r+lz*w),front=h*u+k*r+l*w
   const rim=max<f32>(0,1-abs(front)),r2=rim*rim
   const spec=max<f32>(0,.66*diffuse+.42*front)
   const s2=spec*spec,s4=s2*s2,s8=s4*s4
   let light=f32(tone)*(.49+.58*diffuse)+(tone<26?<f32>6:61)*r2*r2+(tone<26?<f32>11:tone<90?<f32>43:15)*s8*s8
   if(isDefined(MISA_LIGHT)&&id>=2&&(lightMode&768))light=shade(tone,a*u+b*r+c*w,d*u+e*r+g*w,front,r2,light)
   store<f32>(v+12,min<f32>(255,max<f32>(3,light)))
   p+=28;v+=16
  }while(p<end&&load<u16>(p+24)==id)
 }
}

// Optional native upload view. Both full resolution buffers remain intact.
// A guarded band covers all projected vertices or the caller uses the full plane.
let wide:bool=false
export function band():i32{
  if(wide)return 0
  const output=2540000
  let src=rgba+144*4,dst=output
  for(let y=0;y<352;y++){
    memory.copy(dst,src,192*4)
    src+=480*4;dst+=192*4
  }
  return output
}

// Pack the exact post-raster rectangle for a dedicated, fixed size Page.
// A one-pixel margin covers both rounded scan edges. No position snapping.
export function present(frame:i32,a:f32,b:f32,c:f32,d:f32,z:f32,save:bool):i32{
  render(frame,a,b,c,d,z,480,352)
  if(!save)return band()
  let left:f32=480,right:f32=0,top:f32=352,bottom:f32=0
  for(let p=153600;p<153600+869*16;p+=16){
    const x=f(p),y=f(p+4)
    left=min<f32>(left,x);right=max<f32>(right,x)
    top=min<f32>(top,y);bottom=max<f32>(bottom,y)
  }
  if(isDefined(MISA_LIGHT)){
    left=min(left,f32(glowLeft));right=max(right,f32(glowRight))
    top=min(top,f32(glowTop));bottom=max(bottom,f32(glowBottom))
  }
  if(left<1||right>479||top<1||bottom>351)return band()
  const l=i32(left)-1,r=i32(right)+2,t=i32(top)-1,bm=i32(bottom)+2
  const width=(r-l)*4
  if(width*(bm-t)>192*352*4)return band()
  store<i32>(74000,l);store<i32>(74004,t)
  store<i32>(74008,width/4);store<i32>(74012,bm-t)
  let dst=2540000
  for(let y=t;y<bm;y++){
    memory.copy(dst,rgba+4*(y*480+l),width)
    dst+=width
  }
  return 74000
}

// 32 conservative sectors. The selected mask only prunes faces, never changes
// the trigonometric values supplied to project() or the scan converter.
@inline function sector(a:f32,b:f32,frame:i32):i32{
  const x=abs(a),y=abs(b),t=min<f32>(x,y)/max<f32>(x,y)
  let k=t<.09849140335716425?0:t<.3033466836073424?1:t<.5345111359507916?2:t<.8206787908286602?3:4
  if(y>x)k=8-k
  if(a<0)k=16-k
  if(b<0)k=(-k)&31
  const clip=min<i32>(frame/150,7),part=(frame-clip*150)*4/(clip==7?300:150)
  const base=clip<4?76000+clip*16384:clip<7?170000+(clip-4)*16384:232000
  return base+(part<<12)+(k<<7)
}
