// Scratch input at 4096, 256-entry RGBA palette at 2048.
// Read one independently seekable row list. The caller verifies the frame
// extent before copying; malformed runs must not cross the output rectangle.
// Two adjacent RGBA samples map to two exact RGBA pixels in one
// 64-bit read. 512 KiB, shared by all poses and never copied into the AIX.
export function pairs():void {
  for(let k=0;k<65536;k++){
    const p=917504+(k<<3)
    store<u32>(p,load<u32>(2048+((k&255)<<2)))
    store<u32>(p+4,load<u32>(2048+((k>>>8)<<2)))
  }
}
export function paint(end:i32,w:i32,h:i32):i32 {
  if(w<=0||h<=0||w>480||h>352||end<=4096||end>196608)return 0
  let p=4096,base=196608
  memory.fill(base,0,w*h*4)
  for(let y=0;y<h;y++){
    let x=0,n=0
    if(w<=255){
      if(p+2>end)return 0
      x=i32(load<u8>(p));n=i32(load<u8>(p+1));p+=2
    }else{
      if(p+4>end)return 0
      x=i32(load<u16>(p));n=i32(load<u16>(p+2));p+=4
    }
    if(x+n>w||p+n>end)return 0
    let out=base+(x<<2)
    const stop=p+n
    while(p+8<=stop){
      const a=load<u32>(p)
      const b=load<u32>(p+4)
      store<u64>(out,load<u64>(917504+((a&65535)<<3)))
      store<u64>(out+8,load<u64>(917504+((a>>>16)<<3)))
      store<u64>(out+16,load<u64>(917504+((b&65535)<<3)))
      store<u64>(out+24,load<u64>(917504+((b>>>16)<<3)))
      p+=8;out+=32
    }
    while(p+2<=stop){
      store<u64>(out,load<u64>(917504+(i32(load<u16>(p))<<3)))
      p+=2;out+=8
    }
    while(p<stop){
      store<i32>(out,load<u32>((i32(load<u8>(p))<<2)+2048));p++;out+=4
    }
    base+=w*4
  }
  return p==end?1:0
}
