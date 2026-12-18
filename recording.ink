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
const focalFor=(fov=30)=>Math.hypot(240,176)/Math.tan(fov*Math.PI/360);
const pixelBytes=480*352*4;
const workBytes=scale=>480*352*5*scale*scale;
async function loadMono3D(bytes,memory,scratch,out){
  const library=await WebAssembly.instantiate(bytes,{env:{memory}});
  return new Mono3D((library.instance||library).exports,memory,scratch,out);
}
class Mono3D{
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
    this.wasm.begin(this.scratch,scale);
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
function offAxis(m,l,cx,cy){
  const r=m.slice();
  for(let k=0;k<4;k++){
    r[k]-=(cx-240)/l*m[k+8];
    r[k+4]+=(cy-176)/l*m[k+8];
  }
  return r;
}
function reproject(c,source,m,lens){
  const {surface,l,cx,cy}=source;
  if(m[10]<.24)return false;
  const straight=Math.abs(m[0]-1)+Math.abs(m[5]-1)+Math.abs(m[10]-1)<.00000025;
  if(straight){
    const s=lens/l;
    c.drawImage(surface,240-cx*s,176-cy*s,480*s,352*s);
    return true;
  }
  let any=false;
  const w=48,h=44;
  for(let j=0;j<352;j+=h)for(let k=0;k<480;k+=w){
    const x=k+w*.5-cx,y=cy-j-h*.5,z=l*m[10]-m[8]*x-m[9]*y;
    if(z<l*.28)continue;
    const u=(m[0]*x+m[1]*y-m[2]*l)/z,v=(m[4]*x+m[5]*y-m[6]*l)/z;
    const X=240+u*lens,Y=176-v*lens,rate=lens/z;
    const a=(m[0]+u*m[8])*rate,b=-(m[4]+v*m[8])*rate;
    const d=(m[5]+v*m[9])*rate,e=-(m[1]+u*m[9])*rate;
    if(Math.abs(X-240)>241+(Math.abs(a)*w+Math.abs(e)*h)*.5||
       Math.abs(Y-176)>177+(Math.abs(b)*w+Math.abs(d)*h)*.5)continue;
    // Pad tangents so adjacent tiles cover shared boundary samples.
    const u0=k?1:0,v0=j?1:0,ww=w+u0+(k+w<480?1:0),hh=h+v0+(j+h<352?1:0);
    c.save();c.transform(a,b,e,d,X,Y);
    c.drawImage(surface,k-u0,j-v0,ww,hh,-w/2-u0,-h/2-v0,ww,hh);
    c.restore();any=true;
  }
  return any;
}

// Render cadence and motion time are independent. Feed a monotonic clock (ms).
// Use one instance per foreground scene. No dependency on wx or a browser.
class FramePacer {
  constructor({rates=[30,20,15,10], recoveryMs=4500}={}) {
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
    this.pose=undefined;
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
    const now=this.now,previous=this.last;
    this.last=now;
    const repeats=pose!=null&&pose===this.pose;
    this.pose=pose;
    if(previous==null)return this.hz;
    const gap=now-previous,period=1000/this.hz,n=++this.n;
    this.span+=gap;
    this.work+=Math.min(2*period,cost);
    this.spare+=this.skips;this.skips=0;
    if(repeats)this.repeated++;
    if(gap>period*1.36)this.late++;
    if(gap>=Math.max(90,period*1.8)){this.stalls++;this.excess=gap-period}
    // One delayed wake should not throttle a whole sequence. Count it at
    // its normal budget. Two or more stalls restore the original span.
    const elapsed=this.span-(this.stalls===1?this.excess:0);
    const urgent=gap>=600||this.stalls>=3||(n>=5&&this.repeated===n);
    const busy=(n>=5&&this.repeated>=n*.6)||(elapsed>=650&&(
      elapsed>period*n*1.28||this.work>n*period*.72||
      (this.late>=3&&this.late>n*.25&&elapsed>period*n*1.1)||
      this.repeated>n*(elapsed<1200?.30:.15)));
    const before=this.level;
    if(urgent||busy){
      this.level=Math.min(this.rates.length-1,urgent?this.rates.length-1:this.level+1);
      this.stable=null;
    }else{
      if(!warm)this.stable=null;
      if(this.span<1500)return this.hz;
      const higher=this.rates[this.level-1];
      if(higher&&warm&&this.stalls===0&&this.late<=n*.1&&
         this.work<n*710/higher&&this.spare>=n*.4&&this.repeated<=1){
        if(this.stable==null)this.stable=now-this.span;
        if(now-this.stable>=this.recoveryMs){this.level--;this.stable=null}
      }else this.stable=null;
    }
    if(this.level!==before)this.due=now+1000/this.hz;
    this.clearWindow();
    return this.hz;
  }
}

// Native Canvas path for narrow, opaque 3D tubes viewed in a small display.
// Sort whole segments by midpoint depth. Use the triangle rasterizer instead
// for sheets, near-plane intersections or exact interpenetrating surfaces.

const ink=Array.from({length:256},(_,i)=>
  '#'+(0x1000000+(i>>3)*65536+i*256+(i>>2)).toString(16).slice(1));
function createTubes(capacity=128,lens=focalFor()){
  if(!Number.isInteger(capacity)||capacity<1||!Number.isFinite(lens)||lens<=0)
    throw new RangeError('invalid tube workspace');
  const data=new Float32Array(7*capacity);
  const ids=new Uint32Array(capacity);
  let n=0;
  function begin(){n=0}
  // A path stores triples of object coordinates. Width is in world units.
  function path(points,matrix,width,light=225,closed=false){
    if(points.length%3||points.length<6||matrix.length!==12||!(width>0)||!Number.isFinite(light))
      throw new RangeError('invalid path');
    const end=points.length;
    let x=0,y=0,z=0;
    for(let j=0;j<end+(closed?3:0);j+=3){
      const k=j%end,u=points[k],v=points[k+1],w=points[k+2],a=matrix;
      const depth=-(a[8]*u+a[9]*v+a[10]*w+a[11]);
      const scale=depth>=.14?lens/depth:0;
      const X=240+scale*(a[0]*u+a[1]*v+a[2]*w+a[3]);
      const Y=176-scale*(a[4]*u+a[5]*v+a[6]*w+a[7]);
      if(j&&scale&&z>=.14){
        const r=width*lens/(depth+z);
        if(Math.max(X,x)>=-r&&Math.min(X,x)<480+r&&Math.max(Y,y)>=-r&&Math.min(Y,y)<352+r){
          if(n===capacity)throw new RangeError('tube capacity');
          const p=n*7;
          ids[n++]=p;
          data[p]=x;data[p+1]=y;data[p+2]=X;data[p+3]=Y;
          data[p+4]=Math.max(1,2*r);data[p+5]=(depth+z)*.5;
          data[p+6]=Math.max(1,Math.min(255,light));
        }
      }
      x=X;y=Y;z=depth;
    }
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
  return {pixels:core.pixels,memory,triangles:detail.map(parts=>
    parts.reduce((n,p)=>n+p.mesh.length/3,0)),
    draw(seconds,lean=true,yaw=0){
      const view=transform(0,0,0,0,yaw);
      core.begin();
      let i=0;
      for(const {mesh,work,source} of detail[lean?1:0]){
        // A projection overwrites its working vertices. Immutable object
        // coordinates and the output image stay allocated across frames.
        work.set(source);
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





// The caller owns the display loop and cancels it when the page is hidden.
// Fixed 30 Hz for A/B tests. Omit rates in your own app for adaptive pacing.
async function orbitTest(bytes,ctx,clock,onStage=()=>{},pathTest=false){
  const model=await createOrbit(bytes);
  const native=tubeOrbit(ctx);
  const pacer=new FramePacer({rates:[30]});
  const frame=ctx.createImageData(480,352);
  const dst=new Uint8Array(frame.data.buffer,frame.data.byteOffset,frame.data.byteLength);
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
    if(pacer.ready(now)){
      const t=(elapsed%10000)*.001;
      const yaw=.05*Math.sin(1.4*t);
      if(pathTest&&order[stage])native(t,yaw);
      else{
        model.draw(t,pathTest||order[stage],yaw);
        dst.set(model.pixels);
        ctx.putImageData(frame,0,0);
      }
      if(ctx.flush)ctx.flush();
      const cost=clock()-now;
      pacer.submit(cost);
      timings.push(cost);
      if(previous!=null)intervals.push(now-previous);
      previous=now;
    }
    return null;
  };
}

const bytes=new Uint8Array([0,97,115,109,1,0,0,0,1,104,11,96,2,127,127,0,96,2,127,125,0,96,1,125,1,127,96,1,127,1,127,96,1,127,1,125,96,3,127,127,127,1,127,96,20,127,127,127,127,127,127,127,125,125,125,125,125,125,125,125,125,125,125,125,125,0,96,20,127,127,127,127,127,127,127,125,125,125,125,125,125,125,125,125,125,125,125,125,1,127,96,8,127,127,127,127,127,127,127,127,1,127,96,2,127,127,1,127,96,2,127,125,1,127,2,15,1,3,101,110,118,6,109,101,109,111,114,121,2,0,1,3,23,22,0,1,2,2,3,4,4,0,3,0,5,3,6,7,8,8,9,10,0,9,9,9,4,5,1,112,1,1,1,5,1,0,6,1,0,7,25,3,6,102,105,110,105,115,104,0,10,4,100,114,97,119,0,12,5,98,101,103,105,110,0,18,9,6,1,0,65,1,11,0,12,1,1,10,253,19,22,9,0,32,0,32,1,58,0,0,11,9,0,32,0,32,1,56,0,0,11,6,0,32,0,142,168,11,6,0,32,0,141,168,11,7,0,32,0,47,0,0,11,5,0,32,0,178,11,7,0,32,0,42,0,0,11,11,0,32,0,65,0,32,1,252,11,0,11,7,0,32,0,45,0,0,11,9,0,32,0,32,1,54,0,0,11,208,2,1,46,127,65,128,160,41,32,1,108,34,43,32,1,108,33,42,32,0,32,42,106,33,3,65,0,33,44,32,2,33,45,32,2,65,128,160,41,16,20,26,32,1,65,1,70,4,64,32,3,34,46,34,16,65,128,168,10,106,33,4,3,64,32,46,34,9,32,4,72,4,64,32,46,34,15,16,8,34,5,65,0,74,4,64,32,45,33,10,32,5,16,11,33,11,32,10,32,11,16,21,26,32,44,34,12,65,1,106,33,44,11,32,45,34,13,65,4,106,33,45,32,46,34,14,65,1,106,33,46,12,1,11,11,5,32,3,34,47,34,41,65,128,160,41,106,33,6,3,64,32,47,34,17,32,6,72,4,64,32,47,33,48,32,47,34,40,65,192,7,106,33,7,3,64,32,48,34,18,32,7,72,4,64,32,48,34,38,16,8,33,34,32,48,34,37,65,1,106,34,36,16,8,33,35,32,34,32,35,106,33,30,32,48,34,33,65,192,7,106,34,32,16,8,33,31,32,30,32,31,106,33,26,32,48,34,29,65,193,7,106,34,28,16,8,33,27,32,26,32,27,106,34,8,65,0,74,4,64,32,45,33,19,32,8,65,2,106,34,22,65,2,117,34,21,16,11,33,20,32,19,32,20,16,21,26,32,44,34,23,65,1,106,33,44,11,32,48,34,24,65,2,106,33,48,32,45,34,25,65,4,106,33,45,12,1,11,11,32,47,34,39,65,128,15,106,33,47,12,1,11,11,11,32,44,11,95,1,11,127,32,0,65,255,1,74,4,127,65,255,1,5,32,0,11,33,1,65,192,0,32,1,108,34,11,65,255,0,106,34,10,65,255,1,109,33,9,65,128,128,128,120,32,9,114,33,7,32,1,65,8,116,33,8,32,7,32,8,114,33,2,65,222,0,32,1,108,34,6,65,255,0,106,34,5,65,255,1,109,34,4,65,16,116,33,3,32,2,32,3,114,11,45,0,32,0,32,1,32,2,32,3,32,4,32,5,32,6,32,7,32,8,32,9,32,10,32,11,32,12,32,13,32,14,32,15,32,16,32,17,32,18,32,19,16,13,26,11,247,4,11,2,127,3,125,1,127,8,125,13,127,16,125,1,127,6,125,14,127,5,125,2,127,65,224,3,32,1,108,33,20,65,224,2,32,1,108,33,21,32,1,16,5,34,216,0,67,0,0,112,67,148,34,215,0,67,0,0,0,63,147,33,22,32,1,16,5,34,214,0,67,0,0,48,67,148,34,213,0,67,0,0,0,63,147,33,23,32,1,16,5,34,212,0,32,7,148,33,24,65,15,33,217,0,32,2,33,218,0,65,16,32,3,108,33,211,0,32,2,32,211,0,106,33,25,3,64,32,218,0,34,36,32,25,72,4,64,32,218,0,34,202,0,16,6,33,26,32,218,0,34,201,0,65,4,106,34,200,0,16,6,33,27,32,218,0,34,199,0,65,8,106,34,198,0,16,6,33,28,32,16,32,26,148,33,196,0,32,17,32,27,148,33,197,0,32,196,0,32,197,0,146,33,194,0,32,18,32,28,148,33,195,0,32,194,0,32,195,0,146,34,193,0,32,19,146,34,192,0,140,34,29,67,41,92,15,62,93,4,64,32,218,0,34,38,65,8,106,34,37,67,0,0,128,191,16,17,26,5,67,0,0,128,63,32,29,149,33,30,32,24,32,30,148,33,31,32,8,32,26,148,33,61,32,9,32,27,148,33,62,32,61,32,62,146,33,59,32,10,32,28,148,33,60,32,59,32,60,146,34,58,32,11,146,34,57,32,31,148,33,56,32,22,32,56,146,33,32,32,12,32,26,148,33,54,32,13,32,27,148,33,55,32,54,32,55,146,33,52,32,14,32,28,148,33,53,32,52,32,53,146,34,51,32,15,146,34,50,32,31,148,33,49,32,23,32,49,147,33,33,32,218,0,34,39,32,32,16,17,26,32,218,0,34,41,65,4,106,34,40,32,33,16,17,26,32,218,0,34,43,65,8,106,34,42,32,30,16,17,26,32,217,0,34,44,65,0,71,4,64,32,32,67,0,0,0,0,93,4,127,65,1,5,32,20,16,5,33,48,32,32,32,48,96,4,127,65,2,5,65,0,11,11,33,34,32,33,67,0,0,0,0,93,4,127,65,4,5,32,21,16,5,33,47,32,33,32,47,96,4,127,65,8,5,65,0,11,11,33,35,32,217,0,33,45,32,34,32,35,114,33,46,32,45,32,46,113,33,217,0,11,11,32,218,0,34,63,65,16,106,33,218,0,12,1,11,11,32,217,0,34,203,0,65,0,71,4,64,65,0,15,11,32,5,65,2,108,33,210,0,32,4,32,210,0,106,33,204,0,32,6,65,2,108,33,209,0,32,4,32,209,0,106,33,205,0,32,20,32,21,108,34,208,0,65,4,108,33,207,0,32,0,32,207,0,106,33,206,0,32,2,32,4,32,204,0,32,205,0,32,0,32,206,0,32,20,32,21,16,14,11,138,1,1,19,127,32,1,33,26,3,64,32,26,34,11,32,3,72,4,64,32,26,34,25,16,4,33,24,65,16,32,24,108,33,23,32,0,32,23,106,33,8,32,26,34,22,65,2,106,34,21,16,4,33,20,65,16,32,20,108,33,19,32,0,32,19,106,33,9,32,26,34,18,65,4,106,34,17,16,4,33,16,65,16,32,16,108,33,15,32,0,32,15,106,33,10,32,26,34,13,32,2,72,33,12,32,8,32,9,32,10,32,12,32,4,32,5,32,6,32,7,16,15,26,32,26,34,14,65,6,106,33,26,12,1,11,11,65,0,11,240,8,35,3,125,2,127,4,125,2,127,12,125,2,127,1,125,1,127,10,125,2,127,6,125,2,127,6,125,3,127,5,125,1,127,2,125,1,127,2,125,2,127,1,125,1,127,1,125,2,127,16,125,3,127,1,125,1,127,7,125,3,127,1,125,1,127,3,125,2,127,2,125,32,0,16,6,33,8,32,1,16,6,33,9,32,2,16,6,33,10,32,9,32,10,93,4,125,32,9,5,32,10,11,33,35,32,8,32,35,93,4,125,32,8,5,32,35,11,33,36,67,0,0,0,0,32,36,94,4,125,67,0,0,0,0,5,32,36,11,34,243,0,16,3,33,11,32,6,65,1,107,34,242,0,16,5,33,38,32,9,32,10,94,4,125,32,9,5,32,10,11,33,37,32,8,32,37,94,4,125,32,8,5,32,37,11,33,39,32,38,32,39,93,4,125,32,38,5,32,39,11,34,241,0,16,2,33,12,32,11,32,12,74,4,64,65,0,15,11,32,0,65,4,106,34,240,0,16,6,33,13,32,1,65,4,106,34,239,0,16,6,33,14,32,2,65,4,106,34,238,0,16,6,33,15,32,9,32,8,147,33,236,0,32,15,32,13,147,33,237,0,32,236,0,32,237,0,148,33,232,0,32,10,32,8,147,33,234,0,32,14,32,13,147,33,235,0,32,234,0,32,235,0,148,33,233,0,32,232,0,32,233,0,147,33,16,32,3,4,127,32,16,67,0,0,0,0,96,5,65,0,11,4,127,65,1,5,32,16,67,111,18,131,186,94,4,127,32,16,67,111,18,131,58,93,5,65,0,11,11,4,64,65,0,15,11,32,14,32,15,93,4,125,32,14,5,32,15,11,33,40,32,13,32,40,93,4,125,32,13,5,32,40,11,33,41,67,0,0,0,0,32,41,94,4,125,67,0,0,0,0,5,32,41,11,34,231,0,16,3,33,17,32,7,65,1,107,34,230,0,16,5,33,43,32,14,32,15,94,4,125,32,14,5,32,15,11,33,42,32,13,32,42,94,4,125,32,13,5,32,42,11,33,44,32,43,32,44,93,4,125,32,43,5,32,44,11,34,229,0,16,2,33,18,32,17,32,18,74,4,64,65,0,15,11,32,0,65,8,106,34,228,0,16,6,33,19,32,1,65,8,106,34,227,0,16,6,33,20,32,2,65,8,106,34,226,0,16,6,33,21,32,19,67,0,0,0,0,95,4,127,65,1,5,32,20,67,0,0,0,0,95,4,127,65,1,5,32,21,67,0,0,0,0,95,11,11,4,64,65,0,15,11,32,15,32,13,147,34,225,0,32,16,149,33,22,32,8,32,10,147,34,224,0,32,16,149,33,23,32,13,32,14,147,34,223,0,32,16,149,33,24,32,9,32,8,147,34,222,0,32,16,149,33,25,32,11,16,5,34,221,0,32,8,147,34,220,0,32,22,148,33,216,0,32,17,16,5,34,219,0,32,13,147,34,218,0,32,23,148,33,217,0,32,216,0,32,217,0,146,33,244,0,32,11,16,5,34,215,0,32,8,147,34,214,0,32,24,148,33,210,0,32,17,16,5,34,213,0,32,13,147,34,212,0,32,25,148,33,211,0,32,210,0,32,211,0,146,33,245,0,32,0,65,12,106,34,209,0,16,6,33,26,32,1,65,12,106,34,208,0,16,6,34,207,0,32,26,147,33,27,32,2,65,12,106,34,206,0,16,6,34,205,0,32,26,147,33,28,32,20,32,19,147,33,29,32,21,32,19,147,33,30,32,17,32,6,108,33,246,0,32,18,32,6,108,33,31,3,64,32,246,0,34,45,32,31,76,4,64,32,246,0,34,204,0,32,11,106,33,247,0,32,246,0,34,203,0,32,12,106,33,32,32,244,0,33,248,0,32,245,0,33,249,0,3,64,32,247,0,34,46,32,32,76,4,64,32,248,0,34,51,67,172,197,167,184,96,4,127,32,249,0,34,50,67,172,197,167,184,96,4,127,32,248,0,33,48,32,249,0,33,49,32,48,32,49,146,34,47,67,159,2,128,63,95,5,65,0,11,5,65,0,11,4,64,32,248,0,34,196,0,32,29,148,33,195,0,32,19,32,195,0,146,33,192,0,32,249,0,34,194,0,32,30,148,33,193,0,32,192,0,32,193,0,146,33,33,32,247,0,33,63,65,4,32,63,108,33,62,32,4,32,62,106,34,34,16,6,33,52,32,33,32,52,94,4,64,32,34,32,33,16,17,26,32,247,0,33,61,32,5,32,61,106,33,53,32,248,0,34,60,32,27,148,33,59,32,26,32,59,146,33,56,32,249,0,34,58,32,28,148,33,57,32,56,32,57,146,34,55,252,0,33,54,32,53,32,54,16,16,26,11,11,32,247,0,34,197,0,65,1,106,33,247,0,32,248,0,34,198,0,32,22,146,33,248,0,32,249,0,34,199,0,32,24,146,33,249,0,12,1,11,11,32,246,0,34,200,0,32,6,106,33,246,0,32,244,0,34,201,0,32,23,146,33,244,0,32,245,0,34,202,0,32,25,146,33,245,0,12,1,11,11,65,0,11,10,0,32,0,32,1,16,0,65,0,11,10,0,32,0,32,1,16,1,65,0,11,9,0,32,0,32,1,16,19,26,11,24,1,2,127,65,128,200,51,32,1,108,34,3,32,1,108,33,2,32,0,32,2,16,20,11,10,0,32,0,32,1,16,7,65,0,11,10,0,32,0,32,1,16,9,65,0,11,11,32,1,0,65,144,206,0,11,24,0,0,0,0,0,0,0,0,224,255,255,255,0,0,0,0,0,0,0,0,0,0,0,0,0,29,4,110,97,109,101,0,22,21,97,105,114,105,100,101,114,47,109,111,110,111,51,100,64,48,46,49,50,46,48,0,71,9,112,114,111,100,117,99,101,114,115,2,8,108,97,110,103,117,97,103,101,1,7,77,111,111,110,66,105,116,0,12,112,114,111,99,101,115,115,101,100,45,98,121,1,5,109,111,111,110,99,20,118,49,46,48,46,48,45,114,99,50,43,99,97,55,52,101,98,101,54,100]);
const clock=()=>typeof performance!=='undefined'&&performance.now?performance.now():Date.now();
const pathTest=true;
export default {
 data:{label:'准备中'},
 onReady(){
   this.visible=true;
   const canvas=wx.createCanvasContext('track');
   orbitTest(bytes.buffer,canvas,clock,(i,n)=>this.setData({label:(i+1)+'/4   '+n}),pathTest).then(tick=>{
     if(!this.visible)return;
     const beginAt=clock()+3000;
     console.log('MONO3D ready');
     const run=()=>{
       if(!this.visible)return;
       const t=clock(),result=t>=beginAt&&tick(t);
       if(result){
         for(const row of result)console.log('MONO3D '+JSON.stringify(row));
         this.setData({label:'已结束'});return;
       }
       this.raf=requestAnimationFrame(run);
     };
     run();
   }).catch(e=>{if(this.visible)this.setData({label:'加载失败'});console.error(String(e))});
 },
 onHide(){this.visible=false;if(this.raf!=null)cancelAnimationFrame(this.raf)},
 onUnload(){this.onHide()}
}
</script>
<page><view class="body"><canvas id="track" class="plane" width="480" height="352"/><text class="title">Mono3D</text><text class="version">{{label}}</text></view></page>
<style>.body{width:480px;height:352px;background-color:#000000;}.plane{position:absolute;left:0;top:0;width:480px;height:352px;}.title{position:absolute;left:12px;top:7px;font-size:21px;color:#57ff88;}.version{position:absolute;right:12px;top:7px;font-size:16px;color:#85ff99;}</style>
