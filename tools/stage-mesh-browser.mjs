// This tool accepts only an explicitly supplied headless shell. The shared
// pipe runner enforces a fresh profile and offline targets before navigation.
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {basename,join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {withBrowser} from './gym-stats-bench.mjs'

const [html,out]=process.argv.slice(2),shell=process.env.STAGE_CHROMIUM
if(!shell||basename(shell)!=='chrome-headless-shell'||!html||!out)
  throw Error('Set STAGE_CHROMIUM to a headless shell and pass FILE.html NEW_DIRECTORY')
const temp=mkdtempSync(join(tmpdir(),'mesh-shell-'))
const launcher=join(temp,'shell')
process.env.STAGE_CHROMIUM=resolve(shell)
process.env.CHROME_BIN=launcher

async function exercise(){
  const find=id=>document.getElementById(id)
  const next=()=>new Promise(resolve=>requestAnimationFrame(resolve))
  const state=()=>{
    const error=find('error').textContent
    if(error)throw Error(error)
    return find('status').textContent
  }
  const wait=async test=>{
    for(let i=0;i<180;i++){
      if(test(state()))return
      await next()
    }
    throw Error('Stalled: '+state())
  }
  const mode=value=>{
    find('mode').value=value
    find('mode').dispatchEvent(new Event('change'))
  }
  const samples=[]
  const read=()=>{
    const ctx=find('plane').getContext('2d')
    const rgba=ctx.getImageData(0,0,480,352).data
    const ink=rgba.reduce((n,v,i)=>n+(i%4===3&&v>0),0)
    if(!ink)throw Error('Empty screen')
    samples.push({status:state(),ink})
    return rgba
  }
  await wait(s=>s.includes('2 次 draw'))
  const first=state()
  await wait(s=>s!==first)
  find('pause').click()
  const paused=state()
  for(let i=0;i<4;i++)await next()
  if(paused!==state())throw Error('Pause advanced')
  mode('pair')
  const control=read()
  find('batch').click()
  const batch=read()
  if(!batch.every((x,i)=>x===control[i])||!state().includes('1 次 draw'))throw Error('Batch mismatch')
  find('cross').click()
  find('yaw').value='42'
  find('yaw').dispatchEvent(new Event('input'))
  find('scale').click()
  read()
  if(!state().startsWith('2×'))throw Error('No 2x sampling')
  mode('solo')
  read()
  mode('r2')
  const cold=read()
  if(!state().includes('窄带上传 1 次'))throw Error('Expected a guarded upload')
  find('warm').click()
  find('reopen').click()
  const warm=read()
  if(!warm.every((x,i)=>x===cold[i]))throw Error('Prime mismatch')
  find('replay').click()
  read()
  if(!/实例命中 [1-9]/.test(state()))throw Error('Instance not reused')
  mode('b')
  read()
  mode('r2')
  read()
  mode('pair')
  find('cross').click()
  find('yaw').value='0'
  find('yaw').dispatchEvent(new Event('input'))
  find('pause').click()
  const resumed=state()
  await wait(s=>s!==resumed)
  return samples
}

try{
  mkdirSync(out)
  writeFileSync(launcher,'#!/bin/sh\nexec "$STAGE_CHROMIUM" --disable-component-update '+
    '--disable-background-networking --disable-domain-reliability --disable-default-apps '+
    '--no-default-browser-check --host-resolver-rules="MAP * ~NOTFOUND" "$@"\n',{mode:0o700,flag:'wx'})
  await withBrowser((version,load)=>load(pathToFileURL(html).href,null,async(call,evaluate)=>{
    const samples=await evaluate('('+exercise+')()')
    assert.equal(samples.length,9)
    for(const [width,height] of [[1280,820],[390,844]]){
      await call('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:1})
      assert(await evaluate('document.documentElement.scrollWidth<=innerWidth'))
      const {data}=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})
      writeFileSync(join(out,width+'.png'),Buffer.from(data,'base64'),{flag:'wx'})
    }
    console.log(JSON.stringify({version,samples}))
  }))
}finally{rmSync(temp,{recursive:true,force:true})}
