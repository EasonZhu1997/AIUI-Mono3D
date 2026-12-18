import {product,transform} from '../lib/matrix.js';
import {focalFor,loadMono3D,offAxis} from '../lib/mono3d.js';
const eye=1.616;
export const stations=[
  // eye to reference plane, lateral offset, pitch, yaw
  [8.5,.206,.066,.36],
  [4.5,.65,.016,.36],
  [2.86,1.055,-.064,.36]
];
export const lens=focalFor();
const pulse=(x,period,centre,span)=>Math.max(0,1-Math.abs((x%period)-centre)/span);
export function motion(t){
  const nod=.007*Math.sin(t*1.4)-.045*pulse(t,9.5,5,1.67)**2;
  return [Math.sin(t*1.46),nod,.13*Math.sin(t*2.34)*(.27+.73*pulse(t,6.7,3,1.3)),
    Math.sin(Math.PI*.5*pulse(t,4.3,1.84,.213)),pulse(t,5.45,2.643,.106)];
}
export function horseView(camera,[distance,x,pitch,yaw]){
  return product(product(camera,transform(0,0,0,pitch)),transform(x,-eye,-distance,0,Math.PI+yaw));
}
export async function preparePasture(f,bytes){
  const n=f.memory.buffer.byteLength;
  const meshAt=new Uint32Array(f.memory.buffer,4096+500,1)[0];
  const [count,length,,solid]=new Uint32Array(f.memory.buffer,meshAt,4);
  const mesh={vertices:0,count,indices:meshAt+16+count*10,solid,length};
  const scratch=(mesh.indices+length*2+65535)&~65535;
  const scale=n-scratch>=(26+52)*65536?2:1;
  const renderer=await loadMono3D(bytes,f.memory,scratch,n-12*65536);
  return {renderer,mesh,scale,
    frame(camera,station,t,scale,l=lens,cx=240,cy=176){
      mesh.vertices=f.pose(...motion(t));
      renderer.begin(scale);
      renderer.draw(mesh,offAxis(horseView(camera,station),l,cx,cy),l);
      return renderer.finish();
    }};
}

