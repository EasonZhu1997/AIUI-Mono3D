import assert from 'node:assert/strict'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {withBrowser} from './gym-stats-bench.mjs'

const [dir,...extra]=process.argv.slice(2)
if(!dir?.trim()||extra.length)throw Error('node tools/check-starters.mjs <directory>')

// No timing shims or gym probe. Exercise the templates exactly as opened.
async function inspect(name){
  const $=s=>document.querySelector(s)
  const canvas=$('canvas'),ctx=canvas.getContext('2d')
  const {width,height}=canvas
  const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
  const wait=async fn=>{
    for(let i=0;i<240;i++){if(fn())return;await frame()}
    throw Error(name+' stalled: '+$('#error')?.textContent)
  }
  if(name==='cube'){
    await wait(()=>!$('#pause').disabled)
    $('#gaze').click()
    if($('#gaze').ariaPressed!=='true')throw Error('No simulated pointing')
    $('#tap').click()
    $('[data-face]').click()
    if($('#back').hidden)throw Error('No selection')
    $('#back').click()
    $('#exit').click()
    if($('#closed').hidden)throw Error('Cannot exit')
    $('#enter').click()
    await wait(()=>!$('#pause').disabled)
  }
  if(name==='gym'){
    await wait(()=>$('#fixed').ariaPressed==='true'&&!$('#play').disabled)
    $('#simulate').click()
    if($('#simulate').ariaPressed!=='true')throw Error('No simulated 3DoF')
    $('#fixed').click()
    if($('#fixed').ariaPressed!=='true')throw Error('Cannot reset view')
  }
  const pixels=()=>ctx.getImageData(0,0,width,height).data
  await wait(()=>pixels().some((n,i)=>i%4===1&&n>0))
  const first=pixels()
  let changed=false
  for(let i=0;i<12;i++){
    await frame()
    if(pixels().some((n,j)=>first[j]!==n)){changed=true;break}
  }
  const green=first.filter((_,j)=>j%4===1)
  if(!green.some(n=>n!==green[0]))throw Error(name+' uniform canvas')
  return {width,height,changed}
}

const result=await withBrowser(async(product,load)=>{
  const pages={}
  for(const name of ['static','cube','gym']){
    const url=pathToFileURL(join(dir,name+'.html'))
    const page=await load(url.href,null,(_,evaluate)=>evaluate('('+inspect+')('+JSON.stringify(name)+')'))
    const scale=name==='gym'?2:1
    assert.deepEqual(page,{width:480*scale,height:352*scale,changed:name!=='static'},name)
    pages[name]=page
  }
  return {product,offline:true,pages}
})
console.log(JSON.stringify(result,null,2))
