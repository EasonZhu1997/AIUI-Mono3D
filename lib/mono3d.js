// AIUI single-green pinhole renderer. The 30° diagonal is a nominal FOV;
// use the calibrated active display diagonal here when available.
export function focalFor(fov=30){
  if(!Number.isFinite(fov)||fov<=0||fov>=180)throw new RangeError('invalid diagonal field of view');
  return Math.hypot(240,176)/Math.tan(fov*Math.PI/360);
}
export const pixelBytes=480*352*4;
export const workBytes=scale=>480*352*5*scale*scale;
export async function loadMono3D(bytes,memory,scratch,out){
  const library=await WebAssembly.instantiate(bytes,{env:{memory}});
  return new Mono3D((library.instance||library).exports,memory,scratch,out);
}
// The kernel uses signed i32 end pointers. Check byte ranges before Wasm
// truncates a fractional offset or converts a missing argument to zero.
function validSpan(start,end,alignment,capacity){
  return Number.isSafeInteger(start)&&start>=0&&start%alignment===0&&
    end>=start&&end<=capacity&&end<=0x7fffffff;
}
function finiteMatrix(m){
  if(m?.length!==12)return false;
  for(let i=0;i<12;i++)if(!Number.isFinite(m[i])||!Number.isFinite(Math.fround(m[i])))return false;
  return true;
}
export class Mono3D{
  constructor(kernel,memory,scratch,out){
    this.wasm=kernel;this.memory=memory;
    this.scratch=scratch;this.out=out;
    const capacity=memory.buffer.byteLength;
    if(!validSpan(scratch,scratch+workBytes(1),4,capacity)||!validSpan(out,out+pixelBytes,4,capacity))
      throw new RangeError('invalid frame storage');
    this.pixels=new Uint8Array(memory.buffer,out,pixelBytes);
    this.outputOffset=out;
    this.planes=null;
    this.boxed=false;this.boxLimit=0;this.known=false;this.top=0;this.bottom=-1;this.fillBytes=0;this.fullClears=0
    this.posePass=()=>{
      const draw=this.poseDraw
      this.begin(this.poseScale)
      try{
        if(draw(this)?.then)throw TypeError('Synchronous render required')
        this.finish()
      }finally{this.scale=0}
    }
  }
  // memory.grow(0) can detach existing views too. Only rebind after checking
  // the original output address and disjoint spans against the new buffer.
  storage(scale){
    const buffer=this.memory.buffer,end=this.scratch+workBytes(scale);
    if(this.out!==this.outputOffset||!validSpan(this.scratch,end,4,buffer.byteLength)||
       !validSpan(this.out,this.out+pixelBytes,4,buffer.byteLength)||
       (end>this.out&&this.scratch<this.out+pixelBytes))throw new RangeError('invalid depth storage');
    if(this.pixels.buffer!==buffer||this.pixels.byteLength!==pixelBytes){
      this.pixels=new Uint8Array(buffer,this.out,pixelBytes);
      this.planes=null;
    }
    if(this.pixels.byteOffset!==this.out)throw new RangeError('invalid frame storage');
    return buffer;
  }
  // Optional, default off. At 2x only the sample rows that the previous frame
  // could have touched are cleared, instead of the 3.38 MB work area. The
  // rows come from the projected vertices, so a mesh with more than `limit`
  // vertices, any unexpected state, or a replaced memory buffer takes the
  // ordinary full clear. The output bytes are identical either way.
  boxClear(enabled=true,limit=2048){
    if(enabled&&!(Number.isInteger(limit)&&limit>=1&&limit<=65535))throw new RangeError('invalid vertex limit');
    this.boxed=!!enabled;this.boxLimit=enabled?limit:0;this.known=false;
    return this;
  }
  // Pixel rows [top, bottom) that can hold lit pixels after finish(), or null
  // when the frame was not bounded (full clear, cached samples, over limit).
  litRows(){
    if(!this.boxed||!this.known)return null;
    return this.bottom<this.top?{top:0,bottom:0}:{top:this.top>>1,bottom:(this.bottom>>1)+1};
  }
  begin(scale=1){
    this.scale=0;
    if(scale!==1&&scale!==2)throw new RangeError('invalid sample scale');
    const before=this.pixels.buffer;
    const buffer=this.storage(scale);
    if(this.boxed&&scale===2&&this.known&&buffer===before)this.clearRows(buffer);
    else{
      // 1x writes RGBA during draw(), so begin() also clears the output.
      this.wasm.begin(this.scratch,scale,this.out);
      this.fullClears++;
    }
    // The planes are zero here, so any later write is inside the next box.
    this.known=this.boxed&&scale===2;this.top=0x7fffffff;this.bottom=-1;
    this.scale=scale;
    this.depthEnd=this.scratch+workBytes(scale);
  }
  clearRows(buffer){
    if(this.bottom<this.top)return;
    if(this.bytes?.buffer!==buffer)this.bytes=new Uint8Array(buffer);
    const {top,bottom}=this,rows=bottom-top+1,intensity=this.scratch+480*352*16;
    this.bytes.fill(0,this.scratch+top*3840,this.scratch+(bottom+1)*3840);
    this.bytes.fill(0,intensity+top*960,intensity+top*960+rows*960);
    this.fillBytes+=rows*4800;
  }
  // Extend the dirty rows from the projected vertices (x, y, 1/z, light).
  // A vertex with non-positive depth belongs to no drawn triangle.
  widen(vertices,count){
    if(!this.known)return;
    if(count>this.boxLimit){this.top=0;this.bottom=703;return}
    const buffer=this.memory.buffer;
    if(this.vertexView?.buffer!==buffer||this.vertexView.byteOffset!==vertices||this.vertexView.length!==count*4)
      this.vertexView=new Float32Array(buffer,vertices,count*4);
    const v=this.vertexView;
    let low=Infinity,high=-Infinity;
    for(let i=0;i<v.length;i+=4){
      if(!(v[i+2]>0))continue;
      const y=v[i+1];
      if(!Number.isFinite(y)){this.top=0;this.bottom=703;return}
      if(y<low)low=y;
      if(y>high)high=y;
    }
    if(high<low)return;
    this.top=Math.min(this.top,Math.max(0,Math.floor(low)-1));
    this.bottom=Math.max(this.bottom,Math.min(703,Math.ceil(high)+1));
  }
  meshSpan(start,end,alignment){
    return validSpan(start,end,alignment,this.memory.buffer.byteLength)&&
      (end<=this.scratch||start>=this.depthEnd)&&(end<=this.out||start>=this.out+pixelBytes);
  }
  // XYZ + intensity [0,255] Float32 vertices, rewritten to screen space.
  // Validated Uint16 triangles: closed front-facing shells before open sheets.
  draw({vertices,count,indices,solid=0,length},matrix,focal,lighting=undefined){
    if(!this.scale)throw new Error('call begin before draw');
    const vEnd=vertices+count*16,iEnd=indices+length*2;
    if(!Number.isSafeInteger(count)||count<0||!Number.isSafeInteger(length)||length<0||length%3||
       !Number.isSafeInteger(solid)||solid<0||solid>length||solid%3||
       !this.meshSpan(vertices,vEnd,4)||
       (length&&(!count||!this.meshSpan(indices,iEnd,2)||(vertices<iEnd&&indices<vEnd))))
      throw new RangeError('invalid mesh storage or triangle count');
    if(!finiteMatrix(matrix)||!Number.isFinite(focal)||!(Math.fround(focal)>0)||
       !Number.isFinite(Math.fround(focal*this.scale)))throw new RangeError('invalid projection');
    // The optional CPU shader works on this pose, after all span checks
    // and before projection overwrites XYZ. No extra default dependency.
    if(lighting!=null&&length){
      const buffer=this.storage(this.scale)
      lighting.shader.apply(new Float32Array(buffer,vertices,count*4),
        new Uint16Array(buffer,indices,length),lighting,matrix)
    }
    if(!this.boxed||this.scale!==2){
      this.wasm.draw(this.scratch,this.scale,vertices,count,length?indices:0,solid,length,focal,...matrix);
      return;
    }
    try{
      this.wasm.draw(this.scratch,this.scale,vertices,count,length?indices:0,solid,length,focal,...matrix);
      this.widen(vertices,count);
    }catch(error){
      // A trap can leave any row dirty. The next begin() clears everything.
      this.known=false;
      throw error;
    }
  }
  finish(){
    if(!this.scale)throw new Error('call begin before finish');
    // Drawing callbacks can grow memory after begin(). Even grow(0)
    // detaches the old output. Revalidate spans before resolving into it.
    if(this.pixels.buffer!==this.memory.buffer||this.pixels.byteLength!==pixelBytes)this.storage(this.scale);
    return this.wasm.finish(this.scratch,this.scale,this.out);
  }
  // Cache complete passes only. 2x stays live unless cacheSamples is
  // explicitly requested. Warming still supports only 1x.
  renderPose(cache,frame,state,draw,options){
    const scale=options?.scale===undefined?1:options.scale,warm=options?.warm
    if(warm&&(!cache||scale!==1||frame?.from||this.poseDraw||typeof draw!=='function'))return false
    if(this.poseDraw)throw Error('Nested renderPose')
    if(typeof draw!=='function')throw TypeError('Pose callback')
    this.scale=0
    this.poseDraw=draw
    this.poseScale=scale
    try{
      const samples=scale===2&&options?.cacheSamples===true
      // Restored cache words can cover any row.
      if(samples)this.known=false
      if(!cache||(scale!==1&&!samples)||frame?.from){
        cache?.clear(scale===2?'scale2':'blend')
        this.posePass()
        return {hit:false}
      }
      const buffer=this.storage(scale)
      // 2x has f32 inverse depths followed by u8 intensities. A full
      // RasterCache entry is two equal opaque word blocks. Split exactly
      // in half, never crop, and re-run the native resolve on every hit.
      const words=samples?workBytes(2)/8:pixelBytes/4
      if(!this.planes||this.planes.depth.byteOffset!==this.scratch||this.planes.depth.length!==words)
        this.planes={width:480,rgba:new Uint32Array(buffer,samples?this.scratch+4*words:this.out,words),
          depth:new Uint32Array(buffer,this.scratch,words)}
      const p=this.planes
      p.camera=state?.camera
      p.geometry=state?.geometry
      p.material=state?.material
      p.lighting=state?.lighting
      p.depthState=state?.depthState
      p.generation=state?.generation
      if(warm)return cache.warm(frame,p,this.posePass)
      const result=cache.draw(frame,p,this.posePass)
      if(samples&&result.hit)this.wasm.finish(this.scratch,scale,this.out)
      return result
    }finally{
      this.poseDraw=null
      const p=this.planes
      if(p)p.camera=p.geometry=p.material=p.lighting=p.depthState=p.generation=null
    }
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
  if(!finiteMatrix(m)||!Number.isFinite(lens)||lens<=0||!Number.isFinite(l)||l<=0||
     !Number.isFinite(cx)||!Number.isFinite(cy)||!Number.isSafeInteger(width)||width<1||
     !Number.isSafeInteger(height)||height<1)throw new RangeError('invalid reprojection');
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
  if(!source.pattern)return projectTiles(c,source,m,lens,width,height);
  c.save();
  try{
    c.fillStyle=source.pattern;
    return projectTiles(c,source,m,lens,width,height);
  }finally{c.restore();}
}
function projectTiles(c,source,m,lens,width,height){
  const {pattern,surface,l,cx,cy}=source;
  const tw=source.tileWidth>=1?source.tileWidth:48,th=source.tileHeight>=1?source.tileHeight:44;
  let any=false;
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
      c.save();
      try{
        c.transform(a,b,e,d,X,Y);
        c.drawImage(surface,k-u0,j-v0,ww,hh,-w/2-u0,-h/2-v0,ww,hh);
      }finally{c.restore();}
    }
    any=true;
  }
  return any;
}
