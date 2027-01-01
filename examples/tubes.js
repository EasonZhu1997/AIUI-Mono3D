import {transform,product} from '../lib/matrix.js';
import {createTubes} from '../lib/tubes.js';
import {rings,pose} from './orbit.js';

export function tubeOrbit(ctx,steps=24){
  if(!Number.isInteger(steps)||steps<6||steps>128)throw new RangeError('steps');
  // The rings orbit at 4.45 m, with the middle half of midpoints about ±0.13 m away.
  const tubes=createTubes(steps*rings.length,undefined,{lightRange:[4,4.9]});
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
