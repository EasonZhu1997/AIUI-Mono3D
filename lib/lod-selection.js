// Runtime only needs the ordered area thresholds, never the collapse heap.
export function validateLodTiers(tiers){
  if(!Array.isArray(tiers))throw RangeError('LOD tiers')
  let lastEnter=Infinity,lastRatio=1
  for(const {ratio,enter,exit} of tiers){
    if(!Number.isFinite(ratio)||ratio<=0||ratio>=lastRatio||
       !Number.isFinite(enter)||!Number.isFinite(exit)||enter<0||enter>=exit||exit>=lastEnter)
      throw RangeError('LOD thresholds')
    lastEnter=enter
    lastRatio=ratio
  }
}

// projectedPixels may come from the last visible frame. No simplification,
// projection or allocation occurs here. The caller owns the previous index.
export function selectLod(levels,projectedPixels,previous=0){
  if(!Array.isArray(levels)||!Number.isInteger(previous)||previous<0||previous>=levels.length||
     !Number.isFinite(projectedPixels)||projectedPixels<0)throw RangeError('LOD selection')
  let level=previous
  while(level>0&&projectedPixels>=levels[level].exit)level--
  while(level+1<levels.length&&projectedPixels<=levels[level+1].enter)level++
  return level
}
