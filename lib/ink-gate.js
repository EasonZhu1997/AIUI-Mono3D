// Poll only at lifecycle and input boundaries, async continuations and queued
// drawing jobs. A revoked job uses the player's own hide/cancel path.
export function inkBlocked(page,retry=false){
  try{if(navigator.renderingEnabled!==false)return false}catch{return false}
  if(retry)page.retryInk=true
  page.onHide()
  return true
}

export function inkShow(page){
  if(page.dead||page.closed||inkBlocked(page))return false
  if(page.retryInk){
    page.retryInk=false
    page.onReady()
  }
  return true
}

// Keep the original timer pairs, display timestamp and zero-valued handles.
// Do not grant a display binding or install a global timer override.
export function inkTiming(page,host){
  const guard=fn=>fn&&((run,...args)=>fn(t=>{if(!inkBlocked(page))run(t)},...args))
  return {now:host.now,createCanvas:host.createCanvas,
    setTimeout:guard(host.setTimeout),clearTimeout:host.clearTimeout,
    get requestAnimationFrame(){return guard(host.requestAnimationFrame)},
    get cancelAnimationFrame(){return host.cancelAnimationFrame}}
}
