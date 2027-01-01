// Optional eye-v3 span loop, shared by the stock and the masked kernels.
// Depth, light and both edge intersections use the original f32 expressions.
// The caller has proved a full-size frame, 1 <= X <= 479, 1 <= Y <= 352,
// finite sorted vertices, |al|, |dl| <= 255 and |lstep| <= 1000.
const depth:i32=280000,rgba:i32=960000

// Consume the request before projection, which may trap. Every ordinary
// entry starts at full resolution even after a failed live turn.
let requested=false
export let rowStep=1
export function requestHalf():void{requested=true}
export function beginRows():void{
  rowStep=requested?2:1
  requested=false
}
export function fullRows():void{rowStep=1}

@inline function shade(at:i32,z:f32,l:f32):void{
  if(z>load<f32>(at,depth)){
    store<f32>(at,z,depth)
    // At 3*2^20 the spacing is 1/4. After truncating, even a negative
    // integer in (-2^20,2^20) gives the original low byte times four.
    const offset=reinterpret<i32>(Mathf.trunc(l)+3145728)&1020
    store<u32>(at,load<u32>(offset,3072),rgba)
  }
}

@inline export function scan(line:i32,mid:i32,end:i32,x:f32,y:f32,u:f32,v:f32,
  along:f32,top:f32,bottom:f32,az:f32,zs:f32,zstep:f32,al:f32,ls:f32,lstep:f32,
  longLeft:bool):void{
  for(;line<end;line+=isDefined(MISA_HALF)?rowStep:1){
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
    let z=az+zs*la+zstep*off,l=al+ls*la+lstep*off
    // At 2^21, each integer column advances the bit pattern by four.
    const row=line*(isDefined(MISA_HALF)&&rowStep==2?960:1920)-0x4a000000
    let at=row+reinterpret<i32>(lo+2097152)
    const limit=row+reinterpret<i32>(hi+2097152)
    if(at+4==limit){
      shade(at,z,l)
      continue
    }
    const stop=limit-12
    if(at<stop)do{
      shade(at,z,l)
      z+=zstep;l+=lstep
      shade(at+4,z,l)
      z+=zstep;l+=lstep
      shade(at+8,z,l)
      z+=zstep;l+=lstep
      shade(at+12,z,l)
      z+=zstep;l+=lstep
      at+=16
    }while(at<stop)
    if(at+4<limit){
      shade(at,z,l)
      z+=zstep;l+=lstep
      shade(at+4,z,l)
      z+=zstep;l+=lstep;at+=8
    }
    if(at<limit)shade(at,z,l)
  }
}
