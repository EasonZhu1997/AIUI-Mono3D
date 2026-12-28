// Procedural gyroscope. No textures, character rigs or external data.
import {transform,product} from '../lib/matrix.js';
import {workBytes,pixelBytes,loadMono3D,focalFor} from '../lib/mono3d.js';

// Generate two tessellations of the same surfaces. Phases and radii never
// depend on the current LOD. The bright stripe moves with the outer rings.
function ring(radius,tube,rows,cols,tone){
  const vertices=new Float32Array(4*rows*cols);
  const indices=new Uint16Array(6*rows*cols);
  for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){
    const u=2*Math.PI*i/rows,v=2*Math.PI*j/cols;
    const r=radius+tube*Math.cos(v);
    const light=Math.max(0,.8*Math.sin(v)+.5*Math.cos(u)*Math.cos(v));
    const g=Math.min(255,tone*(.29+.68*light)+(i<rows*.08?73:0));
    const a=i*cols+j,b=((i+1)%rows)*cols+j,c=(j+1)%cols-j;
    vertices.set([r*Math.cos(u),r*Math.sin(u),tube*Math.sin(v),g],4*a);
    indices.set([a,b,b+c,a,b+c,a+c],6*a);
  }
  return {vertices,indices};
}
export const rings=[[.58,.021,212],[.445,.033,246],[.315,.047,190],[.115,.085,255]];
export function pose(i,seconds){
  const t=seconds*(i%2?-1:1)*(.47+.23*i);
  return transform(0,0,-4.45,.22+i*.56+t*.45,.6*Math.sin(t+i*.37),t+.5*i);
}
export async function createOrbit(bytes){
  const scratch=131072,out=scratch+workBytes(1);
  const pages=Math.ceil((out+pixelBytes)/65536);
  const memory=new WebAssembly.Memory({initial:pages,maximum:pages});
  const core=await loadMono3D(bytes,memory,scratch,out);
  const sizes=rings;
  let next=32768;
  const detail=[false,true].map(lean=>sizes.map(([r,t,tone],i)=>{
    const {vertices,indices}=ring(r,t,lean?32:64,lean?6:12,tone);
    const mesh={vertices:4096,indices:next,count:vertices.length/4,
      length:indices.length,solid:indices.length};
    if(next+indices.byteLength>scratch)throw Error('geometry overflow');
    new Uint16Array(memory.buffer,next,indices.length).set(indices);
    next+=indices.byteLength;
    return {mesh,source:vertices,work:new Float32Array(memory.buffer,4096,vertices.length)};
  }));
  const lens=focalFor();
  return {get pixels(){return core.pixels},memory,triangles:detail.map(parts=>
    parts.reduce((n,p)=>n+p.mesh.length/3,0)),
    draw(seconds,lean=true,yaw=0){
      const view=transform(0,0,0,0,yaw);
      core.begin();
      let i=0;
      for(const part of detail[lean?1:0]){
        const {mesh,source}=part;
        if(part.work.buffer!==memory.buffer)part.work=new Float32Array(memory.buffer,mesh.vertices,source.length);
        // A projection overwrites its working vertices. Immutable object
        // coordinates and the output image stay allocated across frames.
        part.work.set(source);
        const local=pose(i,seconds);
        core.draw(mesh,product(view,local),lens);
        i++;
      }
      return core.finish();
    }
  };
}
