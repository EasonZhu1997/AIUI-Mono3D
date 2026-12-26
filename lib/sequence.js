// Optional replay of a fixed view. M3S1 uses little-endian words:
// header (8 x u16), 256 RGBA entries, count+2 u32 offsets in words, u16 ops.
// M3S2 uses bit 31 of each frame offset to mark a key, with a maximum
// interval in the header. The wrap transition and end are never marked.
// A normal op skips 0..254 pixels then writes one palette entry. 0xffNN
// skips 255 * (NN + 1) pixels without writing, so colour 255 is always usable.
const header=16, table=header+256*4;
const littleEndian=new Uint8Array(new Uint16Array([1]).buffer)[0]===1;
function dimensions(width,height,count,fps,interval){
  if(!littleEndian)throw Error('sequence requires little endian');
  if(![width,height,count,fps,interval].every(v=>Number.isInteger(v)&&v>0)||
     width>480||height>352||count>65535||fps>240||interval>65535)
    throw new RangeError('invalid sequence dimensions or timing');
}
function rgba(data,n){
  if(!(data instanceof Uint8Array||data instanceof Uint8ClampedArray)||
     data.byteLength!==4*n||data.byteOffset%4)throw new RangeError('expected aligned RGBA frame');
  return new Uint32Array(data.buffer,data.byteOffset,n);
}

// One pass over the same pixels. Each write uses one word plus an extra
// word for every group of up to 256 long skips.
function writeWords(gap){
  return gap<255?1:1+Math.ceil(Math.floor(gap/255)/256);
}
function keyCost(pixels,previous){
  let extra=0,keyCursor=0,deltaCursor=0;
  for(let i=0;i<pixels.length;i++){
    if(pixels[i]){
      extra+=writeWords(i-keyCursor);
      keyCursor=i+1;
    }
    if(pixels[i]!==previous[i]){
      extra-=writeWords(i-deltaCursor);
      deltaCursor=i+1;
    }
  }
  return extra;
}

// Shortest path from the first key to the end sentinel. Replacing a delta
// by a key costs extra[i] words (can be negative at a cut). A monotone
// queue finds the cheapest predecessor within the allowed seek distance.
function plan(extra,limit){
  const n=extra.length, cost=new Float64Array(n+1);
  const parent=new Uint16Array(n+1),queue=new Uint16Array(n+1);
  let head=0,tail=1;
  for(let i=1;i<=n;i++){
    while(queue[head]<i-limit)head++;
    parent[i]=queue[head];
    cost[i]=cost[parent[i]]+(i===n?0:extra[i]);
    while(tail>head&&cost[queue[tail-1]]>cost[i])tail--;
    queue[tail++]=i;
  }
  const keys=new Uint8Array(n);
  for(let i=n;i>0;){i=parent[i];keys[i]=1;}
  return keys;
}

// Build offline. draw(frameIndex, seconds) may return the same view each time.
export function bakeSequence({count,draw,width=480,height=352,fps=40,
                             keyInterval=fps,maxKeyInterval=fps*2,maxBytes=16*1024*1024}){
  const auto=keyInterval==='auto';
  dimensions(width,height,count,fps,auto?maxKeyInterval:keyInterval);
  const params={count,draw,width,height,fps,maxBytes};
  if(!auto)return encode(params,keyInterval);
  // Spool only the cheaper representation of each frame. This lower bound
  // respects maxBytes even if the optimum needs extra keys to bound seeks.
  const extra=new Int32Array(count);
  const spool=encode(params,count,(i,pixels,previous)=>{
    if(i)extra[i]=keyCost(pixels,previous);
    return i===0||extra[i]<0;
  });
  const keys=plan(extra,maxKeyInterval);
  const first=keys.indexOf(1,1),interval=first<0?count:first;
  // Emit legacy M3S1 whenever a uniform interval describes this exact plan.
  const regular=keys.every((key,i)=>key===+(i%interval===0));
  // If the seek bound requires no additional keys, the palette, all ops
  // and the wrap delta are already final. Only fix up the private header.
  const offsets=new Uint32Array(spool.buffer,table,count);
  if(keys.every((key,i)=>key===(offsets[i]>>>31))){
    const meta=new Uint16Array(spool.buffer,0,8);
    meta[6]=regular?interval:maxKeyInterval;
    if(regular){
      meta[1]=0x3153;
      for(let i=0;i<count;i++)offsets[i]&=0x7fffffff;
    }
    return spool;
  }
  const source=new SequencePlayer(spool);
  params.draw=i=>source.seek(i);
  return regular?encode(params,interval):encode(params,maxKeyInterval,i=>keys[i]);
}

