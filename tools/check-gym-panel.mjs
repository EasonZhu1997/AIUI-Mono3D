// State and fault injection belong outside the paired performance sample.
import assert from 'node:assert/strict'
import {basename} from 'node:path'
import {pathToFileURL} from 'node:url'
import {withBrowser} from './gym-stats-bench.mjs'

async function exercise(){
  const p=window.gymProbe,read=()=>document.getElementById('stats').textContent
  const text=read()
  for(let i=0;i<60;i++)p.advance()
  const steady=read()
  if(!await gym.select(1))throw Error('Boxing did not load')
  for(let i=0;i<20;i++)p.advance()
  const assets=gym.report().assets,boxing=read()
  gym.pause(true)
  const paused=read()
  if(p.pending())throw Error('Paused playback scheduled work')
  // Throw at the real upload boundary. This page is disposable, and the
  // scheduler must report the failed draw without fabricating a submission.
  const before=gym.stats(),put=ctx.putImageData
  try{
    ctx.putImageData=()=>{throw Error('Panel test draw failure')}
    gym.rotate(45)
  }finally{ctx.putImageData=put}
  const failed=gym.stats(),error=read()
  gym.rotate(0)
  const recovered=gym.stats(),recoveryText=read()
  if(p.pending())throw Error('Paused recovery scheduled work')
  document.getElementById('simulate').click()
  const roll=document.getElementById('roll')
  roll.value='9'
  const start=gym.stats().submissions
  roll.dispatchEvent(new Event('input'))
  if(p.pending()||gym.stats().submissions!==start+1||!read().includes(' '+(start+1)+' submits '))
    throw Error('Paused 3DoF input did not publish exactly one submission')
  return {text,steady,boxing,cache:assets&&[assets.cacheBytes,assets.cachePeak],
    paused,error,recoveryText,rollText:read(),phase:failed.lastErrorPhase,errors:failed.errors,
    counts:[before.submissions,failed.submissions,recovered.submissions]}
}

const args=process.argv.slice(2)
if(!args.length)throw Error('node tools/check-gym-panel.mjs gym.html [more gym files...]')
const result=await withBrowser(async(product,load)=>{
  const pages=[]
  for(const file of args){
    const url=pathToFileURL(file).href
    const rect='[canvas.getBoundingClientRect().top,canvas.getBoundingClientRect().width]'
    const stock=await load(url,'replay',async(call,evaluate)=>{
      await evaluate('window.gymProbe.ready')
      return evaluate(rect)
    })
    const info=await load(url+'#mono3d-stats','replay',async(call,evaluate)=>{
      await evaluate('window.gymProbe.ready')
      assert.deepEqual(await evaluate(rect),stock,'Desktop panel shifted the scene')
      const report=await evaluate('('+exercise+')()')
      await call('Emulation.setDeviceMetricsOverride',{width:360,height:760,mobile:false,deviceScaleFactor:1})
      const fits=await evaluate(`(()=>{
        const el=document.getElementById('stats')
        return el.scrollWidth<=el.clientWidth&&el.scrollHeight<=el.clientHeight&&
          el.getBoundingClientRect().bottom<=canvas.getBoundingClientRect().top
      })()`)
      assert.ok(fits,'Narrow panel clipped the reading or overlapped the scene')
      return report
    })
    assert.match(info.steady,/30\.0\/s .* p95 0\.00 ms .* fixed .* hit — .* cache — .* 0 errors/)
    assert.notEqual(info.steady,info.text)
    assert.ok(info.boxing.includes('cache '+(info.cache?info.cache.join('/')+' B':'—')))
    assert.match(info.paused,/^paused .* —\/s/)
    assert.match(info.error,/1 error .* draw$/)
    assert.equal(info.phase,'draw')
    assert.equal(info.errors,1)
    const [before,failed,recovered]=info.counts
    assert.equal(failed,before)
    assert.equal(recovered,before+1)
    assert.ok(info.recoveryText.includes(' '+recovered+' submits '),info.recoveryText)
    pages.push({file:basename(file),...info})
  }
  return {product,offline:true,clock:'virtual',injectedErrorsPerPage:1,pages}
})
console.log(JSON.stringify(result,null,2))
