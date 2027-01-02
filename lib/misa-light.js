// Version 1 settings for the opt-in Gym and R2 kernels. Parse once when
// building a project or changing a light, never during normal frame playback.
export function misaLight(setting){
  if(setting==='original')return 0
  if(setting==='enhanced')setting='dual,outline,contact'
  if(typeof setting!=='string')throw TypeError('Misa light setting')
  let mode=0
  for(const token of setting.split(',')){
    const outline=token==='outline'||/^outline=[1-9][0-9]{0,2}$/.test(token)
    const bits=outline?(token==='outline'?160:Number(token.slice(8))):
      token==='key'?256:token==='fill'?512:token==='dual'?768:
      token==='left'?1024:token==='contact'?2048:0
    if(!bits||(outline&&bits>255)||(mode&(outline?255:bits)))
      throw RangeError('Invalid or duplicate Misa light: '+token)
    mode|=bits
  }
  if((mode&1024)&&!(mode&768))throw RangeError('Left requires a key or fill light')
  return mode
}
