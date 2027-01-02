// Optional Gym / Eye R2 pass. All state belongs to the Wasm instance.
// The low byte selects the outline palette entry, then key, fill, left and contact.
export let lightMode:i32=isDefined(MISA_LIGHT)?MISA_LIGHT:0
export function setLightV1(mode:i32):void{
  if(u32(mode)>4095)unreachable()
  lightMode=mode
}

// Use transformed normals, before palette mapping. Both callers preserve
// the scaled blink joints (0 and 1). Fill alone keeps the stock key and gloss.
@inline export function shade(tone:i32,nx:f32,ny:f32,front:f32,r2:f32,original:f32):f32{
  const side=(lightMode&1024)?-nx:nx
  const fill:f32=(lightMode&512)?.32*min<f32>(1,max<f32>(0,-.76*side-.14*ny+.635*front)):0
  if(!(lightMode&256))return original+f32(tone)*fill*(tone<26?<f32>.30:1)
  const key=min<f32>(1,max<f32>(0,.791*side+.512*ny+.335*front))
  const spec=min<f32>(1,max<f32>(0,.66*key+.42*front))
  const s2=spec*spec,s4=s2*s2,s8=s4*s4
  const lit=f32(tone)*(.39+.91*key+fill)+(tone<26?<f32>6:42)*r2*r2+
    (tone<26?<f32>10:tone<90?<f32>36:14)*s8*s8
  return tone<26?.70*original+.30*lit:lit
}

const depth:i32=280000,rgba:i32=isDefined(MISA_RETINA)?3000000:960000
const scale:i32=isDefined(MISA_RETINA)?2:1
@inline function f(p:i32):f32{return load<f32>(p)}

// Nearest side only. The scene and rope are drawn later with their own
// depth tests. In the eye region avoid tracing a second bright spectacle rim.
function outline(w:i32,h:i32,step:i32):void{
  let l=f32(w),r:f32=0,t=f32(h*step),b:f32=0,eyes:f32=-100,brow=f32(h*step)
  const end=153600+16*load<i32>(8192)
  for(let p=153600,k=8208;p<end;p+=16,k+=28){
    const x=f(p),y=f(p+4)
    l=min(l,x);r=max(r,x);t=min(t,y);b=max(b,y)
    if(load<u16>(k+24)<2){
      eyes=max(eyes,y)
      brow=min(brow,y)
    }
  }
  // Clip before conversion, including reduced camera sizes and off-axis views.
  const x0=i32(max(f32(scale),min(f32(w),l))),x1=i32(min(f32(w-scale),max<f32>(0,r+1)))
  const y0=i32(max(f32(scale),min(f32(h),t/f32(step)))),y1=i32(min(f32(h-scale),max<f32>(0,b/f32(step)+1)))
  const level=lightMode&255,body=load<u32>(3072+4*level)
  const head=load<u32>(3072+4*min(84,level)),stride=w*4
  for(let y=y0;y<y1;y++){
    const upper=f32(y*step)<eyes+9*f32(scale)
    const glasses=upper&&f32(y*step)>brow-9*f32(scale)
    const ink=upper?head:body
    const stop=(y*w+x1)*4
    for(let i=(y*w+x0)*4;i<stop;i+=4){
      const z=load<f32>(i,depth)
      if(!z)continue
      const near=z*(<f32>1/1.025)
      if(load<f32>(i,depth-4)<near||load<f32>(i,depth+4)<near||
         load<f32>(i-stride,depth)<near||load<f32>(i+stride,depth)<near||
         (scale==2&&(load<f32>(i,depth-8)<near||load<f32>(i,depth+8)<near||
           load<f32>(i-stride*2,depth)<near||load<f32>(i+stride*2,depth)<near))){
        if(!glasses||load<u8>(i,rgba+1)>=48)store<u32>(i,ink,rgba)
      }
    }
  }
}

// R2's upload bounds must include the contact pixels even when no mesh
// vertex reaches them. Cleared on every pass, including a return to stock.
export let glowLeft:i32=480,glowRight:i32=-1,glowTop:i32=352,glowBottom:i32=-1

