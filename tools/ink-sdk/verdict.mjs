// Pass/fail rules for one func.mjs record, and a page-by-page comparison of
// two runs (for example 0.22.1 against 0.21.1, or against an earlier run).
// A page passes when it paints, throws nothing, logs no error, requests nothing
// outside the local server, and its blank-page hide/show variant also runs clean.
export function verdict(rec){
  const why=[]
  if(rec.harnessError)why.push('harness: '+rec.harnessError)
  if(rec.variantError)why.push('variant harness: '+rec.variantError)
  if(!(rec.paint?.lit>0))why.push('no lit pixels')
  if(rec.problems?.length)why.push(rec.problems.length+' problem(s): '+rec.problems[0])
  if(rec.variantProblems?.length)why.push(rec.variantProblems.length+' variant problem(s): '+rec.variantProblems[0])
  if(rec.external?.length||rec.variantExternal?.length)why.push('external request: '+(rec.external?.[0]||rec.variantExternal?.[0]))
  if(rec.hideShow&&!(rec.hideShow.shownLit>0))why.push('blank after show')
  if(rec.hideShow?.afterDestroy?.length)why.push('error after destroy')
  const notes=[]
  if(!rec.animating)notes.push('not animating')
  if(rec.hideShow&&rec.animating&&!rec.hideShow.animatingAfterShow)notes.push('stopped after hide/show')
  if(rec.firstFrame?.ref==='node'&&rec.firstFrame.equal<1)notes.push('first frame vs node '+rec.firstFrame.equal)
  return {pass:why.length===0,why,notes}
}

const sig=r=>({lit:r.paint?.lit,hash:r.paint?.hash,animating:r.animating,ff:r.firstFrame?.ref?r.firstFrame.equal:null,
  inputs:(r.inputs||[]).map(i=>i.frameChanged?1:0).join(''),consumed:(r.inputs||[]).map(i=>i.consumed===true?1:0).join(''),
  show:r.hideShow?[r.hideShow.shownLit>0,r.hideShow.animatingAfterShow]:null,problems:(r.problems?.length||0)+(r.variantProblems?.length||0),
  external:(r.external?.length||0)+(r.variantExternal?.length||0)})

// a and b: arrays of func.mjs records. Returns the pages whose signature differs.
export function compareRuns(a,b){
  const byId=new Map(b.map(r=>[r.id,r])),changes=[]
  for(const r of a){
    const o=byId.get(r.id)
    if(!o){changes.push({id:r.id,change:'missing in second run'});continue}
    const x=sig(r),y=sig(o),diff=Object.keys(x).filter(k=>JSON.stringify(x[k])!==JSON.stringify(y[k]))
    if(diff.length)changes.push({id:r.id,change:diff.map(k=>k+': '+JSON.stringify(x[k])+' -> '+JSON.stringify(y[k])).join('; ')})
  }
  for(const o of b)if(!a.some(r=>r.id===o.id))changes.push({id:o.id,change:'missing in first run'})
  return changes
}
