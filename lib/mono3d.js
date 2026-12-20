// AIUI single-green pinhole renderer. The 30° diagonal is a nominal FOV;
// use the calibrated active display diagonal here when available.
export const focalFor=(fov=30)=>Math.hypot(240,176)/Math.tan(fov*Math.PI/360);
export const pixelBytes=480*352*4;
export const workBytes=scale=>480*352*5*scale*scale;
export async function loadMono3D(bytes,memory,scratch,out){
  const library=await WebAssembly.instantiate(bytes,{env:{memory}});
  return new Mono3D((library.instance||library).exports,memory,scratch,out);
}
export class Mono3D{
  constructor(kernel,memory,scratch,out){
    this.wasm=kernel;this.memory=memory;
    this.scratch=scratch;this.out=out;
    if((scratch|out)&3||scratch<0||out<0||out+pixelBytes>memory.buffer.byteLength)throw Error('invalid frame storage');
    this.pixels=new Uint8Array(memory.buffer,out,pixelBytes);
  }
  begin(scale=1){
    const end=this.scratch+workBytes(scale);
    if((scale!==1&&scale!==2)||end>this.memory.buffer.byteLength||
      (end>this.out&&this.scratch<this.out+pixelBytes))throw Error('invalid depth storage');
    this.scale=scale;
    // 1x writes RGBA during draw(), so begin() also clears the output.
    this.wasm.begin(this.scratch,scale,this.out);
  }
  // XYZ + intensity [0,255] Float32 vertices, rewritten to screen space.
  // Validated Uint16 triangles: closed front-facing shells before open sheets.
  draw(mesh,matrix,focal){
    this.wasm.draw(this.scratch,this.scale,mesh.vertices,mesh.count,
      mesh.indices,mesh.solid,mesh.length,focal,...matrix);
  }
  finish(){
    return this.wasm.finish(this.scratch,this.scale,this.out);
  }
}

// A 3DoF eye rotates without translating. At fixed eye position the set of
// visible surfaces is constant. Keep an overscan rendering and transform its
// rays. Subdividing gives the local pinhole Jacobian, including pitch & roll.
export function offAxis(m,l,cx,cy){
  const r=m.slice();
  for(let k=0;k<4;k++){
    r[k]-=(cx-240)/l*m[k+8];
    r[k+4]+=(cy-176)/l*m[k+8];
  }
  return r;
}
export function reproject(c,source,m,lens){
  // cx, cy are relative to the top-left of the source, which may be
  // just a small transparent actor rectangle from a larger reference frame.
  const {surface,l,cx,cy,width=480,height=352}=source;
  if(m[10]<.24)return false;
  const straight=Math.abs(m[0]-1)+Math.abs(m[5]-1)+Math.abs(m[10]-1)<1e-14;
  if(straight){
    const s=lens/l;
    c.drawImage(surface,240-cx*s,176-cy*s,width*s,height*s);
    return true;
  }
  // A cropped pose can supply a single immutable Canvas snapshot for all
  // patches. This path owns a stage with an identity transform. The public
  // drawImage path also supports an existing caller transform.
  const pattern=source.pattern;
  const tw=source.tileWidth>=1?source.tileWidth:48,th=source.tileHeight>=1?source.tileHeight:44;
  let any=false;
  if(pattern){c.save();c.fillStyle=pattern;}
  for(let j=0;j<height;j+=th)for(let k=0;k<width;k+=tw){
    const w=Math.min(tw,width-k),h=Math.min(th,height-j);
    const x=k+w*.5-cx,y=cy-j-h*.5,z=l*m[10]-m[8]*x-m[9]*y;
    if(z<l*.28)continue;
    const u=(m[0]*x+m[1]*y-m[2]*l)/z,v=(m[4]*x+m[5]*y-m[6]*l)/z;
    const X=240+u*lens,Y=176-v*lens,rate=lens/z;
    const a=(m[0]+u*m[8])*rate,b=-(m[4]+v*m[8])*rate;
    const d=(m[5]+v*m[9])*rate,e=-(m[1]+u*m[9])*rate;
    if(Math.abs(X-240)>241+(Math.abs(a)*w+Math.abs(e)*h)*.5||
       Math.abs(Y-176)>177+(Math.abs(b)*w+Math.abs(d)*h)*.5)continue;
    // Pad tangents so adjacent tiles cover shared boundary samples.
    const u0=k?1:0,v0=j?1:0,ww=w+u0+(k+w<width?1:0),hh=h+v0+(j+h<height?1:0);
    if(pattern){
      const tx=k+w*.5,ty=j+h*.5;
      c.setTransform(a,b,e,d,X-a*tx-e*ty,Y-b*tx-d*ty);
      c.fillRect(k-u0,j-v0,ww,hh);
    }else{
      c.save();c.transform(a,b,e,d,X,Y);
      c.drawImage(surface,k-u0,j-v0,ww,hh,-w/2-u0,-h/2-v0,ww,hh);
      c.restore();
    }
    any=true;
  }
  if(pattern)c.restore();
  return any;
}
