// Fixed-view renderer for the 26-joint Misa example. MIT.
// One joint palette (1,248 bytes) lives below the 4 KiB data arena.
const rig:i32=1664
@inline function f(p:i32):f32{return load<f32>(p)}
// Source vertex layout: local xyz, unit normal, bone id, material luminance.
// Positions already include the fitted sleeve/cuff offsets.
export function pose(input:i32,n:i32,keys:i32,vout:i32):void{
  for(let r=0;r<312;r++){
    let s:f32=(r&3)==3?0.0001:1.0/30000
    store<f32>(rig+r*4,f32(load<i16>(keys+r*2))*s)
  }
  const warmth=f(keys+624)
  for(let i=0;i<n;i++){
    const src=input+i*28, v=vout+(i<<4), j=rig+i32(load<u16>(src+24))*48
    const tone=i32(load<u16>(src+26))
    let x=f(src),y=f(src+4),z=f(src+8)
    if(j==rig+96){
      if(tone==15){y+=(abs(x)*.32-.005)*warmth;x*=1+.15*warmth}
      else if(tone==18&&y>0)y+=(.039-abs(x)*.12)*warmth
    }
    const nx=f(src+12),ny=f(src+16),nz=f(src+20)
    const a=f(j),b=f(j+4),c=f(j+8),d=f(j+16),e=f(j+20),g=f(j+24),h=f(j+32),k=f(j+36),l=f(j+40)
    const X=a*x+b*y+c*z+f(j+12),Y=d*x+e*y+g*z+f(j+28),Z=h*x+k*y+l*z+f(j+44)
    // The calibrated front camera is constant throughout a movement.
    const iz:f32=1/(-(Y*.07991469651460648+Z*.9968017339706421-4.749405860900879))
    const zoom:f32=533*iz
    store<f32>(v,239.5+X*zoom)
    store<f32>(v+4,175.5-(Y*.9951524138450623-Z*.10048658400774002-.9558053612709045)*zoom)
    store<f32>(v+8,iz)
    const r=a*nx+b*ny+c*nz,u=d*nx+e*ny+g*nz,w=h*nx+k*ny+l*nz
    const hit=max<f32>(0,-.47*r+.52*u+.70*w)
    const rim=max<f32>(0,1-abs(w)), spec=max<f32>(0,-.32*r+.34*u+.88*w)
    const rim2=rim*rim,s2=spec*spec,s8=s2*s2*s2*s2
    const edge:f32=tone<26?6:61,gloss:f32=tone<26?11:tone<90?43:15
    store<f32>(v+12,min<f32>(255,max<f32>(3,f32(tone)*(.49+.58*hit)+edge*rim2*rim2+gloss*s8*s8)))
  }
}

// Front-only scan conversion. Half-open rows give adjacent faces the same
// edge. The same half-open convention is used for columns.
@inline function tri(a:i32,b:i32,c:i32,depth:i32,out:i32):void{
  let x=f(a),y=f(a+4),u=f(b),v=f(b+4),p=f(c),q=f(c+4)
  if((u-x)*(q-y)>=(p-x)*(v-y))return
  if(y>v){let o=a;a=b;b=o;let t=y;y=v;v=t;t=x;x=u;u=t}
  if(v>q){let o=b;b=c;c=o;let t=v;v=q;q=t;t=u;u=p;p=t}
  if(y>v){let o=a;a=b;b=o;let t=y;y=v;v=t;t=x;x=u;u=t}
  let line=max<i32>(0,i32(Mathf.ceil(y))),end=min<i32>(352,i32(Mathf.ceil(q)))
  if(line>=end)return
  const az=f(a+8),al=f(a+12),dz=f(c+8)-az,dl=f(c+12)-al
  const dy=q-y,dx=p-x,along=dx/dy,rel=(v-y)/dy,w=u-x-rel*dx
  if(abs(w)<.000001)return
  const zstep=(f(b+8)-az-dz*rel)/w,lstep=(f(b+12)-al-dl*rel)/w
  const top=(u-x)/(v-y),bottom=(p-u)/(q-v)
  for(;line<end;line++){
    const la=f32(line)-y,lb=f32(line)-v,ax=x+along*la,bx=lb<0?x+top*la:u+bottom*lb
    let lo=max<i32>(0,i32(Mathf.ceil(min(ax,bx)))),hi=min<i32>(480,i32(Mathf.ceil(max(ax,bx))))
    if(lo>=hi)continue
    const t=la/dy,off=f32(lo)-ax
    let z=az+dz*t+zstep*off,l=al+dl*t+lstep*off
    let at=(line*480+lo)<<2,last=at+((hi-lo)<<2)
    do{
      if(z>f(depth+at)){
        store<f32>(depth+at,z)
        store<i32>(out+at,load<i32>((i32(l)&255)<<2,3072))
      }
      z+=zstep;l+=lstep;at+=4
    }while(at<last)
  }
}
export function begin():void{
  for(let i=1;i<256;i++){
    store<i32>(3072+i*4,0xff000000|((i*94+127)/255<<16)|(i<<8)|((i*64+127)/255))
  }
}
export function raster(verts:i32,indices:i32,n:i32,depth:i32,out:i32):void{
  memory.fill(depth,0,480*352*4)
  memory.fill(out,0,480*352*4)
  let at=indices
  for(let i=0;i<n;i++){
    const a=verts+(i32(load<u16>(at))<<4)
    const b=verts+(i32(load<u16>(at+2))<<4)
    const c=verts+(i32(load<u16>(at+4))<<4)
    tri(a,b,c,depth,out)
    at+=6
  }
}
