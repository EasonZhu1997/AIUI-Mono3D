import {parse} from '../vendor/acorn/acorn.mjs'

// Audit executable sites, not substrings in comments, literals or notes.
// Two copies have the same operands. Require their respective guarded
// crop/band positions and both method captures in order, exactly once.
function instrumentCopies(page,timed){
  const expected=[
    '      this.pic.data.set(pixels)',
    '        pic.data.set(this.pixels)',
    '    data.set(src,offset)',
    '    data.set(strip.view,start)',
    '          const copy=data.set',
    '          copy.call(data,this.region)',
    '    const copy=data.set',
    '      copy.call(data,this.region)',
    '      copy.call(data,this.pixels)',
    ...timed?['    pic.data.set(pixels)']:[]
  ]
  const parts=page.split('<script setup>')
  if(parts.length!==2)throw Error('Invalid eye copy site script')
  const source=parts[1].split('</script>')[0]
  let slot=0,cursor=0,result=''
  function visit(node){
    if(!node||typeof node!=='object')return
    if(node.type==='MemberExpression'){
      const o=node.object,key=node.computed?node.property.value:node.property.name
      if((key==='set'&&(o.name==='data'||o.property?.name==='data'))||o.name==='copy'){
        const from=source.lastIndexOf('\n',node.start)+1,to=source.indexOf('\n',node.end)
        const line=source.slice(from,to)
        if(line!==expected[slot++])throw Error('Unexpected or duplicate eye copy site '+slot)
        if(!line.includes('const copy=')){
          result+=source.slice(cursor,from)+line
            .replace(/^(\s*)([\w.]+)\.set\(/,'$1eyeProbe.copy($2,')
            .replace('copy.call(data,','eyeGuardedCopy(copy,data,')
          cursor=to
        }
      }
    }
    for(const value of Object.values(node))visit(value)
  }
  visit(parse(source,{sourceType:'module',ecmaVersion:'latest'}))
  if(slot!==expected.length)throw Error('Missing eye copy site '+(slot+1))
  return parts[0]+'<script setup>'+result+parts[1].slice(cursor)
}

// Optional diagnostic build only. Keep native ImageData and typed arrays
// intact. Instrument the statement that copies into the upload surface,
// without replacing typed-array prototypes or touching release code.
export function instrumentEye(page,timed){
  function replace(before,after){
    if(page.split(before).length!==2)throw Error('Missing or ambiguous eye trace hook')
    page=page.replace(before,()=>after)
  }
  page=instrumentCopies(page,timed)
  // A synchronous unload may end tracing during a copy. Close only the
  // observer on return, never defer the page teardown or touch it again.
  replace('export default {',`let eyeProbe,eyeCopies
function eyeGuardedCopy(copy,data,src){
  const state=eyeCopies,probe=state.probe
  state.busy++
  const at=probe.now()
  try{return copy.call(data,src)}
  finally{
    probe.span('copy',at)
    if(!--state.busy&&state.closing)finishEyeProbe(probe)
  }
}
function stopEyeProbe(page){
  if(!page.trace)return
  const state=page.eyeCopies
  page.trace=page.eyeCopies=null
  if(state.busy){state.closing=true;return}
  finishEyeProbe(state.probe)
}
function finishEyeProbe(recorder){
  recorder.stop()
  const {slow,perSecond,debug,...summary}=recorder.snapshot()
  console.log('M3D summary '+JSON.stringify(summary))
  if(debug){
    const {recentGaps,accounts,...totals}=debug
    console.log('M3D debug '+JSON.stringify(totals))
    for(const gap of recentGaps)console.log('M3D gap '+JSON.stringify(gap))
    for(const account of accounts)console.log('M3D account '+JSON.stringify(account))
  }
  for(let i=0;i<slow.length;i+=8)console.log('M3D spans '+JSON.stringify([i,slow.slice(i,i+8)]))
  const count=Math.min(perSecond.length,(Math.floor(summary.durationMs/1000)+1)*2)
  for(let i=0;i<count;i+=120)console.log('M3D seconds '+JSON.stringify([i/2,perSecond.slice(i,Math.min(count,i+120))]))
}
export default {`)
  replace("const ctx=wx.createCanvasContext('stage')",`eyeProbe=this.trace=createDebugProbe(createPlaybackTrace({seconds:15300,capacity:1024}),{
        visible:()=>!this.hidden&&this.visible!==false,
        sources:{
          loop:()=>{const s=this.loop?.stats?.();return s&&{draws:s.draws,submissions:s.submissions,hits:s.hits,lookups:s.lookups,hz:s.hz}},
          wasmBytes:()=>(result.instance||result).exports.memory.buffer.byteLength
        }})
      eyeCopies=this.eyeCopies={probe:eyeProbe,busy:0}
      console.log('M3D begin')
      const ctx=eyeProbe.surface(wx.createCanvasContext('stage'),${timed})`)
  replace('  onMemoryWarning(){this.loop?.pressure?.();this.actor?.pressure?.()},',
    `  onMemoryWarning(){
    const at=eyeProbe?.now()
    try{this.loop?.pressure?.();this.actor?.pressure?.()}finally{eyeProbe?.span('pressure',at)}
  },`)
  if(timed){
    replace('this.loop=createEyePlayback(ctx,(result.instance||result).exports,{',
      'this.loop=createEyePlayback(ctx,(result.instance||result).exports,{trace:eyeProbe,')
    replace("    if(e.code==='Backspace')","    if(e.code==='KeyT'){stopEyeProbe(this);return}\n    if(e.code==='Backspace')")
    replace('this.point.hide(state.elapsedMs,state.paused)','this.point.hide(state.elapsedMs,state.paused)\n    stopEyeProbe(this)')
  }else{
    // Use the exact immutable source cells, never row numbers as an
    // approximation for pose equality. Rebind on Wasm memory replacement.
    replace("          this.setData({name:ui.names[m],angle:a+'°'})",
      `          const before=eyeProbe.now()
          try{this.setData({name:ui.names[m],angle:a+'°'})}finally{eyeProbe.span('callback',before)}`)
    replace('this.loop=createDirectShowcase(ctx,(screen,elapsed)=>{',`const source=this.actor.wasm,keys=[],feedback={}
      const sample=this.actor.sample
      let index
      this.actor.sample=function(m,t,y,p,z){
        const at=eyeProbe.now()
        try{index=sample.call(this,m,t,y,p,z);return index}finally{eyeProbe.span('sample',at)}
      }
      const stride=source.pose(1)-source.pose(0)
      if(!Number.isSafeInteger(stride)||stride<=0)throw Error('Invalid pose stride')
      this.loop=createDirectShowcase(ctx,(screen,elapsed)=>{`)
    replace('      },{buffered:false})',`
        if(keys[index]?.buffer!==source.memory.buffer)
          keys[index]=new Uint8Array(source.memory.buffer,source.pose(index),stride)
        feedback.poseKey=keys[index]
        feedback.hit=this.actor.recalled
        return feedback
      },{buffered:false,trace:eyeProbe})`)
    replace("    if(code==='Backspace')","    if(code==='KeyT'){stopEyeProbe(this);return}\n    if(code==='Backspace')")
    replace('1000,!!this.paused)','1000,!!this.paused)\n    stopEyeProbe(this)')
  }
  return page
}
