// Optional browser verification, in a separate process from the example.
// Reuse the repository's offline browser. No clock overrides or trace.
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {withBrowser} from '../../tools/gym-stats-bench.mjs'

const [file,image,...extra]=process.argv.slice(2)
if(!file?.endsWith('.html')||!image?.endsWith('.png')||extra.length)
  throw Error('node examples/debug-panel/check.mjs <local.html> <new.png>')

async function exercise(){
  const get=id=>document.getElementById(id)
  const read=key=>get('stats').querySelector('[data-metric="'+key+'"] dd').textContent
  const check=(ok,reason)=>{if(!ok)throw Error(reason)}
  const wait=async condition=>{
    for(let i=0;i<600;i++){
      if(!get('notice').hidden)throw Error(get('notice').textContent)
      if(condition())return
      await new Promise(resolve=>requestAnimationFrame(resolve))
    }
    throw Error('Missing submission window')
  }
  await wait(()=>!get('controls').disabled&&Number.isFinite(parseFloat(read('rate'))))
  const ctx=get('screen').getContext('2d')
  check(ctx.getImageData(0,0,480,352).data.some((x,i)=>i%4===1&&x>0),'No visible character')
  get('pause').click()
  check(read('state')==='已暂停'&&read('rate')==='—','Pause did not close the window')
  get('motion').value='3'
  get('motion').dispatchEvent(new Event('change'))
  get('power').click()
  check(read('tier')==='低功耗','Power hint')
  get('power').click()
  const raster=!get('pressure').hidden
  if(raster){
    get('pressure').click()
    check(/^0 \/ /.test(read('raster')),'Cache not released')
    get('pressure').click()
    check(get('pressure').textContent==='释放缓存','Cache not restored')
  }else check(read('raster')==='—','Unexpected cache data')
  get('toggle').click()
  check(get('stats').hidden,'Disabled panel visible')
  get('pause').click()
  get('toggle').click()
  await wait(()=>Number.isFinite(parseFloat(read('rate'))))
  check(read('state')==='播放中'&&read('p95')!=='—'&&read('error')==='—','Resume failed')
  check(document.documentElement.scrollWidth<=innerWidth,'Horizontal overflow')
  return {kernel:get('source').textContent,raster,clip:get('motion').selectedOptions[0].textContent,
    fields:Object.fromEntries([...get('stats').children].map(row=>[row.dataset.metric,row.lastChild.textContent]))}
}

const report=await withBrowser(async(product,load)=>load(pathToFileURL(file).href,null,async(call,evaluate)=>{
  const state=await evaluate('('+exercise+')()')
  const {data}=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})
  const png=Buffer.from(data,'base64')
  assert.ok(png.length>8&&png.subarray(1,4).toString()==='PNG')
  writeFileSync(image,png,{flag:'wx'})
  return {product,offline:true,...state}
}))
console.log(JSON.stringify(report,null,2))
