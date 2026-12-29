// Numeric projections of one continuous layer read. Never splice reads or
// infer an anchor change from a gap in the page clock.
const us=1e6

// Each projected timestamp is rounded to its recorded unit. Each independent
// compositor interval was floored to us. An anchor offset is relative to one
// common reference, rounded to us. Missing offsets stay unknown.
export function checkMapping(times,gaps,offsets,unitUs,clockErrMs){
  const tolerance=unitUs+1
  let missing=0,switches=0,jumps=0,explained=0,maxDeltaUs=0,maxResidualUs=null
  let firstConflict=null,firstJump=null,firstUnresolved=null,lo,hi
  let minOffset=Infinity,maxOffset=-Infinity
  for(let i=0;i<times.length;i++){
    const offset=offsets?.[i]
    if(offset==null)missing++
    else{
      minOffset=Math.min(minOffset,offset)
      maxOffset=Math.max(maxOffset,offset)
    }
    if(i){
      const deltaUs=times[i]-times[i-1]-gaps[i-1]
      const shift=offset==null||offsets[i-1]==null?null:offset-offsets[i-1]
      const residual=shift==null?null:Math.abs(deltaUs-shift)
      maxDeltaUs=Math.max(maxDeltaUs,Math.abs(deltaUs))
      if(residual!=null){
        maxResidualUs=Math.max(maxResidualUs??0,residual)
        if(shift!==0)switches++
      }
      const conflict=residual!=null&&residual>tolerance||maxOffset-minOffset>clockErrMs*2000+1
      if(conflict)firstConflict??=i
      if(Math.abs(deltaUs)>tolerance){
        jumps++
        firstJump??={index:i,deltaUs,anchorStepUs:shift}
        if(shift!=null&&!conflict)explained++
        else firstUnresolved??={index:i,deltaUs}
      }
    }
    if(offset==null){lo=hi=undefined;continue}
    // Pairwise tolerances alone can hide cumulative drift. Propagate the
    // feasible interval of de-anchored times in integer ns down the chain.
    const center=(times[i]-offset)*1000,half=tolerance*500
    if(lo===undefined){
      lo=center-half
      hi=center+half
    }else{
      lo=Math.max(center-half,lo+gaps[i-1]*1000)
      hi=Math.min(center+half,hi+gaps[i-1]*1000+999)
      if(lo>hi)firstConflict??=i
    }
  }
  return {unitUs,clockErrMs,pairs:gaps.length,missing,switches,jumps,explained,
    maxDeltaUs,maxResidualUs,firstJump,firstUnresolved,firstConflict}
}

// Conditional fixed-refresh model only. Do not coerce variable refresh or
// arbitrary latency samples into a whole number of missed refresh slots.
export function refreshBudget(gaps,hz){
  if(!gaps.length||hz==null)return null
  let cycles=0,one=0,two=0,three=0,fourPlus=0,offGrid=0
  for(const gap of gaps){
    const k=Math.round(gap*hz/us)
    if(k<1||Math.abs(gap*hz-k*us)>hz){offGrid++;continue}
    cycles+=k
    if(k===1)one++
    else if(k===2)two++
    else if(k===3)three++
    else fourPlus++
  }
  if(offGrid)return {hz,offGrid,model:null}
  const empty=cycles-gaps.length,goal=Math.ceil(40*cycles/hz)
  return {hz,offGrid,model:{cycles,one,two,three,fourPlus,empty,
    emptyInFourPlus:empty-two-2*three,
    fillFourPlusHz:(cycles-two-2*three)*hz/cycles,
    keepOnlyTriplesHz:(cycles-2*three)*hz/cycles,
    for40Hz:hz<40?null:{minSingles:Math.max(0,2*goal-cycles),
      maxTriples:Math.min(Math.floor(cycles/3),Math.floor((cycles-goal)/2))}}}
}