// Project each shoe onto the virtual floor along world up. Gym keeps world
// Y in its rig. R2 subtracts the eye height and applies pitch before skinning.
function foot(slot:i32,w:i32,h:i32,step:i32,cx:f32,cy:f32,focal:f32,
              ux:f32,uy:f32,uz:f32,eyeR2:bool):void{
  const joint=4096+48*slot
  const norm=Mathf.sqrt(ux*ux+uy*uy)
  if(!(norm>.001))return
  const cos=uy/norm,sin=ux/norm
  let sx:f32=0,sy:f32=0,xx:f32=0,yy:f32=0,weight:f32=0,peak:f32=0
  const end=8208+28*load<i32>(8192)
  for(let p=8208,v=153600;p<end;p+=28,v+=16){
    if(load<u16>(p+24)!=slot)continue
    const x=f(p),y=f(p+4),z=f(p+8)
    const ry=f(joint+16)*x+f(joint+20)*y+f(joint+24)*z+f(joint+28)
    const height:f32=eyeR2?1.078+uy*ry+uz*(f(joint+32)*x+f(joint+36)*y+f(joint+40)*z+f(joint+44)):ry
    if(!(height<.047))continue
    const pressure=min<f32>(1,(.047-height)/.027)
    const delta=height*f(v+8),denom:f32=1+uz*delta
    if(!(f(v+8)>0&&denom>0))return
    const px=(f(v)-cx-ux*focal*delta)/denom
    const py=(f(v+4)-cy+uy*focal*delta)/denom
    if(!(abs(px)<=f32(w)&&abs(py)<=f32(h*step)))return
    // Fit only the part of the sole near the floor. A raised heel
    // must not drag the contact patch away from the planted toe.
    const u=cos*px+sin*py,vv=cos*py-sin*px
    sx+=pressure*u;sy+=pressure*vv
    xx+=pressure*u*u;yy+=pressure*vv*vv
    weight+=pressure;peak=max(peak,pressure)
  }
  if(!(peak>.1))return
  const gain:f32=57*peak,u=sx/weight,v=sy/weight
  const rx=min<f32>(36*f32(scale),5*f32(scale)+Mathf.sqrt(max<f32>(0,2*(xx/weight-u*u))))
  const ry:f32=3.5*f32(scale)
  const base=v+.5*f32(scale)+Mathf.sqrt(max<f32>(0,yy/weight-v*v))
  const x=cx+cos*u-sin*base,y=cy+sin*u+cos*base
  const dx0=abs(cos)*rx+abs(sin)*ry,dy0=abs(cos)*ry+abs(sin)*rx
  const x0=max(0,i32(x-dx0)),x1=min(w-1,i32(x+dx0))
  const y0=max(0,i32(y-dy0)/step),y1=min(h-1,i32(y+dy0)/step)
  for(let j=y0;j<=y1;j++){
    const py=f32(j*step)-y
    for(let i=x0;i<=x1;i++){
      const p=(j*w+i)*4
      if(load<u32>(p,rgba)||load<u32>(p,depth))continue
      const px=f32(i)-x
      const dx=(cos*px+sin*py)/rx,dy=(cos*py-sin*px)/ry
      const g=i32(gain*(<f32>1-dx*dx-dy*dy)+.5)
      if(g<7)continue
      store<i32>(p,0xff000000|((g/3)<<16)|(g<<8)|(g/6),rgba)
      glowLeft=min(glowLeft,i);glowRight=max(glowRight,i)
      glowTop=min(glowTop,j);glowBottom=max(glowBottom,j)
    }
  }
}

export function finishLight(w:i32,h:i32,step:i32,cx:f32,cy:f32,focal:f32,
                            ux:f32,uy:f32,uz:f32,eyeR2:bool):void{
  glowLeft=w;glowRight=-1;glowTop=h;glowBottom=-1
  if(lightMode&255)outline(w,h,step)
  if(lightMode&2048){
    foot(19,w,h,step,cx,cy,focal,ux,uy,uz,eyeR2)
    foot(22,w,h,step,cx,cy,focal,ux,uy,uz,eyeR2)
  }
}
