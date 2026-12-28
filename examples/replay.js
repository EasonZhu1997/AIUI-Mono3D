import {tubeOrbit} from './tubes.js';
import {createOrbit} from './orbit.js';
import {FramePacer} from '../lib/pacing.js';
import {scanout} from './scanout.js';
import {rings} from './orbit.js';

// The caller owns the display loop and cancels it when the page is hidden.
// Fixed 30 Hz for A/B tests. Omit rates in your own app for adaptive pacing.
export async function orbitTest(bytes,ctx,clock,onStage=()=>{},pathTest=false,surface){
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
