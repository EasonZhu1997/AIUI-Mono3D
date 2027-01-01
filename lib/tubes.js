// Native Canvas path for narrow, opaque 3D tubes viewed in a small display.
// Sort whole segments by midpoint depth. Use the triangle rasterizer instead
// for sheets, near-plane intersections or exact interpenetrating surfaces.
import {focalFor} from './mono3d.js';
const ink=Array.from({length:256},(_,i)=>
  '#'+(0x1000000+(i>>3)*65536+i*256+(i>>2)).toString(16).slice(1));
export function createTubes(capacity=128,lens=focalFor(),options){
  if(!Number.isInteger(capacity)||capacity<1||!Number.isFinite(lens)||lens<=0)
    throw new RangeError('invalid tube workspace');
  // Depth mode is opt-in. Keep its geometry out of Canvas-only bundles.
  if(options?.depth!==undefined)return options.depth.tubes(capacity,lens,options.vertices)
  const range=options?.lightRange,near=range?.[0],far=range?.[1];
  if(range!==undefined&&(!Array.isArray(range)||range.length!==2||
     !Number.isFinite(near)||!Number.isFinite(far)||near<0||near>=far))
    throw new RangeError('lightRange must be [near, far] with 0 <= near < far');
  const data=new Float32Array(7*capacity);
  const ids=new Uint32Array(capacity);
  let n=0;
  function begin(){n=0}
  // A path stores triples of object coordinates. Width is in world units.
  function path(points,matrix,width,light=225,closed=false){
    if(!Number.isSafeInteger(points?.length)||points.length%3||points.length<6||matrix?.length!==12||
       !Number.isFinite(width)||!(width>0)||!Number.isFinite(light))
      throw new RangeError('invalid path');
    for(let i=0;i<12;i++)if(!Number.isFinite(matrix[i]))throw new RangeError('invalid tube matrix');
    const end=points.length;
    // Stage writes in unused slots. Invalid input or overflow leaves earlier
    // paths intact and cannot expose a prefix of this one to draw().
    let x=0,y=0,z=0,next=n;
    for(let j=0;j<end+(closed?3:0);j+=3){
      const k=j%end,u=points[k],v=points[k+1],w=points[k+2],a=matrix;
      if(!Number.isFinite(u)||!Number.isFinite(v)||!Number.isFinite(w))throw new RangeError('invalid tube point');
      const depth=-(a[8]*u+a[9]*v+a[10]*w+a[11]);
      const scale=depth>=.14?lens/depth:0;
      const X=240+scale*(a[0]*u+a[1]*v+a[2]*w+a[3]);
      const Y=176-scale*(a[4]*u+a[5]*v+a[6]*w+a[7]);
      if(!Number.isFinite(Math.fround(X))||!Number.isFinite(Math.fround(Y))||!Number.isFinite(Math.fround(depth)))
        throw new RangeError('invalid tube projection');
      if(j&&scale&&z>=.14){
        const r=width*lens/(depth+z);
        if(!Number.isFinite(Math.fround(2*r)))throw new RangeError('invalid tube width');
        if(Math.max(X,x)>=-r&&Math.min(X,x)<480+r&&Math.max(Y,y)>=-r&&Math.min(Y,y)<352+r){
          if(next===capacity)throw new RangeError('tube capacity');
          const p=next*7;
          ids[next++]=p;
          data[p]=x;data[p+1]=y;data[p+2]=X;data[p+3]=Y;
          data[p+4]=Math.max(1,2*r);data[p+5]=(depth+z)*.5;
          data[p+6]=Math.max(1,Math.min(255,light));
        }
      }
      x=X;y=Y;z=depth;
    }
    n=next;
  }
  function draw(ctx,shine=false){
    // Small fixed buffers. No per-segment objects or per-pixel JS work.
    for(let i=1;i<n;i++){
      const b=ids[i];let j=i;
      while(j>0&&data[ids[j-1]+5]<data[b+5]){ids[j]=ids[j-1];j--}
      ids[j]=b;
    }
    ctx.save();
    ctx.lineCap='round';
    for(let i=0;i<n;i++){
      const p=ids[i],r=data[p+4];
      let factor;
      if(range===undefined)factor=.42+.5*(i+1)/n;
      else{
        // Smoothstep keeps the slope continuous at both ends of the range.
        const t=Math.max(0,Math.min(1,(data[p+5]-near)/(far-near)));
        factor=.92-.5*t*t*(3-2*t);
      }
      const l=(data[p+6]*factor)|0;
      ctx.beginPath();ctx.moveTo(data[p],data[p+1]);ctx.lineTo(data[p+2],data[p+3]);
      ctx.lineWidth=r;ctx.strokeStyle=ink[l];ctx.stroke();
      if(shine&&r>=5){
        ctx.lineWidth=r*.38;ctx.strokeStyle=ink[Math.min(255,l+49)];ctx.stroke();
      }
    }
    ctx.restore();
    return n;
  }
  return {begin,path,draw};
}
