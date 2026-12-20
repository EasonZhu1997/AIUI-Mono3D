// Fixed-view renderer for the 26-joint Misa example. MIT.
// One joint palette (1,248 bytes) lives below the 4 KiB data arena.
const rig:i32=1664
@inline function f(p:i32):f32{return load<f32>(p)}
// Source vertex layout: local xyz, unit normal, bone id, material luminance.
// Positions already include the fitted sleeve/cuff offsets.
function pose(input:i32,n:i32,keys:i32,vout:i32):void{
  for(let r=0;r<312;r++){
    let s:f32=(r&3)==3?0.0001:1.0/30000
    store<f32>(rig+r*4,f32(load<i16>(keys+r*2))*s)
  }
  const warmth=f(keys+624)
  let src=input,v=vout,run=groups
  const end=input+n*28
  while(src<end){
    const until=load<i32>(run)
    run+=4
    const j=rig+i32(load<u16>(src+24))*48
    const tone=i32(load<u16>(src+26))
    const edge:f32=tone<26?6:61,gloss:f32=tone<26?11:tone<90?43:15
    const a=f(j),b=f(j+4),c=f(j+8),d=f(j+16),e=f(j+20),g=f(j+24),h=f(j+32),k=f(j+36),l=f(j+40)
    const tx=f(j+12),ty=f(j+28),tz=f(j+44)
    do{
      let x=f(src),y=f(src+4),z=f(src+8)
      if(j==rig+96){
        if(tone==15){y+=(abs(x)*.32-.005)*warmth;x*=1+.15*warmth}
        else if(tone==18&&y>0)y+=(.039-abs(x)*.12)*warmth
      }
      const nx=f(src+12),ny=f(src+16),nz=f(src+20)
      const X=a*x+b*y+c*z+tx,Y=d*x+e*y+g*z+ty,Z=h*x+k*y+l*z+tz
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
      store<f32>(v+12,min<f32>(255,max<f32>(3,f32(tone)*(.49+.58*hit)+edge*rim2*rim2+gloss*s8*s8)))
      src+=28;v+=16
    }while(src<until)
  }
}

// Front-only scan conversion. Half-open rows give adjacent faces the same
// edge. The same half-open convention is used for columns.
@inline function tri(a:i32,b:i32,c:i32,depth:i32):void{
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
        store<u8>(1770000+(at>>>2),i32(l))
      }
      z+=zstep;l+=lstep;at+=4
    }while(at<last)
  }
}
function palette():void{
  for(let i=1;i<256;i++){
    store<i32>(3072+i*4,0xff000000|((i*94+127)/255<<16)|(i<<8)|((i*64+127)/255))
  }
}
function raster(depth:i32):void{
  memory.fill(depth,0,480*352*4)
  memory.fill(1770000,0,480*352)
  for(let at=triangles;at<triangles+4062*12;at+=12){
    tri(load<i32>(at),load<i32>(at+4),load<i32>(at+8),depth)
  }
}

// One arena, 42 Wasm pages. Additional poses are owned by the evictable JS
// cache. No rendered image, per-pose visibility list or light map is shipped.
const base:i32=4096, faces:i32=base+3551*28, keys:i32=faces+4062*6
const vertices:i32=base+971600, depthBase:i32=vertices+3551*16
const triangles:i32=1710000, groups:i32=triangles+4062*12
const compact:i32=1940000, rgba:i32=2000000, table:i32=2228224
export function begin():void{
  // Derive geometry addresses and joint/material runs once on the device.
  // These depend on the mesh alone. Every pose still skins all vertices.
  let next=groups
  for(let p=base;p<faces;){
    const id=load<u32>(p+24)
    if((id&65535)>=26||next>=1770000)unreachable()
    do{p+=28}while(p<faces&&load<u32>(p+24)==id)
    store<i32>(next,p)
    next+=4
  }
  for(let i=0;i<4062*3;i++){
    const v=i32(load<u16>(faces+i*2))
    if(v>=3551)unreachable()
    store<i32>(triangles+i*4,vertices+(v<<4))
  }
  palette()
  for(let i=0;i<65536;i++){
    const p=table+(i<<3)
    store<u32>(p,load<u32>(3072+((i&255)<<2)))
    store<u32>(p+4,load<u32>(3072+((i>>>8)<<2)))
  }
}
export function change(sample:i32,other:i32):i32{
  if(u32(sample)>=1350||u32(other)>=1350)unreachable()
  let a=keys+628*sample+6,b=keys+628*other+6,sum=0
  for(let j=0;j<78;j++,a+=8,b+=8)sum+=abs(i32(load<i16>(a))-i32(load<i16>(b)))
  return sum
}
export function render(sample:i32,x:i32,y:i32,w:i32,h:i32):i32{
  if(u32(sample)>=1350||u32(w)>480||u32(h)>352||u32(x)>480||u32(y)>352||
    x+w>480||y+h>352||w*h>51200||w%4!=0)unreachable()
  pose(base,3551,keys+628*sample,vertices)
  raster(depthBase)
  // Variable-length spans. Omit whole transparent blocks before and
  // after the silhouette. Index zero is always exactly transparent.
  let from=1770000+y*480+x,to=compact
  for(let i=0;i<h;i++){
    let start=from,stop=from+w
    while(start+8<=stop&&load<u64>(start)==0)start+=8
    while(start+8<=stop&&load<u64>(stop-8)==0)stop-=8
    if(start<stop){
      store<u16>(to,i*w+(start-from))
      store<u16>(to+2,stop-start)
      memory.copy(to+4,start,stop-start)
      to+=stop-start+4
    }
    from+=480
  }
  return to-compact
}
@inline function unpack(src:i32,p:i32,stop:i32):void{
  for(;src+8<=stop;src+=8,p+=32){
    const a=load<u32>(src),b=load<u32>(src+4)
    store<u64>(p,load<u64>(table+((a&65535)<<3)))
    store<u64>(p+8,load<u64>(table+((a>>>16)<<3)))
    store<u64>(p+16,load<u64>(table+((b&65535)<<3)))
    store<u64>(p+24,load<u64>(table+((b>>>16)<<3)))
  }
  if(src<stop){
    const a=load<u32>(src)
    store<u64>(p,load<u64>(table+((a&65535)<<3)))
    store<u64>(p+8,load<u64>(table+((a>>>16)<<3)))
  }
}
export function expand(bytes:i32,n:i32):void{
  if(u32(n)>51200||u32(bytes)>52608)unreachable()
  let src=compact,stop=compact+bytes
  memory.fill(rgba,0,n*4)
  while(src<stop){
    const at=i32(load<u16>(src)),len=i32(load<u16>(src+2))
    src+=4
    if(at+len>n||src+len>stop||len%4!=0)unreachable()
    unpack(src,rgba+(at<<2),src+len)
    src+=len
  }
}
