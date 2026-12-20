// Optional replay of a fixed view. M3S1 uses little-endian words:
// header (8 x u16), 256 RGBA entries, count+2 u32 offsets in words, u16 ops.
// A normal op skips 0..254 pixels then writes one palette entry. 0xffNN
// skips 255 * (NN + 1) pixels without writing, so colour 255 is always usable.
const header=16, table=header+256*4;
const littleEndian=new Uint8Array(new Uint16Array([1]).buffer)[0]===1;
function dimensions(width,height,count,fps,interval){
  if(!littleEndian)throw Error('M3S1 requires little endian');
  if(![width,height,count,fps,interval].every(v=>Number.isInteger(v)&&v>0)||
     width>480||height>352||count>65535||fps>240||interval>65535)
    throw new RangeError('invalid sequence dimensions or timing');
}
function rgba(data,n){
  if(!(data instanceof Uint8Array||data instanceof Uint8ClampedArray)||
     data.byteLength!==4*n||data.byteOffset%4)throw new RangeError('expected aligned RGBA frame');
  return new Uint32Array(data.buffer,data.byteOffset,n);
}

// Build offline. draw(frameIndex, seconds) may return the same view each time.
export function bakeSequence({count,draw,width=480,height=352,fps=40,
                              keyInterval=fps,maxBytes=16*1024*1024}){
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
    if(f<count&&f%keyInterval===0)previous.fill(0);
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
  new Uint16Array(buffer,0,8).set([0x334d,0x3153,width,height,count,fps,keyInterval,0]);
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
    if(bytes.byteOffset%4)bytes=new Uint8Array(bytes);
    const {buffer,byteOffset:base}=bytes;
    const [a,b,w,h,count,fps,key,reserved]=new Uint16Array(buffer,base,8);
    if(a!==0x334d||b!==0x3153||reserved)throw Error('expected M3S1');
    dimensions(w,h,count,fps,key);
    const start=table+4*(count+2);
    if(bytes.length<start)throw new RangeError('truncated frame table');
    const offsets=new Uint32Array(buffer,base+table,count+2);
    const ops=new Uint16Array(buffer,base+start,(bytes.length-start)/2);
    if(offsets[0]||offsets[count+1]!==ops.length)throw new RangeError('invalid frame table');
    for(let i=0;i<=count;i++)if(offsets[i]>offsets[i+1])throw new RangeError('invalid frame order');
    this.palette=new Uint32Array(buffer,base+header,256);
    this.offsets=offsets;this.ops=ops;
    this.width=w;this.height=h;this.count=count;this.fps=fps;this.keyInterval=key;
    this.out=rgba(target===undefined?new Uint8Array(w*h*4):target,w*h);
    if(this.out.buffer===buffer&&this.out.byteOffset<base+bytes.length&&
       this.out.byteOffset+this.out.byteLength>base)throw Error('clip overlaps output');
    this.pixels=new Uint8Array(this.out.buffer,this.out.byteOffset,this.out.byteLength);
    this.index=-1;
  }
  seek(index){
    if(!Number.isInteger(index)||index<0||index>=this.count)throw new RangeError('frame index');
    if(index===this.index)return this.pixels;
    const {offsets,ops,palette,out}=this;
    let first=index-index%this.keyInterval, last=index;
    if(index===0&&this.index===this.count-1)first=last=this.count;
    else if(this.index>=first&&this.index<index)first=this.index+1;
    else out.fill(0);
    this.index=-1; // A failed seek must not leave a partially valid cache.
    for(let f=first;f<=last;f++){
      let dst=0;
      const end=offsets[f+1];
      for(let j=offsets[f];j<end;j++){
        const op=ops[j];
        if(op>=0xff00)dst+=255*((op&255)+1);
        else{
          dst+=op>>>8;
          if(dst>=out.length)throw new RangeError('pixel outside frame');
          out[dst++]=palette[op&255];
        }
      }
      if(dst>out.length)throw new RangeError('skip outside frame');
    }
    this.index=index;
    return this.pixels;
  }
}
