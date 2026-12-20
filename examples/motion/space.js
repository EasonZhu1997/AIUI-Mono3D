// Offline Space coach. A little antenna and a dark visor follow the public
// Space runner in skills/aiui-mono3d. Units are pixels in orthographic view.
// Render lit capsules with a depth buffer. No GLB, canvas or font required.
export const width=256,height=280
export function greens(){
  const p=new Uint8Array(1024)
  for(let i=1;i<=255;i++){
    p[4*i]=Math.round(.18*i+Math.max(0,i-205)*1.8)
    p[4*i+1]=i;p[4*i+2]=Math.round(.59*i);p[4*i+3]=255
  }
  return p
}
export function actor(motion,t){
  const {sin,cos,min,max,sqrt,PI}=Math
  const a=2*PI*t, swing=sin(a),rise=(1-cos(a))*.5
  const yaw=motion===0?.28*sin(a):motion===1?-.35:-.13*sin(a)
  const image=new Uint8Array(width*height),z=new Float32Array(image.length)
  z.fill(-Infinity)
  const turn=([x,y,d])=>[width/2+cos(yaw)*x+sin(yaw)*d,y,d*cos(yaw)-x*sin(yaw)]
  function link(p,q,r,c){
    const [x,y,d]=turn(p),[u,v,e]=turn(q)
    const dx=u-x,dy=v-y,len=dx*dx+dy*dy||1
    const x0=max(0,Math.floor(min(x,u)-r)),x1=min(width-1,max(x,u)+r)
    const y0=max(0,Math.floor(min(y,v)-r)),y1=min(height-1,max(y,v)+r)
    for(let j=y0;j<=y1;j++)for(let i=x0;i<=x1;i++){
      const k=max(0,min(1,((i-x)*dx+(j-y)*dy)/len))
      const nx=(i-x-k*dx)/r,ny=(j-y-k*dy)/r,z2=1-nx*nx-ny*ny
      if(z2<0)continue
      const nz=sqrt(z2),depth=d+(e-d)*k+r*nz,at=j*width+i
      if(depth<=z[at])continue
      z[at]=depth
      const shine=max(0,-.29*nx-.46*ny+.835*nz)**14
      const light=.52+.42*max(0,-.45*nx-.53*ny+.72*nz)+.13*(1-nz)
      image[at]=min(255,Math.round(c*(light+.28*shine)))
    }
  }
  const dot=(p,r,c)=>link(p,p,r,c)
  const step=motion===1,open=motion===2
  const jump=step?4*swing*swing:open?7*sin(a)**2:0
  const hip=159-jump,lean=step?4*swing:0
  for(const s of [-1,1]){
    const run=step?sin(a+(s===1?PI:0)):0
    const h=[s*13,hip,0],lift=max(0,run),footLift=step?30*lift:0
    const out=s*(16+(open?28*rise:0))
    const foot=[out,248-footLift,step?-23*cos(a)*s:0]
    const knee=[(out+h[0])/2,hip+42-19*lift,8+29*lift+foot[2]*.5]
    link(h,knee,13,137);link(knee,foot,10,203);dot(knee,11,99)
    link([out,foot[1]+3,foot[2]],[out+s*4,foot[1]+4,foot[2]+12],10,229)
    const shoulder=[s*21+lean,109-jump,0]
    let elbow,hand
    if(step){
      elbow=[s*32+lean,136-jump,run*20]
      hand=[s*30+lean,125-jump+24*run,elbow[2]+27]
    }else if(open){
      const angle=.2+2.45*rise
      elbow=[s*(21+35*sin(angle)),109-jump+35*cos(angle),0]
      hand=[elbow[0]+s*33*sin(angle+.12),elbow[1]+33*cos(angle+.12),4]
    }else if(s>0){
      elbow=[53,94,6];hand=[53+17*swing,94-sqrt(36**2-(17*swing)**2),19]
    }else{
      elbow=[-35,140,4];hand=[-27,169,12]
    }
    link(shoulder,elbow,10,164);link(elbow,hand,8,219);dot(hand,10,245)
  }
  link([lean,115-jump,1],[0,hip-9,1],25,183)
  link([lean-10,121-jump,25],[lean+10,121-jump,25],6,57)
  dot([lean,121-jump,31],3,255)
  const y=64-jump
  link([lean,y-26,0],[lean+8,y-46,-2],2.8,196)
  dot([lean+8,y-46,-2],5,255)
  link([lean-31,y+1,0],[lean+31,y+1,0],9,146)
  dot([lean,y,0],35,218)
  link([lean-13,y,25],[lean+13,y,25],17,20)
  for(const s of [-1,1]){
    const x=lean+12*s,h=t>.9&&t<.935?0:4.5
    link([x,y-h,43],[x,y+h,43],3,255)
  }
  return image
}
