// Single-channel 3D mesh rasterizer for Misa. One mutable colour plane, one z-buffer.
// All addresses are byte offsets in the module's fixed heap.
import {scan} from './turn'
import {lightMode,shade} from './lighting'
const rig:i32=4096,cam:i32=5400,base:i32=8192
const vert:i32=153600,idx:i32=220000,depth:i32=280000,rgba:i32=isDefined(MISA_RETINA)?3000000:960000
@inline function f(p:i32):f32{return load<f32>(p)}
let n:i32=0,m:i32=0
export function init():i32{
 n=load<i32>(base);m=load<i32>(base+4)
 if(u32(n)>4062||u32(m)>4110||n<=0||m<=0)unreachable()
 let keys=base+16+28*n,rest=(keys+6*m+3)&~3
 if(rest+1248>vert||load<i32>(base+8)!=keys-base||load<i32>(base+12)!=rest-base)unreachable()
 for(let k=0;k<n;k++)if(load<u16>(base+40+28*k)>26)unreachable()
 for(let k=0;k<m*3;k++){
  let i=i32(load<u16>(keys+2*k))
  if(i>=n)unreachable()
  store<i32>(idx+k*4,vert+(i<<4))
 }
 for(let i=1;i<256;i++)store<i32>(3072+i*4,0xff000000|((i*94+127)/255<<16)|(i<<8)|((i*64+127)/255))
 return rest
}
export function key(sample:i32):void{
 if(u32(sample)>=300)unreachable()
 let k=1664000+sample*628
 for(let i=0;i<312;i++){
   let scale:f32=(i&3)==3?.0001:1.0/30000
   store<f32>(rig+i*4,f32(load<i16>(k+i*2))*scale)
 }
 store<f32>(rig+1248,f(k+624))
}
export function skin(cx:f32,cy:f32,zoom:f32,eye:f32,dist:f32,angle:f32):void{
 const ct:f32=1-.5*angle*angle,st:f32=angle*(1-angle*angle/6)
 const h0=f(cam),h1=f(cam+4)*ct-f(cam+8)*st,h2=f(cam+4)*st+f(cam+8)*ct
 const h4=f(cam+16),h5=f(cam+20)*ct-f(cam+24)*st,h6=f(cam+20)*st+f(cam+24)*ct
 const h8=f(cam+32),h9=f(cam+36)*ct-f(cam+40)*st,h10=f(cam+36)*st+f(cam+40)*ct
 let p=base+16,v=vert
 const end=p+28*n
 const smile=f(rig+1248)
 while(p<end){
  const id=i32(load<u16>(p+24)),j=id==26?5504:rig+id*48
  const a=f(j),b=f(j+4),c=f(j+8),d=f(j+16),e=f(j+20),g=f(j+24),h=f(j+32),k=f(j+36),l=f(j+40)
  const tx=f(j+12),ty=f(j+28)-eye,tz=f(j+44)-dist
  // Each rigid joint gets one camera and one set of local lighting directions.
  const ax=h0*a+h1*d+h2*h,ay=h0*b+h1*e+h2*k,az=h0*c+h1*g+h2*l,at=h0*tx+h1*ty+h2*tz
  const bx=h4*a+h5*d+h6*h,by=h4*b+h5*e+h6*k,bz=h4*c+h5*g+h6*l,bt=h4*tx+h5*ty+h6*tz
  const dx=h8*a+h9*d+h10*h,dy=h8*b+h9*e+h10*k,dz=h8*c+h9*g+h10*l,dt=h8*tx+h9*ty+h10*tz
  const lx:f32=-.47*a+.52*d+.70*h,ly:f32=-.47*b+.52*e+.70*k,lz:f32=-.47*c+.52*g+.70*l
  do{
   let x=f(p),y=f(p+4),z=f(p+8)
   const tone=i32(load<u16>(p+26))
   if(id==2){
    if(tone==15){y+=(abs(x)*.32-.005)*smile;x*=1+.15*smile}
    else if(tone==18&&y>0)y+=(.039-abs(x)*.12)*smile
   }
   const inv:f32=-1/(dx*x+dy*y+dz*z+dt),s=zoom*inv
   store<f32>(v,cx+(ax*x+ay*y+az*z+at)*s)
   store<f32>(v+4,cy-(bx*x+by*y+bz*z+bt)*s)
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
@inline function face(a:i32,b:i32,c:i32,W:i32,H:i32):void{
 let x=f(a),y=f(a+4),u=f(b),v=f(b+4),p=f(c),q=f(c+4)
 // Optional open meshes use the same depth test on both sides.
 if(!isDefined(MISA_DOUBLE_SIDED)&&(u-x)*(q-y)>=(p-x)*(v-y))return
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
 const zs=dz/dy,ls=dl/dy
 if(isDefined(MISA_TURN)&&W==480&&H==352&&x>=1&&x<=479&&u>=1&&u<=479&&p>=1&&p<=479&&
    y>=1&&q<=352&&v==v&&abs(al)<=255&&abs(dl)<=255&&abs(lstep)<=1000){
   const mid=i32(Mathf.ceil(v))
   if(w>0)scan(line,mid,end,x,y,u,v,along,top,bottom,az,zs,zstep,al,ls,lstep,true)
   else scan(line,mid,end,x,y,u,v,along,top,bottom,az,zs,zstep,al,ls,lstep,false)
   return
 }
 for(;line<end;line++){
   const la=f32(line)-y,lb=f32(line)-v,ax=x+along*la,bx=lb<0?x+top*la:u+bottom*lb
   const left=i32(Mathf.ceil(min(ax,bx))),right=i32(Mathf.ceil(max(ax,bx)))
   if(left==right)continue
   let lo=max<i32>(0,left),hi=min<i32>(W,right)
   if(lo>=hi)continue
   const off=f32(lo)-ax
   let z=az+zs*la+zstep*off,l=al+ls*la+lstep*off
   // Two adjacent samples per iteration. Keep the depth comparison and
   // interpolation order identical, including the odd pixel at the right.
   let at=(line*W+lo)<<2,last=at+((hi-lo)<<2)
   while(at+4<last){
     if(z>f(depth+at)){
       store<f32>(depth+at,z)
       store<u32>(rgba+at,load<u32>(3072+((i32(l)&255)<<2)))
     }
     z+=zstep;l+=lstep
     if(z>f(depth+4+at)){
       store<f32>(depth+4+at,z)
       store<u32>(rgba+4+at,load<u32>(3072+((i32(l)&255)<<2)))
     }
     z+=zstep;l+=lstep;at+=8
   }
   if(at<last&&z>f(depth+at)){
     store<f32>(depth+at,z)
     store<u32>(rgba+at,load<u32>(3072+((i32(l)&255)<<2)))
   }
 }
}
export function draw(W:i32,H:i32):i32{
 if(isDefined(MISA_RETINA)){
   if(W!=960||H!=704)unreachable()
 }else if(u32(W)>480||u32(H)>352||W<=0||H<=0)unreachable()
 memory.fill(depth,0,W*H*4);memory.fill(rgba,0,W*H*4)
 for(let at=idx;at<idx+12*m;at+=12)face(load<i32>(at),load<i32>(at+4),load<i32>(at+8),W,H)
 return rgba
}
