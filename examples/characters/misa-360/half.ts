// Only the optional R2 build exports this uncached, moving-view entry.
// All ordinary calls keep the original render, present and band contracts.
export {init,pose,render,band,present} from './cpu'
import {render} from './cpu'
import {requestHalf,rowStep} from '../misa-live/turn'

export function turn(frame:i32,a:f32,b:f32,c:f32,d:f32,zoom:f32):i32{
  requestHalf()
  render(frame,a,b,c,d,zoom,480,352)
  if(rowStep==1)return 0 // wide: a complete plane, including both margins
  // Each computed row covers two display rows. Pack directly into the
  // normal upload rectangle. Never offer this scratch image to a cache.
  let src=960000+144*4,dst=2540000
  for(let y=0;y<176;y++){
    memory.copy(dst,src,768)
    memory.copy(dst+768,src,768)
    src+=1920;dst+=1536
  }
  return 2540000
}
