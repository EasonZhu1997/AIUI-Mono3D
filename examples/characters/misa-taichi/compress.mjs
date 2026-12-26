// Keep every original form boundary. Split a segment at the sample with
// the largest rigid-transform error, then quantize world keys to 16 bytes.
import {createRequire} from 'node:module'
import {count,clips,fps,row} from './source.mjs'
const {Matrix4,Quaternion}=createRequire(new URL('../../../tools/glb/package.json',import.meta.url))('three')
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3]
function keys(frames,j){
  const p=[],m=new Matrix4(),quat=new Quaternion()
  for(let i=0;i<=count;i++){
    const a=row(frames,i,j)
    const q=quat.setFromRotationMatrix(m.set(...a,0,0,0,1)).normalize().toArray()
    if(i&&dot(p[i-1],q)<0)for(let k=0;k<4;k++)q[k]=-q[k]
    p.push([...q,a[3],a[7],a[11]])
  }
  const out=[0]
  function split(lo,hi){
    let peak=1,worst=0
    const a=p[lo],b=p[hi]
    for(let i=lo+1;i<hi;i++){
      const t=(i-lo)/(hi-lo),v=p[i]
      let e=0,c=0,n=0
      for(let k=0;k<7;k++){
        const x=a[k]+(b[k]-a[k])*t
        if(k<4){n+=x*x;c+=v[k]*x}
        else e+=(x-v[k])**2
      }
      // Quaternion distance bounds the rotation angle. Only shortest arcs.
      const score=Math.max(e/0.00070**2,(2-2*c/Math.sqrt(n))/0.00095**2)
      if(score>peak){worst=i;peak=score}
    }
    if(!worst&&hi-lo>1&&dot(a,b)<0)worst=(lo+hi)>>1
    if(worst){split(lo,worst);split(worst,hi)}
    else out.push(hi)
  }
  for(const c of clips)split(c.start*fps,(c.start+c.duration)*fps)
  const data=Buffer.alloc(out.length*16)
  out.forEach((i,n)=>{
    data.writeUInt16LE(i,n*16)
    p[i].forEach((x,k)=>data.writeInt16LE(Math.round(x*(k<4?32767:16000)),n*16+2+k*2))
  })
  // Delta code each joint independently for the AIX deflater.
  for(let i=data.length-2;i>=16;i-=2)
    data.writeUInt16LE((data.readUInt16LE(i)-data.readUInt16LE(i-16))&65535,i)
  return data
}
export function compress(frames){
  const offsets=Buffer.alloc(28*4),data=[offsets]
  let cursor=offsets.length
  for(let j=0;j<27;j++){
    offsets.writeUInt32LE(cursor,4*j)
    const table=keys(frames,j)
    data.push(table)
    cursor+=table.length
  }
  offsets.writeUInt32LE(cursor,27*4)
  return Buffer.concat(data)
}