function encode({count,draw,width,height,fps,maxBytes},keyInterval,isKey){
  dimensions(width,height,count,fps,keyInterval);
  const n=width*height, start=table+4*(count+2);
  if(!Number.isSafeInteger(maxBytes)||maxBytes<start||maxBytes>0xffffffff)
    throw new RangeError('invalid sequence byte budget');
  const limit=Math.floor((maxBytes-start)/2);
  let ops=new Uint16Array(Math.min(limit,32768)), used=0;
  function emit(op){
    if(used===limit)throw new RangeError('sequence exceeds byte budget');
    if(used===ops.length){
      const larger=new Uint16Array(Math.min(limit,used*2));
      larger.set(ops);ops=larger;
    }
    ops[used++]=op;
  }
  const colours=new Map(), offsets=new Uint32Array(count+2), previous=new Uint32Array(n);
  // Store one extra transition back to frame zero. A normal loop never
  // has to repaint the entire first pose, even if the screen is full.
  let first;
  for(let f=0;f<=count;f++){
    const pixels=f===count?first:rgba(draw(f,f/fps),n);
    if(!f)first=pixels.slice();
    if(f<count&&(isKey?isKey(f,pixels,previous):f%keyInterval===0)){
      previous.fill(0);
      if(isKey)offsets[f]|=0x80000000;
    }
    let cursor=0;
    for(let i=0;i<n;i++){
      const colour=pixels[i];
      if(colour===previous[i])continue;
      let index=colours.get(colour);
      if(index===undefined){
        index=colours.size;
        if(index===256)throw new RangeError('more than 256 RGBA colours');
        colours.set(colour,index);
      }
      let gap=i-cursor;
      while(gap>=255){
        const blocks=Math.min(256,Math.floor(gap/255));
        emit(0xff00|(blocks-1));gap-=255*blocks;
      }
      emit((gap<<8)|index);cursor=i+1;
    }
    previous.set(pixels);
    offsets[f+1]=used;
  }
  const buffer=new ArrayBuffer(start+used*2);
  new Uint16Array(buffer,0,8).set([0x334d,isKey?0x3253:0x3153,width,height,count,fps,keyInterval,0]);
  const palette=new Uint32Array(buffer,header,256);
  for(const [colour,index] of colours)palette[index]=colour;
  new Uint32Array(buffer,table,count+2).set(offsets);
  new Uint16Array(buffer,start).set(ops.subarray(0,used));
  return new Uint8Array(buffer);
}

export class SequencePlayer {
  // Keep the clip immutable. The player owns the output between seeks.
  constructor(bytes,target){
    if(!(bytes instanceof Uint8Array)||bytes.length<table||bytes.length%2)
      throw new RangeError('invalid sequence bytes');
    const original=bytes;
    if(bytes.byteOffset%4)bytes=new Uint8Array(bytes);
    const {buffer,byteOffset:base}=bytes;
    const [a,b,w,h,count,fps,key,reserved]=new Uint16Array(buffer,base,8);
    if(a!==0x334d||(b!==0x3153&&b!==0x3253)||reserved)throw Error('expected M3S1 or M3S2');
    dimensions(w,h,count,fps,key);
    const start=table+4*(count+2);
    if(bytes.length<start)throw new RangeError('truncated frame table');
    let offsets=new Uint32Array(buffer,base+table,count+2);
    if(b===0x3253){
      offsets=offsets.slice();
      this.nearest=new Uint16Array(count);
      let last=-1;
      for(let i=0;i<count;i++){
        if(offsets[i]>>>31)last=i;
        if(last<0||i-last>=key)throw new RangeError('invalid key spacing');
        this.nearest[i]=last;
        offsets[i]&=0x7fffffff;
      }
    }
    const ops=new Uint16Array(buffer,base+start,(bytes.length-start)/2);
    if(offsets[0]||offsets[count+1]!==ops.length)throw new RangeError('invalid frame table');
    for(let i=0;i<=count;i++)if(offsets[i]>offsets[i+1])throw new RangeError('invalid frame order');
    this.palette=new Uint32Array(buffer,base+header,256);
    this.offsets=offsets;this.ops=ops;
    this.width=w;this.height=h;this.count=count;this.fps=fps;this.keyInterval=key;
    this.out=rgba(target===undefined?new Uint8Array(w*h*4):target,w*h);
    if(this.out.buffer===original.buffer&&this.out.byteOffset<original.byteOffset+original.byteLength&&
       this.out.byteOffset+this.out.byteLength>original.byteOffset)throw Error('clip overlaps output');
    this.pixels=new Uint8Array(this.out.buffer,this.out.byteOffset,this.out.byteLength);
    this.index=-1;
  }
  keyAt(index){
    if(!Number.isInteger(index)||index<0||index>=this.count)throw new RangeError('frame index');
    return this.nearest?this.nearest[index]:index-index%this.keyInterval;
  }
  // Decode the first pose in bounded slices on a private, zeroed surface.
  // A normal seek supersedes any incomplete work.
  prime(maxOps){
    if(!Number.isInteger(maxOps)||maxOps<1)throw new RangeError('invalid operation budget');
    if(this.index>=0)return true;
    if(!this.pending){this.out.fill(0);this.pending={op:0,dst:0};}
    const p=this.pending,end=Math.min(this.offsets[1],p.op+maxOps);
    p.dst=this.apply(p.op,end,p.dst);
    p.op=end;
    if(end<this.offsets[1])return false;
    this.pending=null;this.index=0;
    return true;
  }
  apply(start,end,dst){
    const {ops,palette,out}=this;
    for(let j=start;j<end;j++){
      const op=ops[j];
      if(op>=0xff00)dst+=255*((op&255)+1);
      else{
        dst+=op>>>8;
        if(dst>=out.length)throw new RangeError('pixel outside frame');
        out[dst++]=palette[op&255];
      }
    }
    if(dst>out.length)throw new RangeError('skip outside frame');
    return dst;
  }
  seek(index){
    let first=this.keyAt(index),last=index;
    if(index===this.index)return this.pixels;
    this.pending=null;
    const {offsets,out}=this;
    if(index===0&&this.index===this.count-1)first=last=this.count;
    else if(this.index>=first&&this.index<index)first=this.index+1;
    else out.fill(0);
    this.index=-1; // A failed seek must not leave a partially valid cache.
    for(let f=first;f<=last;f++)this.apply(offsets[f],offsets[f+1],0);
    this.index=index;
    return this.pixels;
  }
}
