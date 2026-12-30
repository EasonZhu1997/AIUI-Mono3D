<script def>{"navigationBarTitleText":"Mono3D"}</script>
<script setup>
import wx from 'wx';
const {sin,cos}=Math;
function transform(x=0,y=0,z=0,rx=0,ry=0,rz=0,s=1){
  const a=sin(rx),b=sin(ry),c=sin(rz),d=cos(rx),e=cos(ry),f=cos(rz);
  return [s*e*f,s*(a*b*f-d*c),s*(d*b*f+a*c),x,
    s*e*c,s*(a*b*c+d*f),s*(d*b*c-a*f),y,
    -s*b,s*a*e,s*d*e,z];
}
function product(a,b) {
  const m=[];
  for(let i=0;i<12;i+=4){
    for(let j=0;j<4;j++)m.push(a[i]*b[j]+a[i+1]*b[j+4]+a[i+2]*b[j+8]+(j===3?a[i+3]:0));
  }
  return m;
}

// AIUI single-green pinhole renderer. The 30° diagonal is a nominal FOV;
// use the calibrated active display diagonal here when available.
function focalFor(fov=30){
  if(!Number.isFinite(fov)||fov<=0||fov>=180)throw new RangeError('invalid diagonal field of view');
  return Math.hypot(240,176)/Math.tan(fov*Math.PI/360);
}
const pixelBytes=480*352*4;
const workBytes=scale=>480*352*5*scale*scale;
async function loadMono3D(bytes,memory,scratch,out){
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
class Mono3D{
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
function offAxis(m,l,cx,cy){
  const r=m.slice();
  for(let k=0;k<4;k++){
    r[k]-=(cx-240)/l*m[k+8];
    r[k+4]+=(cy-176)/l*m[k+8];
  }
  return r;
}
function reproject(c,source,m,lens){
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

// Render cadence and motion time are independent. Feed a monotonic clock (ms).
// Use one instance per foreground scene. No dependency on wx or a browser.
// Timer owners never see rejected display opportunities. Keep their
// thresholds separate, including the recovery test for unused pulses.
const timerFeedback={work:.78,late:.32,span:1.15,recovery:.15,holdMs:250,
  countHolds:hz=>hz>15,hasSpare:()=>true}
const pulseFeedback={work:.72,late:.25,span:1.1,recovery:.10,holdMs:0,
  countHolds:()=>true,hasSpare:(spare,n)=>spare>=n*.4}

class FramePacer {
  constructor({rates=[40,30,20,15,10], recoveryMs=4500}={}) {
    if (!Array.isArray(rates)||!rates.length||rates.some((h,i)=>
        !Number.isFinite(h)||h<1||h>240||(i&&rates[i-1]<=h)) ||
        !Number.isFinite(recoveryMs)||recoveryMs<1500)
      throw new RangeError('rates must descend and recovery must be >= 1500 ms');
    this.rates=rates.slice();
    this.recoveryMs=recoveryMs;
    this.reset();
  }
  get hz(){return this.rates[this.level]}
  reset(){
    this.level=0;
    this.due=this.last=this.stable=this.now=null;
    this.skips=0;this.accepted=false;
    this.clearWindow();
  }
  clearWindow(){
    this.n=this.span=this.work=this.late=this.stalls=this.excess=this.repeated=this.spare=0;
    this.pose=this.segment=undefined;
  }
  // Call once per display opportunity. Keep phase through small jitter,
  // never submit a catch-up burst after suspension.
  ready(now){
    if(!Number.isFinite(now))throw new RangeError('time');
    if(this.now!=null&&now<this.now)this.reset();
    this.now=now;this.accepted=false;
    const period=1000/this.hz;
    if(this.due!=null&&now<this.due-Math.min(7,period*.22)){
      this.skips++;
      return false;
    }
    if(this.due==null||now-this.due>period*.55)this.due=now;
    this.due+=period;this.accepted=true;
    return true;
  }
  // A bounded preparation budget, usable after either a draw or a skip.
  idleMs(now,limit=6,reserve=6){
    if(![now,limit,reserve].every(Number.isFinite)||limit<0||reserve<0)
      throw new RangeError('invalid budget');
    return this.due==null?0:Math.max(0,Math.min(limit,this.due-now-reserve));
  }
  // Call exactly once after a successful ready(). Only pass a pose ID
  // when the actor is supposed to move. A held pose is not a dropped frame.
  submit(cost,pose,warm=true){
    if(!Number.isFinite(cost)||cost<0)throw new RangeError('cost');
    if(!this.accepted||this.last===this.now)throw new Error('call ready before submit');
    this.accepted=false;
    return this.advance(cost,pose,warm,false)
  }
  // For an owner that already schedules deadlines. Do not call ready()
  // on this path. There are no rejected display pulses to count as spare.
  // A source position identifies a cell, independent of visual equality.
  // Repeating a cell is expected while displaying a slower source.
  sample(now,cost,position,sourceHz=this.hz,warm=true,segment){
    if(!Number.isFinite(now)||!Number.isFinite(cost)||cost<0||
       !Number.isFinite(sourceHz)||sourceHz<=0)throw new RangeError('sample')
    if(now===this.now)return this.hz
    if(this.now!=null&&now<this.now)this.reset()
    this.now=now
    return this.advance(cost,sourceHz<this.hz?undefined:position,warm,true,segment)
  }
  advance(cost,pose,warm,timed,segment){
    const now=this.now,previous=this.last;
    this.last=now;
    // A cut may reuse a row number. Compare both fields without building a key.
    const repeats=pose!=null&&pose===this.pose&&segment===this.segment;
    this.pose=pose;
    this.segment=segment;
    if(previous==null)return this.hz;
    const gap=now-previous,period=1000/this.hz,n=++this.n;
    this.span+=gap;
    this.work+=Math.min(2*period,cost);
    if(!timed){this.spare+=this.skips;this.skips=0}
    if(repeats)this.repeated++;
    if(gap>period*1.36)this.late++;
    if(gap>=Math.max(90,period*1.8)){this.stalls++;this.excess=gap-period}
    // One delayed wake should not throttle a whole sequence. Count it at
    // its normal budget. Two or more stalls restore the original span.
    const elapsed=this.span-(this.stalls===1?this.excess:0);
    const urgent=gap>=600||this.stalls>=3||(n>=5&&this.repeated===n);
    const feedback=timed?timerFeedback:pulseFeedback
    const countHolds=feedback.countHolds(this.hz)
    const busy=(countHolds&&n>=5&&elapsed>=feedback.holdMs&&this.repeated>=n*.6)||(elapsed>=650&&(
      elapsed>period*n*1.28||this.work>n*period*feedback.work||
      (this.late>=3&&this.late>n*feedback.late&&elapsed>period*n*feedback.span)||
      (countHolds&&this.repeated>n*(elapsed<1200?.30:.15))));
    if(!warm)this.stable=null;
    // Only close a window when there is a decision or enough recovery data.
    const complete=urgent||busy||this.span>=1500
    if(complete)this.evaluateWindow(feedback,urgent,busy,warm)
    return this.hz
  }
  evaluateWindow(feedback,urgent,busy,warm){
    const {now,n}=this,before=this.level
    if(urgent||busy){
      this.level=Math.min(this.rates.length-1,urgent?this.rates.length-1:this.level+1);
      this.stable=null;
    }else{
      const higher=this.rates[this.level-1];
      if(higher&&warm&&this.stalls===0&&this.late<=n*feedback.recovery&&
         this.work<n*710/higher&&feedback.hasSpare(this.spare,n)&&this.repeated<=1){
        if(this.stable==null)this.stable=now-this.span;
        if(now-this.stable>=this.recoveryMs){this.level--;this.stable=null}
      }else this.stable=null;
    }
    if(this.level!==before)this.due=now+1000/this.hz;
    this.clearWindow();
  }
}

// Native Canvas path for narrow, opaque 3D tubes viewed in a small display.
// Sort whole segments by midpoint depth. Use the triangle rasterizer instead
// for sheets, near-plane intersections or exact interpenetrating surfaces.

const ink=Array.from({length:256},(_,i)=>
  '#'+(0x1000000+(i>>3)*65536+i*256+(i>>2)).toString(16).slice(1));
function createTubes(capacity=128,lens=focalFor(),options){
  if(!Number.isInteger(capacity)||capacity<1||!Number.isFinite(lens)||lens<=0)
    throw new RangeError('invalid tube workspace');
  // Depth mode is opt-in. Keep its geometry out of Canvas-only bundles.
  if(options?.depth!==undefined)return options.depth.tubes(capacity,lens,options.vertices)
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
      const p=ids[i],r=data[p+4],l=(data[p+6]*(.42+.5*(i+1)/n))|0;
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

// Procedural gyroscope. No textures, character rigs or external data.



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
const rings=[[.58,.021,212],[.445,.033,246],[.315,.047,190],[.115,.085,255]];
function pose(i,seconds){
  const t=seconds*(i%2?-1:1)*(.47+.23*i);
  return transform(0,0,-4.45,.22+i*.56+t*.45,.6*Math.sin(t+i*.37),t+.5*i);
}
async function createOrbit(bytes){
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





function tubeOrbit(ctx,steps=24){
  if(!Number.isInteger(steps)||steps<6||steps>128)throw new RangeError('steps');
  const tubes=createTubes(steps*rings.length);
  const loops=rings.map(([r])=>{
    const points=new Float32Array(steps*3);
    for(let j=0;j<steps;j++){
      points[j*3]=r*Math.cos(j*2*Math.PI/steps);
      points[j*3+1]=r*Math.sin(j*2*Math.PI/steps);
    }
    return points;
  });
  return (seconds,yaw=0,shine=false)=>{
    ctx.clearRect(0,0,480,352);
    tubes.begin();
    const view=transform(0,0,0,0,yaw);
    for(let i=0;i<rings.length;i++)
      tubes.path(loops[i],product(view,pose(i,seconds)),2*rings[i][1],rings[i][2],true);
    return tubes.draw(ctx,shine);
  };
}

function hostProperty(object,name){
  try{return object?.[name]}catch{}
}
function flush(ctx,valid,t){
  const fn=hostProperty(ctx,'flush')
  if((!valid||valid(t))&&typeof fn==='function')return flush.call.call(fn,ctx)
}

function bindFrame(ctx,host,{upload=false,view=false,live},valid){
  const requested={putImageData:upload,imageDataView:view,createPattern:false,
    setTransform:false,fillRect:false,drawImage:false,beginPath:false,desynchronized:false}
  const bound=host?.bindContext?.(ctx,requested)
  const mask=bound?bound.capabilities:host?.probeContext?.(ctx,requested)
  const allowed=!upload||mask?.putImageData!==false&&mask?.createImageData!==false
  // Stage permits live replacement.
  const submit=mask?.flush===false?null:!bound?(t=0)=>flush(ctx,valid,t):
    live?()=>bound.submit?.():bound.submit?.bind(bound)
  return {mask,submit:valid&&bound&&submit?()=>submit():submit,allowed}
}



// Optional probes for Web and Ink. Call at attachment, not per frame.
// No files, sensors, permission prompts, listeners or timers on import.
function hostMethod(object,name){
  const fn=hostProperty(object,name)
  return typeof fn==='function'?fn.bind(object):null
}

function probeContext(ctx,scope=globalThis,mask){
  return bindContext(ctx,scope,mask).capabilities
}

// Live hook. Propagate call errors so the owner invalidates the frame.
function submitContext(ctx){
  return flush(ctx)
}
function boundSubmit(methods){
  return methods.capabilities?.flush===false?null:methods.submit?.bind(methods)
}

// Direct writers only request submission and optional pixel upload.
function bindSubmission(ctx,host,opts={}){
  return bindFrame(ctx,host,opts)
}

// Use the tested constructor. Live Wasm views still need validation.
function imageViewConstructor(scope){
  try{
    const View=scope.ImageData,pixel=new Uint8ClampedArray(8).subarray(4)
    const data=new View(pixel,1,1).data
    if(data.buffer===pixel.buffer&&data.byteOffset===pixel.byteOffset)return View
  }catch{}
  return null
}

// A legacy mask can veto a capability, never grant it.
function bindDisplay(ctx,host,requested,bind=host?.bindContext){
  if(typeof bind==='function')return requested?bind.call(host,ctx,requested):bind.call(host,ctx)
  const mask=host?.probeContext?.(ctx,requested)
  const methods=displayMethods(ctx,globalThis,mask,requested)
  const caps=methods.capabilities
  if(mask&&caps.putImageData){
    if(mask.synchronous===false||mask.retainsUploads===true)caps.synchronous=false
    if(mask.exclusive===false)caps.exclusive=false
    if(mask.retained===false)caps.retained=false
  }
  return methods
}

// Preserve native receivers even on sealed surfaces.
function bindContext(ctx,scope=globalThis,mask){
  return displayMethods(ctx,scope,mask)
}

// On a native context even reading a disabled property can enter the host.
function displayMethods(ctx,scope,mask,requested){
  const enabled=name=>requested?.[name]!==false&&mask?.[name]!==false
  const method=name=>enabled(name)?hostMethod(ctx,name):null
  const allowDesynchronized=enabled('desynchronized'),allowImageDataView=enabled('imageDataView')
  const allowDrawImage=enabled('drawImage')
  let desynchronized=false
  if(allowDesynchronized)try{desynchronized=ctx?.getContextAttributes?.()?.desynchronized===true}catch{}
  const submit=method('flush')
  const setTransform=method('setTransform')
  const putImageData=!!method('putImageData')
  const imageDataView=putImageData&&allowImageDataView&&!!imageViewConstructor(scope)
  const capabilities={flush:!!submit,desynchronized,
    createPattern:!!method('createPattern'),setTransform:!!setTransform,
    putImageData,imageDataView}
  const fillRect=method('fillRect')
  const methods={capabilities,submit,setTransform,beginPath:method('beginPath'),
    fillRect,drawImage:allowDrawImage?hostMethod(ctx,'drawImage'):null,
    canSnapshot:!!(capabilities.createPattern&&setTransform&&fillRect)}
  // Current screen attributes do not veto a new spare.
  if(!allowDesynchronized)methods.allowDesynchronized=false
  if(!allowImageDataView)methods.allowImageDataView=false
  if(!allowDrawImage)methods.allowDrawImage=false
  return methods
}

function openContext(canvas,{desynchronized=false,onMode}={}){
  if(desynchronized){
    let ctx
    try{ctx=canvas.getContext('2d',{desynchronized:true})}catch{}
    if(ctx)return ctx
    onMode?.('direct','desynchronized-unavailable')
  }
  return canvas.getContext('2d')
}

// Only opt into the optional fast path for a prepared or buffered surface.
function openTile(canvas,buffered,onMode){
  return openContext(canvas,{desynchronized:buffered,onMode})
}

function tryPattern(ctx,source,onMode){
  let pattern
  try{pattern=ctx.createPattern(source,'no-repeat')}catch{}
  if(pattern)return pattern
  onMode?.('direct','pattern-unavailable')
  return null
}

// Availability is a hint. Validate each actual operation.
function probeStorage(nav,scope=globalThis){
  if(nav===undefined)nav=hostProperty(scope,'navigator')
  return {
    opfs:!!hostMethod(hostProperty(nav,'storage'),'getDirectory'),
    crypto:!!hostMethod(hostProperty(hostProperty(scope,'crypto'),'subtle'),'digest'),
    stream:!!hostMethod(hostProperty(hostProperty(scope,'ReadableStream'),'prototype'),'getReader'),
    sensor:typeof hostProperty(scope,'AbsoluteOrientationSensor')==='function'||
      typeof hostProperty(scope,'RelativeOrientationSensor')==='function'
  }
}

// AIUI 0.22 additions that this package may use. Every entry is a presence
// test on the live host, never a version comparison: a host that lacks the
// feature (0.20/0.21) reports false and callers keep their existing path.
// `ink` is `navigator.versions.ink` for reports only and never grants anything.
// The 0.22 reduction in WebAssembly/JavaScript copying has no API to detect,
// so it is deliberately not reported here.
function probeRuntime022(scope=globalThis){
  const global=name=>typeof hostProperty(scope,name)==='function'
  const perf=hostProperty(scope,'performance')
  const ink=hostProperty(hostProperty(hostProperty(scope,'navigator'),'versions'),'ink')
  return {
    ink:typeof ink==='string'?ink:null,
    performanceObserver:global('PerformanceObserver'),
    userTiming:!!hostMethod(perf,'mark')&&!!hostMethod(perf,'measure')&&
      !!hostMethod(perf,'getEntriesByName'),
    imageProcessor:global('createImageProcessor'),
    imageBlob:global('createImageBlob'),
    abortSignalAny:!!hostMethod(hostProperty(scope,'AbortSignal'),'any'),
    cssSupports:!!hostMethod(hostProperty(scope,'CSS'),'supports')
  }
}

// Surface description that lets the eye-v3 player upload straight from Wasm
// memory instead of copying each frame into a native ImageData first.
// All three conditions must hold, otherwise null and the copy path stays:
// the page says it owns the canvas, the host reports AIUI 0.22 or later
// (the release that cut WebAssembly/JavaScript copying), and a one-pixel
// ImageData still aliases its source here. The player re-checks the real
// view identity on every upload. Never called implicitly.
function borrowSurface({exclusive=false,scope=globalThis}={}){
  if(exclusive!==true)return null
  const match=/^(\d+)\.(\d+)/.exec(probeRuntime022(scope).ink??'')
  if(!match||+match[1]===0&&+match[2]<22)return null
  const ImageData=imageViewConstructor(scope)
  return ImageData?{exclusive:true,synchronous:true,ImageData}:null
}

// Bind matched timer pairs once.
function probeTiming(scope=globalThis,withCanvas=true){
  let request,cancel,later,clear,Surface
  let timer=hostMethod(scope,'now')
  // Only the default scope may use Ink lexical bindings.
  if(scope===globalThis){
    try{
      const schedule=setTimeout,drop=clearTimeout
      if(typeof schedule==='function'&&typeof drop==='function'){
        later=schedule.bind(scope)
        clear=drop.bind(scope)
      }
    }catch{}
    try{
      const schedule=requestAnimationFrame,drop=cancelAnimationFrame
      if(typeof schedule==='function'&&typeof drop==='function'){
        request=schedule.bind(scope)
        cancel=drop.bind(scope)
      }
    }catch{}
    if(!timer)try{timer=hostMethod(performance,'now')}catch{}
    if(withCanvas)try{Surface=Canvas}catch{}
  }
  if(!later){
    later=hostMethod(scope,'setTimeout')
    clear=hostMethod(scope,'clearTimeout')
  }
  if(!request){
    request=hostMethod(scope,'requestAnimationFrame')
    cancel=hostMethod(scope,'cancelAnimationFrame')
  }
  if(!timer)timer=hostMethod(hostProperty(scope,'performance'),'now')
  if(withCanvas&&!Surface)Surface=hostProperty(scope,'Canvas')
  return {
    now:timer||Date.now,
    setTimeout:clear&&later,clearTimeout:later&&clear,
    requestAnimationFrame:cancel&&request,cancelAnimationFrame:request&&cancel,
    createCanvas:withCanvas&&hostMethod(scope,'createCanvas')||(typeof Surface==='function'?(w,h)=>new Surface(w,h):null),
    probeContext:(ctx,mask)=>probeContext(ctx,scope,mask),
    bindContext:(ctx,mask)=>bindContext(ctx,scope,mask)
  }
}

// Only this forwarding function can be left on a host with no offX method.
// Clearing its target also disarms a listener installed just before a throw.
function hostListener(handler){
  const receive=value=>handler?.(value)
  return {receive,clear(){handler=null}}
}

// Detachment is best-effort. Disarm the forwarding listener first so even
// a failed asynchronous unsubscribe cannot deliver to a released owner.
function detachHost(off){
  try{
    const result=off()
    if(result?.then)Promise.resolve(result).catch(()=>{})
  }catch{}
}

// An optional application adapter supplies onX(listener) => unsubscribe
// or matching offX(listener). These are not assumed to be Ink Page methods.
// Bind only requested events. Visibility callbacks receive a visible boolean.
function bindHostEvents(source,handlers={}){
  const detach=[]
  for(const name of ['MemoryWarning','VisibilityChange','Thermal','LowPower','FocusChange']){
    const key='on'+name
    const handler=handlers[key]
    if(typeof handler!=='function')continue
    const listen=hostMethod(source,key)
    if(listen){
      const {receive,clear}=hostListener(handler)
      const off=()=>hostMethod(source,'off'+name)?.(receive)
      try{
        const unsubscribe=listen(receive)
        detach.push({clear,off:typeof unsubscribe==='function'?unsubscribe:off})
        continue
      }catch{clear();detachHost(off)}
    }
    if(name!=='VisibilityChange'&&name!=='FocusChange')continue
    const doc=hostProperty(source,'document')??hostProperty(globalThis,'document')
    if(name==='FocusChange'){
      const target=hostProperty(doc,'defaultView')
      const add=hostMethod(target,'addEventListener'),remove=hostMethod(target,'removeEventListener')
      if(!add||!remove)continue
      const {receive,clear}=hostListener(handler)
      const blur=()=>receive(false),focus=()=>receive(true)
      const off=()=>{try{remove('blur',blur)}finally{remove('focus',focus)}}
      try{
        add('blur',blur)
        add('focus',focus)
        detach.push({clear,off})
      }catch{clear();detachHost(off)}
      continue
    }
    const add=hostMethod(doc,'addEventListener'),remove=hostMethod(doc,'removeEventListener')
    if(!add||!remove)continue
    const {receive,clear}=hostListener(handler)
    const change=()=>{
      const hidden=hostProperty(doc,'hidden')
      if(typeof hidden==='boolean')receive(!hidden)
    }
    const off=()=>remove('visibilitychange',change)
    try{
      add('visibilitychange',change)
      detach.push({clear,off})
    }catch{clear();detachHost(off)}
  }
  return ()=>{
    const all=detach.splice(0)
    for(const entry of all)entry.clear()
    for(const {off} of all)detachHost(off)
  }
}

// Register owned resources only, in cancellation order (slot before loader,
// loader before an owned store). Start every cleanup synchronously, even if
// another resource fails. Waiting for one adapter must not block the others.
function createResourceLifecycle(resources,{events,onError,onLowPower,onThermal,resumeCache=false}={}){
  if(!Array.isArray(resources)||resources.some(r=>!r||typeof r!=='object'&&typeof r!=='function'))
    throw TypeError('expected resource list')
  for(const fn of [onError,onLowPower,onThermal])
    if(fn!=null&&typeof fn!=='function')throw TypeError('expected host callback')
  resources=[...new Set(resources)]
  let disposed=false,disposal,pending=0,lastError=null,off
  // Publish a ticket before entering any host method, including unsubscribe.
  // A synchronous abort handler may call the same action or return its ticket.
  const dispatching=new Map()
  // Opposite intent invalidates the old synchronous pass permanently. A
  // hide following a nested show must start afresh, even inside the first
  // hide. Visibility and memory remain independent.
  const opposite={show:'hide',hide:'show',pressure:'resume',resume:'pressure'}
  function invoke(action){
    if(disposed)return action==='dispose'?disposal:Promise.resolve()
    if(dispatching.has(action))return dispatching.get(action)
    dispatching.delete(opposite[action])
    let finish
    const ticket=new Promise(resolve=>{finish=resolve})
    dispatching.set(action,ticket)
    if(action==='dispose'){
      disposed=true
      disposal=ticket
      off?.()
      off=null
    }
    finish(dispatch(action,ticket))
    dispatching.delete(action)
    if(disposed)resources=[]
    return ticket
  }
  async function dispatch(action,ticket){
    pending++
    const current=()=>dispatching.get(action)===ticket&&(!disposed||action==='dispose')
    let failure
    const waiting=[]
    function failed(error){
      failure??=error||Error('resource '+action+' failed')
      try{lastError=String(failure.message??failure)}catch{lastError='resource '+action+' failed'}
      try{
        const notification=onError?.(error,action)
        if(notification?.then)Promise.resolve(notification).catch(()=>{})
      }catch{}
    }
    try{
      for(const resource of resources){
        if(!current())break
        try{
          // An adapter getter can itself dispatch another host event.
          let fn=resource[action]
          if(fn==null&&action==='hide'&&current())fn=resource.pressure
          if(fn==null&&action==='resume'&&resumeCache===true&&current())fn=resource.resumeCache
          if(!current())break
          const result=fn?.call(resource)
          if(result!==ticket&&result?.then)waiting.push(Promise.resolve(result).catch(failed))
        }catch(error){failed(error)}
      }
      if(waiting.length)await Promise.all(waiting)
      if(failure)throw failure
    }finally{pending--}
  }
  const api={
    show:()=>invoke('show'), hide:()=>invoke('hide'),
    pressure:()=>invoke('pressure'), resume:()=>invoke('resume'),
    stats(){
      const states=resources.map(resource=>resource.resourceStats?.()??
        (typeof resource.stats==='function'?resource.stats():null))
      return {disposed,pending,lastError,resources:states}
    },
    dispose:()=>invoke('dispose')
  }
  // DOM dispatch ignores returned promises. Errors remain observable through
  // onError/stats and direct method calls still reject.
  function notify(action){
    // A host can echo the same event and return this callback's result.
    // Joining a catch() of our own ticket would create a promise cycle.
    if(dispatching.has(action))return Promise.resolve()
    return invoke(action).catch(()=>{})
  }
  if(events)off=bindHostEvents(events,{
    onVisibilityChange:visible=>notify(visible?'show':'hide'),
    onMemoryWarning:()=>notify('pressure'),
    onLowPower,onThermal
  })
  return api
}




// A narrow put is safe only after a completed upload whose margins were
// transparent AND when the new raster also proves this. The whole frame
// still exists in the original renderer. One copy, one put, one flush.
function scanout(ctx,{host,exclusive,retained,synchronous,valid=()=>true}={},inset=0){
  const bind=host?.bindContext??null,bound=typeof bind==='function'
  const binding=bindDisplay(ctx,host,{imageDataView:false,drawImage:false,fillRect:false,
    beginPath:false,setTransform:false,createPattern:false,desynchronized:false},bind)
  const caps=binding.capabilities
  if(caps?.putImageData===false||typeof ctx.putImageData!=='function')throw Error('Canvas upload')
  let epoch=0,clean=false,short=null,full=null,blocked=false,lastRows=null
  // Optional row bands, keyed by height. Only used when write() is given rows.
  const bands=new Map()
  function current(t){
    if(t===epoch&&!valid()&&t===epoch)invalidate()
    return t===epoch
  }
  const args=[],send=!bound&&(!host?.probeContext||binding.submit)&&bindFrame(ctx,null,{},current).submit
  const submit=bound?(caps?.flush===false?null:()=>{
    const t=epoch,f=binding.submit
    if(current(t)&&f!=null)Reflect.apply(f,binding,args)
  }):send?()=>send(epoch):null
  const pending=synchronous===false||caps?.synchronous===false?new WeakSet():null
  const owned=!pending&&exclusive===true&&retained===true&&caps?.retained!==false&&caps?.exclusive!==false
  function invalidate(){epoch++;clean=false;lastRows=null}
  // The canvas outside `last` is transparent after an owned upload. The next
  // band must cover the old lit rows (to erase them) and the new ones.
  function bandFor(rows,last){
    const top=Math.max(0,Math.min(rows.top,last.top)>>4<<4)
    const bottom=Math.min(352,Math.max(rows.bottom,last.bottom,top+1)+15>>4<<4)
    return bottom-top>=352-16?null:{top,height:bottom-top}
  }
  // `rows` is optional: {top,bottom} pixel rows that bound every lit pixel of
  // `pixels` (Mono3D.litRows). Without it the behaviour is unchanged.
  function write(pixels,inside,rows){
    if(pixels?.byteLength!==480*352*4)throw RangeError('Canvas input')
    const token=++epoch
    const grid=rows&&owned&&!blocked&&lastRows?bandFor(rows,lastRows):null
    let top=grid?grid.top:inside&&owned&&!blocked&&clean?inset:0
    let height=grid?grid.height:352-2*top,banded=!!grid
    clean=false;lastRows=null
    const put=ctx.putImageData
    if(token!==epoch)return false
    for(;;){
      const size=480*height*4
      let frame=banded?bands.get(height):top?short:full
      try{
        if(!frame?.data.byteLength)frame=ctx.createImageData(480,height)
        if(token!==epoch)return false
        const dst=frame.data
        if(dst.byteLength!==size||dst.BYTES_PER_ELEMENT!==1||dst.buffer===pixels.buffer||
           (frame.width??frame.w??480)!==480||(frame.height??frame.h??height)!==height)
          throw RangeError('Canvas layout')
        if(token!==epoch)return false
        // A delayed receiver needs a fresh image. Even a synchronous
        // receiver may re-enter write() while consuming the old one.
        if(pending?.has(dst.buffer))throw RangeError('Canvas storage')
        pending?.add(dst.buffer)
        if(banded)bands.delete(height)
        else if(top)short=null
        else full=null
        dst.set(top||banded?pixels.subarray(1920*top,1920*top+size):pixels)
      }catch(error){
        if(token!==epoch)return false
        if(!top)throw error
        // Only fall back before a put. Never submit twice after a host error.
        blocked=true;short=null;bands.clear();top=0;height=352;banded=false
        continue
      }
      try{
        if(!current(token))return false
        put.call(ctx,frame,0,top)
        if(!current(token)){clean=false;return false}
        submit?.()
      }catch(error){
        if(token===epoch&&top){blocked=true;short=null;bands.clear()}
        throw error
      }
      if(token!==epoch){clean=false;return false}
      if(!pending){
        if(banded){
          bands.set(height,frame)
          if(bands.size>3)bands.delete(bands.keys().next().value)
        }else if(top)short=frame
        else full=frame
      }
      clean=!rows&&inside&&owned
      lastRows=rows&&owned&&!blocked?rows:null
      return true
    }
  }
  return {write,invalidate,
    flush(){
      const token=++epoch
      clean=false
      lastRows=null
      submit?.()
      return token===epoch
    }}
}







// The caller owns the display loop and cancels it when the page is hidden.
// Fixed 30 Hz for A/B tests. Omit rates in your own app for adaptive pacing.
async function orbitTest(bytes,ctx,clock,onStage=()=>{},pathTest=false,surface){
  const model=await createOrbit(bytes);
  const valid=surface?.valid??(()=>true);
  const native=tubeOrbit(ctx);
  const pacer=new FramePacer({rates:[30]});
  const display=scanout(ctx,surface,16);
  // Every vertex is within .602 of the common centre. Its closest
  // centre depth is 4.45*cos(.05). The vertical tangent is <153px
  // at the stock focal length, leaving >16 transparent rows per side.
  const inside=rings.every(([r,tube])=>Math.abs(r)+Math.abs(tube)<.602);
  const order=[false,true,true,false];
  const workload=light=>pathTest?(light?'96 segments':'1536 triangles'):model.triangles[+light];
  let active=-1,start,previous,results=[];
  const timings=[],intervals=[];
  function close(){
    if(!timings.length)return;
    function metrics(values){
      const a=values.slice().sort((x,y)=>x-y);
      return [a[Math.floor(a.length/2)],a[Math.ceil(a.length*.95)-1],a[a.length-1]];
    }
    results.push({workload:workload(order[active]),frames:timings.length,
      cost:metrics(timings),gap:metrics(intervals)});
    timings.length=intervals.length=0;
  }
  return now=>{
    if(start==null)start=now;
    const elapsed=now-start;
    const stage=Math.floor(elapsed/10000);
    if(stage!==active){
      close();
      if(stage>=order.length)return results;
      active=stage;previous=null;pacer.reset();
      onStage(stage,workload(order[stage]));
    }
    if(valid()&&pacer.ready(now)){
      const t=(elapsed%10000)*.001;
      const yaw=.05*Math.sin(1.4*t);
      if(pathTest&&order[stage]){
        native(t,yaw);
        if(valid())display.flush();
      }else{
        model.draw(t,pathTest||order[stage],yaw);
        if(valid())display.write(model.pixels,inside);
      }
      const cost=clock()-now;
      pacer.submit(cost);
      timings.push(cost);
      if(previous!=null)intervals.push(now-previous);
      previous=now;
    }
    return null;
  };
}

const bytes=new Uint8Array([0,97,115,109,1,0,0,0,1,119,10,96,2,127,127,1,127,96,1,127,1,127,96,10,127,127,127,127,127,127,127,127,127,127,1,127,96,1,127,1,125,96,19,127,127,125,125,125,125,125,125,125,125,125,125,125,125,125,125,125,125,125,1,127,96,2,127,127,0,96,3,127,127,127,1,127,96,20,127,127,127,127,127,127,127,125,125,125,125,125,125,125,125,125,125,125,125,125,0,96,20,127,127,127,127,127,127,127,125,125,125,125,125,125,125,125,125,125,125,125,125,1,127,96,3,127,127,127,0,2,15,1,3,101,110,118,6,109,101,109,111,114,121,2,0,1,3,16,15,0,1,2,3,4,5,5,6,7,8,9,6,1,0,0,4,5,1,112,1,1,1,5,1,0,6,1,0,7,25,3,6,102,105,110,105,115,104,0,7,4,100,114,97,119,0,8,5,98,101,103,105,110,0,10,9,6,1,0,65,1,11,0,10,237,24,15,204,2,4,4,127,3,126,4,127,1,126,32,0,65,128,160,41,106,33,3,3,64,32,0,33,4,32,0,65,192,7,106,33,5,3,64,2,64,32,4,41,0,0,33,6,32,4,41,0,192,7,33,7,32,6,32,7,132,66,0,81,13,0,32,6,66,255,129,252,135,240,159,192,255,0,131,32,7,66,255,129,252,135,240,159,192,255,0,131,124,32,6,66,8,136,66,255,129,252,135,240,159,192,255,0,131,32,7,66,8,136,66,255,129,252,135,240,159,192,255,0,131,124,124,33,8,65,0,33,9,3,64,32,8,167,65,255,255,3,113,33,10,32,10,4,64,32,10,65,2,106,65,2,118,33,11,65,128,128,128,120,32,11,65,192,0,108,65,255,0,106,65,255,1,110,114,32,11,65,8,116,114,32,11,65,222,0,108,65,255,0,106,65,255,1,110,65,16,116,114,33,12,32,8,32,8,66,16,134,32,8,66,48,136,132,81,4,64,32,12,173,66,129,128,128,128,16,126,33,13,32,1,32,13,55,0,0,32,1,32,13,55,0,8,32,2,65,4,106,33,2,12,3,11,32,1,32,9,106,32,12,54,0,0,32,2,65,1,106,33,2,11,32,9,65,4,106,33,9,32,8,66,16,136,34,8,66,0,82,13,0,11,11,32,4,65,8,106,33,4,32,1,65,16,106,33,1,32,4,32,5,72,13,0,11,32,0,65,128,15,106,33,0,32,0,32,3,72,13,0,11,32,2,11,7,0,32,0,40,0,0,11,147,14,7,4,127,13,125,4,127,12,125,7,127,9,125,8,127,32,6,65,1,107,178,33,14,32,7,65,1,107,178,33,15,32,8,32,4,107,33,61,32,5,32,4,65,2,118,107,33,62,32,6,65,2,116,33,45,32,8,65,0,78,4,64,32,9,65,56,107,40,0,0,33,194,0,11,2,64,32,1,32,3,78,13,0,3,64,2,64,32,0,32,1,47,0,0,65,4,116,106,33,11,32,0,32,1,47,0,2,65,4,116,106,33,12,32,0,32,1,47,0,4,65,4,116,106,33,13,32,11,42,0,0,33,16,32,12,42,0,0,33,17,32,13,42,0,0,33,18,32,11,42,0,4,33,19,32,12,42,0,4,33,20,32,13,42,0,4,33,21,32,17,32,16,147,32,21,32,19,147,148,32,18,32,16,147,32,20,32,19,147,148,147,33,25,32,1,32,2,72,32,25,67,0,0,0,0,96,113,13,0,32,25,139,67,111,18,131,58,93,13,0,32,17,32,18,32,17,32,18,93,27,33,26,32,16,32,26,32,16,32,26,93,27,33,26,67,0,0,0,0,32,26,67,0,0,0,0,32,26,94,27,141,168,33,27,32,17,32,18,32,17,32,18,94,27,33,26,32,16,32,26,32,16,32,26,94,27,33,26,32,14,32,26,32,14,32,26,93,27,142,168,33,28,32,27,32,28,74,13,0,32,20,32,21,32,20,32,21,93,27,33,26,32,19,32,26,32,19,32,26,93,27,33,26,67,0,0,0,0,32,26,67,0,0,0,0,32,26,94,27,141,168,33,29,32,20,32,21,32,20,32,21,94,27,33,26,32,19,32,26,32,19,32,26,94,27,33,26,32,15,32,26,32,15,32,26,93,27,142,168,33,30,32,29,32,30,74,13,0,32,11,42,0,8,33,22,32,12,42,0,8,33,23,32,13,42,0,8,33,24,32,22,67,0,0,0,0,95,32,23,67,0,0,0,0,95,114,32,24,67,0,0,0,0,95,114,13,0,32,21,32,19,147,32,25,149,33,31,32,16,32,18,147,32,25,149,33,32,32,19,32,20,147,32,25,149,33,33,32,17,32,16,147,32,25,149,33,34,32,27,178,32,16,147,32,31,148,32,29,178,32,19,147,32,32,148,146,33,35,32,27,178,32,16,147,32,33,148,32,29,178,32,19,147,32,34,148,146,33,36,32,11,42,0,12,33,40,32,12,42,0,12,32,40,147,33,41,32,13,42,0,12,32,40,147,33,42,32,22,33,37,32,23,32,22,147,33,38,32,24,32,22,147,33,39,32,31,32,33,146,33,55,32,31,139,32,33,139,146,33,56,32,28,32,27,107,33,46,32,46,65,8,78,33,47,32,46,178,33,52,32,4,32,29,32,6,108,32,27,106,65,2,116,106,33,43,32,4,32,30,32,6,108,32,27,106,65,2,116,106,33,44,3,64,2,64,65,0,33,48,32,46,33,49,32,47,4,64,67,0,0,0,0,33,50,32,31,67,0,0,0,0,94,4,64,67,172,197,167,184,32,35,147,32,31,149,33,26,32,50,32,26,32,50,32,26,94,27,33,50,5,32,31,67,0,0,0,0,91,32,35,67,172,197,167,184,93,113,13,2,11,32,33,67,0,0,0,0,94,4,64,67,172,197,167,184,32,36,147,32,33,149,33,26,32,50,32,26,32,50,32,26,94,27,33,50,5,32,33,67,0,0,0,0,91,32,36,67,172,197,167,184,93,113,13,2,11,67,159,2,128,63,32,35,147,32,36,147,33,51,32,55,67,0,0,0,0,93,4,64,32,51,32,55,149,33,26,32,50,32,26,32,50,32,26,94,27,33,50,5,32,55,67,0,0,0,0,91,32,51,67,0,0,0,0,93,113,13,2,11,32,50,32,52,94,13,1,32,50,142,168,65,1,107,33,48,32,48,65,0,72,4,64,65,0,33,48,11,32,52,33,50,32,31,67,0,0,0,0,93,4,64,67,172,197,167,184,32,35,147,32,31,149,33,26,32,50,32,26,32,50,32,26,93,27,33,50,11,32,33,67,0,0,0,0,93,4,64,67,172,197,167,184,32,36,147,32,33,149,33,26,32,50,32,26,32,50,32,26,93,27,33,50,11,32,55,67,0,0,0,0,94,4,64,32,51,32,55,149,33,26,32,50,32,26,32,50,32,26,93,27,33,50,11,32,50,67,0,0,0,0,93,13,1,32,50,141,168,65,1,106,33,49,32,49,32,46,74,4,64,32,46,33,49,11,32,48,32,49,74,13,1,11,32,43,32,48,65,2,116,106,33,59,32,43,32,49,65,2,116,106,33,60,32,35,32,48,178,32,31,148,146,33,53,32,36,32,48,178,32,33,148,146,33,54,2,64,3,64,32,53,67,172,197,167,184,96,32,54,67,172,197,167,184,96,113,13,1,32,59,32,60,79,13,2,32,59,65,4,106,33,59,32,53,32,31,146,33,53,32,54,32,33,146,33,54,12,0,11,11,32,8,65,0,72,4,64,32,41,67,0,0,0,0,91,32,42,67,0,0,0,0,91,113,32,40,67,0,0,0,0,96,32,40,67,0,0,127,67,95,113,113,4,64,32,40,168,33,193,0,3,64,32,53,67,172,197,167,184,93,32,54,67,172,197,167,184,93,114,13,3,32,53,32,54,146,67,159,2,128,63,95,4,64,32,37,32,53,32,38,148,146,32,54,32,39,148,146,34,57,32,59,42,0,0,94,4,64,32,59,32,57,56,0,0,32,62,32,59,65,2,118,106,32,193,0,58,0,0,11,5,32,55,67,89,217,128,52,32,53,139,32,54,139,146,32,60,32,59,107,178,32,56,148,146,148,94,13,4,11,32,53,32,31,146,33,53,32,54,32,33,146,33,54,32,59,65,4,106,34,59,32,60,77,13,0,11,12,2,11,3,64,32,53,67,172,197,167,184,93,32,54,67,172,197,167,184,93,114,13,2,32,53,32,54,146,67,159,2,128,63,95,4,64,32,37,32,53,32,38,148,146,32,54,32,39,148,146,34,57,32,59,42,0,0,94,4,64,32,59,32,57,56,0,0,32,62,32,59,65,2,118,106,32,40,32,53,32,41,148,146,32,54,32,42,148,146,168,58,0,0,11,5,32,55,67,89,217,128,52,32,53,139,32,54,139,146,32,60,32,59,107,178,32,56,148,146,148,94,13,3,11,32,53,32,31,146,33,53,32,54,32,33,146,33,54,32,59,65,4,106,34,59,32,60,77,13,0,11,5,3,64,32,53,67,172,197,167,184,93,32,54,67,172,197,167,184,93,114,13,2,32,53,32,54,146,67,159,2,128,63,95,4,64,32,37,32,53,32,38,148,146,32,54,32,39,148,146,34,57,32,59,42,0,0,34,58,94,4,64,32,59,32,57,56,0,0,32,194,0,4,64,32,59,32,61,106,33,63,32,58,67,0,0,0,0,91,4,127,65,0,5,32,63,40,0,0,65,0,71,11,33,192,0,32,63,32,9,32,40,32,53,32,41,148,146,32,54,32,42,148,146,168,65,255,1,113,65,2,116,106,40,0,0,34,193,0,54,0,0,32,10,32,193,0,65,0,71,32,192,0,107,106,33,10,5,32,59,32,61,106,32,9,32,40,32,53,32,41,148,146,32,54,32,42,148,146,168,65,255,1,113,65,2,116,106,40,0,0,34,193,0,54,0,0,32,193,0,4,64,32,10,32,58,67,0,0,0,0,91,106,33,10,5,65,1,33,194,0,32,10,32,58,67,0,0,0,0,92,107,33,10,11,11,11,5,32,55,67,89,217,128,52,32,53,139,32,54,139,146,32,60,32,59,107,178,32,56,148,146,148,94,13,3,11,32,53,32,31,146,33,53,32,54,32,33,146,33,54,32,59,65,4,106,34,59,32,60,77,13,0,11,11,11,32,43,32,45,106,33,43,32,35,32,32,146,33,35,32,36,32,34,146,33,36,32,43,32,44,77,13,0,11,11,32,1,65,6,106,33,1,32,1,32,3,72,13,0,11,11,32,8,65,0,78,4,64,32,9,65,56,107,32,194,0,54,0,0,11,32,10,11,5,0,32,0,178,11,134,2,3,1,127,8,125,2,127,65,15,33,19,2,64,32,0,32,1,78,13,0,3,64,32,0,42,0,0,33,20,32,0,42,0,4,33,21,32,0,42,0,8,33,22,32,15,32,20,148,32,16,32,21,148,146,32,17,32,22,148,146,32,18,146,140,33,23,32,23,67,41,92,15,62,93,4,64,32,0,67,0,0,128,191,56,0,8,5,67,0,0,128,63,32,23,149,33,24,32,4,32,24,148,33,25,32,2,32,7,32,20,148,32,8,32,21,148,146,32,9,32,22,148,146,32,10,146,32,25,148,146,33,26,32,3,32,11,32,20,148,32,12,32,21,148,146,32,13,32,22,148,146,32,14,146,32,25,148,147,33,27,32,0,32,26,56,0,0,32,0,32,27,56,0,4,32,0,32,24,56,0,8,32,19,4,64,65,1,65,2,65,0,32,26,32,5,96,27,32,26,67,0,0,0,0,93,27,33,28,65,4,65,8,65,0,32,27,32,6,96,27,32,27,67,0,0,0,0,93,27,33,29,32,19,32,28,32,29,114,113,33,19,11,11,32,0,65,16,106,33,0,32,0,32,1,72,13,0,11,11,32,19,11,11,0,32,0,65,0,32,1,252,11,0,11,9,0,32,0,32,1,54,0,0,11,74,1,5,127,65,128,160,41,32,1,108,34,6,32,1,108,33,5,32,0,32,5,106,33,3,32,1,65,1,70,4,64,32,3,65,4,106,34,4,16,1,15,11,65,0,33,7,32,2,65,128,160,41,16,13,26,32,1,65,2,70,4,64,32,3,32,2,16,0,33,7,11,32,7,11,45,0,32,0,32,1,32,2,32,3,32,4,32,5,32,6,32,7,32,8,32,9,32,10,32,11,32,12,32,13,32,14,32,15,32,16,32,17,32,18,32,19,16,9,26,11,171,2,6,2,127,3,125,17,127,2,125,1,127,5,125,65,224,3,32,1,108,33,20,65,224,2,32,1,108,33,21,32,1,16,3,34,49,67,0,0,112,67,148,34,48,67,0,0,0,63,147,33,22,32,1,16,3,34,47,67,0,0,48,67,148,34,46,67,0,0,0,63,147,33,23,32,1,16,3,34,45,32,7,148,33,24,65,16,32,3,108,33,44,32,2,32,44,106,33,41,32,20,16,3,33,42,32,21,16,3,33,43,32,2,32,41,32,22,32,23,32,24,32,42,32,43,32,8,32,9,32,10,32,11,32,12,32,13,32,14,32,15,32,16,32,17,32,18,32,19,16,4,34,25,65,0,71,4,64,65,0,15,11,32,20,32,21,108,34,40,65,4,108,33,39,32,0,32,39,106,33,26,32,1,65,1,70,33,27,32,5,65,2,108,33,38,32,4,32,38,106,33,33,32,6,65,2,108,33,37,32,4,32,37,106,33,34,32,27,4,127,32,26,16,1,5,65,127,11,33,35,32,26,65,192,0,106,33,36,32,2,32,4,32,33,32,34,32,0,32,26,32,20,32,21,32,35,32,36,16,2,33,28,32,27,4,127,32,26,65,4,106,33,29,32,26,65,4,106,34,32,16,1,34,31,32,28,106,33,30,32,29,32,30,16,14,5,65,0,11,11,11,0,32,0,32,1,32,2,16,11,26,11,179,1,1,15,127,32,1,65,1,71,4,64,65,128,200,51,32,1,108,34,5,32,1,108,33,4,32,0,32,4,16,13,26,65,0,15,11,32,0,65,128,160,41,106,33,3,32,0,65,128,160,41,16,13,26,32,2,65,128,160,41,16,13,26,32,3,32,2,16,14,26,32,3,65,4,106,34,6,65,0,16,14,26,32,3,65,8,106,34,7,65,0,16,14,26,32,3,65,192,0,106,34,8,65,0,16,14,26,65,1,33,17,3,64,32,17,34,9,65,128,2,72,4,64,32,3,65,192,0,106,33,13,32,17,33,15,65,4,32,15,108,33,14,32,13,32,14,106,33,10,32,17,34,12,16,12,33,11,32,10,32,11,16,14,26,32,17,34,16,65,1,106,33,17,12,1,11,11,65,0,11,95,1,11,127,32,0,65,255,1,74,4,127,65,255,1,5,32,0,11,33,1,65,192,0,32,1,108,34,11,65,255,0,106,34,10,65,255,1,109,33,9,65,128,128,128,120,32,9,114,33,7,32,1,65,8,116,33,8,32,7,32,8,114,33,2,65,222,0,32,1,108,34,6,65,255,0,106,34,5,65,255,1,109,34,4,65,16,116,33,3,32,2,32,3,114,11,10,0,32,0,32,1,16,5,65,0,11,10,0,32,0,32,1,16,6,65,0,11,0,29,4,110,97,109,101,0,22,21,97,105,114,105,100,101,114,47,109,111,110,111,51,100,64,48,46,50,49,46,48,0,71,9,112,114,111,100,117,99,101,114,115,2,8,108,97,110,103,117,97,103,101,1,7,77,111,111,110,66,105,116,0,12,112,114,111,99,101,115,115,101,100,45,98,121,1,5,109,111,111,110,99,20,118,49,46,48,46,48,45,114,99,50,43,99,97,55,52,101,98,101,54,100]);
const clock=()=>typeof performance!=='undefined'&&performance.now?performance.now():Date.now();
const pathTest=true;
function cancelPulse(id){
  if(id!=null)try{
    if(typeof cancelAnimationFrame==='function')cancelAnimationFrame(id);
  }catch{}
}
export default {
 data:{label:'准备中'},
 onLoad(){this.generation=0;this.visible=true},
 onReady(){this.ready=true;return this.open()},
 onShow(){this.visible=true;if(this.ready)this.open()},
 async open(){
   if(!this.visible||this.running||this.done||this.dead)return;
   this.running=true;
   const token=++this.generation;
   const valid=()=>this.visible&&!this.dead&&this.generation===token;
   const fail=e=>{
     if(!valid())return;
     this.running=false;
     this.setData({label:'加载失败'});
     console.error(String(e));
   };
   try{
     const canvas=wx.createCanvasContext('track');
     const tick=await orbitTest(bytes.buffer,canvas,clock,(i,n)=>{
       if(valid())this.setData({label:(i+1)+'/4   '+n});
     },pathTest,{exclusive:true,retained:true,valid});
     if(!valid())return;
     const beginAt=clock()+3000;
     console.log('MONO3D ready');
     const run=()=>{
       if(!valid())return;
       this.raf=null;
       try{
         const t=clock(),result=t>=beginAt&&tick(t);
         if(!valid())return;
         if(result){
           this.running=false;this.done=true;
           for(const row of result)console.log('MONO3D '+JSON.stringify(row));
           this.setData({label:'已结束'});return;
         }
         const id=requestAnimationFrame(run);
         if(valid())this.raf=id;
         else cancelPulse(id);
       }catch(e){fail(e)}
     };
     run();
   }catch(e){fail(e)}
 },
 onHide(){
   this.visible=false;this.generation++;
   const id=this.raf,interrupted=this.running;
   this.raf=null;this.running=false;
   // A canceller may be missing, throw or synchronously show the page.
   // The generation was retired before any host call. Never splice sessions.
   cancelPulse(id);
   if(interrupted)console.log('MONO3D interrupted');
 },
 onUnload(){this.dead=true;this.onHide()}
}
</script>
<page><view class="body"><canvas id="track" class="plane" width="480" height="352"/><text class="title">Mono3D</text><text class="version">{{label}}</text></view></page>
<style>.body{width:480px;height:352px;background-color:#000000;}.plane{position:absolute;left:0;top:0;width:480px;height:352px;}.title{position:absolute;left:12px;top:7px;font-size:21px;color:#57ff88;}.version{position:absolute;right:12px;top:7px;font-size:16px;color:#85ff99;}</style>
