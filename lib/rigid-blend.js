// Row-major 3x4, as in matrix.js. Factor out positive per-axis scale
// (e.g. eyelids) before extracting a unit quaternion. Reject reflections,
// singular axes and shear rather than silently twisting a joint.
function unpack(m,i,q){
  const sx=q[4]=Math.hypot(m[i],m[i+4],m[i+8])
  const sy=q[5]=Math.hypot(m[i+1],m[i+5],m[i+9])
  const sz=q[6]=Math.hypot(m[i+2],m[i+6],m[i+10])
  const a=m[i]/sx,b=m[i+1]/sy,c=m[i+2]/sz
  const d=m[i+4]/sx,e=m[i+5]/sy,f=m[i+6]/sz
  const g=m[i+8]/sx,h=m[i+9]/sy,k=m[i+10]/sz
  if(!(a*(e*k-f*h)-b*(d*k-f*g)+c*(d*h-e*g)>.999999)||
     !Number.isFinite(m[i+3]+m[i+7]+m[i+11]))throw RangeError('Expected a rigid transform')
  const trace=a+e+k
  if(trace>0){q[0]=h-f;q[1]=c-g;q[2]=d-b;q[3]=1+trace}
  else if(a>e&&a>k){q[0]=1+a-e-k;q[1]=b+d;q[2]=c+g;q[3]=h-f}
  else if(e>k){q[0]=b+d;q[1]=1+e-a-k;q[2]=f+h;q[3]=c-g}
  else{q[0]=c+g;q[1]=f+h;q[2]=1+k-a-e;q[3]=d-b}
  const n=Math.hypot(q[0],q[1],q[2],q[3])
  for(let j=0;j<4;j++)q[j]/=n
}

// SLERP along the short arc. The caller may supply its own output and
// work arrays. Endpoints copy the source values without decomposition.
export function blendRigidPose(a,b,t,out=new Float32Array(a.length),work=new Float64Array(14)){
  if(!Number.isFinite(t)||t<0||t>1||!a.length||a.length%12||a.length!==b.length||
     out.length!==a.length||work.length<14)throw RangeError('Invalid pose or weight')
  if(t===0||t===1){out.set(t?b:a);return out}
  const p=work,q=work.subarray(7)
  for(let i=0;i<a.length;i+=12){
    unpack(a,i,p)
    unpack(b,i,q)
    const dot=p[0]*q[0]+p[1]*q[1]+p[2]*q[2]+p[3]*q[3]
    let u=1-t,v=t
    if(Math.abs(dot)<.9995){
      const angle=Math.acos(Math.abs(dot)),scale=1/Math.sin(angle)
      u=scale*Math.sin(u*angle)
      v=scale*Math.sin(v*angle)
    }
    if(dot<0)v=-v
    for(let j=0;j<4;j++)p[j]=u*p[j]+v*q[j]
    const n=Math.hypot(p[0],p[1],p[2],p[3])
    const x=p[0]/n,y=p[1]/n,z=p[2]/n,w=p[3]/n
    const sx=p[4]+t*(q[4]-p[4]),sy=p[5]+t*(q[5]-p[5]),sz=p[6]+t*(q[6]-p[6])
    out[i]=(1-2*(y*y+z*z))*sx;out[i+1]=2*(x*y-z*w)*sy;out[i+2]=2*(x*z+y*w)*sz
    out[i+4]=2*(x*y+z*w)*sx;out[i+5]=(1-2*(x*x+z*z))*sy;out[i+6]=2*(y*z-x*w)*sz
    out[i+8]=2*(x*z-y*w)*sx;out[i+9]=2*(y*z+x*w)*sy;out[i+10]=(1-2*(x*x+y*y))*sz
    for(let j=i+3;j<i+12;j+=4)out[j]=a[j]+t*(b[j]-a[j])
  }
  return out
}
