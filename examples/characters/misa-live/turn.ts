// Optional eye-v3 span loop, shared by the stock and the masked kernels.
// Depth and both edge intersections use the original f32 expressions.
// The caller has proved a full-size frame, 1 <= X <= 479, 1 <= Y <= 352,
// finite sorted vertices, |al|, |dl| <= 255 and |lstep| <= 1000.
const depth:i32=280000,rgba:i32=960000

@inline function palette(l:f32):u32{
  // At 3*2^20 the spacing is 1/4. After truncating, even a negative
  // integer in (-2^20,2^20) gives the original low byte times four.
  const offset=reinterpret<i32>(Mathf.trunc(l)+3145728)&1020
  return load<u32>(offset,3072)
}

@inline function shade(at:i32,z:f32,l:f32,spanColor:u32):void{
  if(z>load<f32>(at,depth)){
    store<f32>(at,z,depth)
    store<u32>(at,isDefined(MISA_SPAN_LIGHT)?spanColor:palette(l),rgba)
  }
}

@inline function nextLight(l:f32,step:f32):f32{
  // Avoid carrying an unused f32 recurrence around the reduced loop.
  return isDefined(MISA_SPAN_LIGHT)?<f32>0:l+step
}

@inline export function scan(line:i32,mid:i32,end:i32,x:f32,y:f32,u:f32,v:f32,
  along:f32,top:f32,bottom:f32,az:f32,zs:f32,zstep:f32,al:f32,ls:f32,lstep:f32,
  longLeft:bool):void{
  const halfSlope=isDefined(MISA_SPAN_LIGHT)?lstep*.5:0
  for(;line<end;line+=isDefined(MISA_HALF_ROWS)?2:1){
    const la=f32(line)-y,ax=x+along*la,bx=line<mid?x+top*la:u+bottom*(f32(line)-v)
    // R2 with the turn table uses a single span loop for both windings.
    // For finite edges ceil is monotone. Keep ax as the interpolation
    // origin, even when it is the right edge or the edges cross.
    let lo:f32,hi:f32
    if(isDefined(MISA_TURN_MASK)){
      lo=Mathf.ceil(min<f32>(ax,bx))
      hi=Mathf.ceil(max<f32>(ax,bx))
      if(lo==hi)continue
    }else{
      lo=Mathf.ceil(longLeft?ax:bx);hi=Mathf.ceil(longLeft?bx:ax)
      if(lo>=hi){
        if(lo==hi)continue
        const tmp=lo;lo=hi;hi=tmp
      }
    }
    const off=lo-ax
    let z=az+zs*la+zstep*off,l:f32=isDefined(MISA_SPAN_LIGHT)?<f32>0:al+ls*la+lstep*off
    // Optional half-row build only. Sample the geometric midpoint before
    // rounding either edge.
    const spanColor=isDefined(MISA_SPAN_LIGHT)?palette(al+ls*la+halfSlope*(bx-ax)):0
    // At 2^21, each integer column advances the bit pattern by four.
    const row=line*(isDefined(MISA_HALF_ROWS)?960:1920)-0x4a000000
    let at=row+reinterpret<i32>(lo+2097152)
    const limit=row+reinterpret<i32>(hi+2097152)
    if(isDefined(MISA_SHORT_SPANS)){
      // lo < hi, both integral. End on the last pixel without a separate
      // tail loop or advancing either f32 accumulator beyond the span.
      do{
        shade(at,z,l,spanColor)
        if(at+4==limit)break
        z+=zstep;l=nextLight(l,lstep)
        shade(at+4,z,l,spanColor)
        if(at+8==limit)break
        z+=zstep;l=nextLight(l,lstep)
        shade(at+8,z,l,spanColor)
        if(at+12==limit)break
        z+=zstep;l=nextLight(l,lstep)
        shade(at+12,z,l,spanColor)
        if(at+16==limit)break
        z+=zstep;l=nextLight(l,lstep)
        at+=16
      }while(true)
      continue
    }
    if(at+4==limit){
      shade(at,z,l,spanColor)
      continue
    }
    const stop=limit-12
    if(at<stop)do{
      shade(at,z,l,spanColor)
      z+=zstep;l=nextLight(l,lstep)
      shade(at+4,z,l,spanColor)
      z+=zstep;l=nextLight(l,lstep)
      shade(at+8,z,l,spanColor)
      z+=zstep;l=nextLight(l,lstep)
      shade(at+12,z,l,spanColor)
      z+=zstep;l=nextLight(l,lstep)
      at+=16
    }while(at<stop)
    if(at+4<limit){
      shade(at,z,l,spanColor)
      z+=zstep;l=nextLight(l,lstep)
      shade(at+4,z,l,spanColor)
      z+=zstep;l=nextLight(l,lstep);at+=8
    }
    if(at<limit)shade(at,z,l,spanColor)
  }
}
