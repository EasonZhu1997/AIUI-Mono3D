const {sin,cos}=Math;
export function transform(x=0,y=0,z=0,rx=0,ry=0,rz=0,s=1){
  const a=sin(rx),b=sin(ry),c=sin(rz),d=cos(rx),e=cos(ry),f=cos(rz);
  return [s*e*f,s*(a*b*f-d*c),s*(d*b*f+a*c),x,
    s*e*c,s*(a*b*c+d*f),s*(d*b*c-a*f),y,
    -s*b,s*a*e,s*d*e,z];
}
export function product(a,b) {
  const m=[];
  for(let i=0;i<12;i+=4){
    for(let j=0;j<4;j++)m.push(a[i]*b[j]+a[i+1]*b[j+4]+a[i+2]*b[j+8]+(j===3?a[i+3]:0));
  }
  return m;
}
