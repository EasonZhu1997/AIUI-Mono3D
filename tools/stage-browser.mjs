// Observe the live document in an offline Chrome target. --dump-dom may
// serialize before the async Wasm reload even when its screenshot is ready.
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import {withBrowser} from './gym-stats-bench.mjs'

function stageState(){
  return {test:document.documentElement.dataset.test,
    status:document.getElementById('status').textContent,
    error:document.getElementById('error').textContent}
}

export async function waitForStage(name,read,timeout=3000){
  let timer,last
  const deadline=new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error(name+' timed out: '+JSON.stringify(last))),timeout)
  })
  try{
    for(;;){
      last=await Promise.race([deadline,read()])
      const {test,status,error}=last
      if(error!=='')throw Error(error)
      if(test==='failed')throw Error(name+' failed')
      if(name==='replay'?test==='passed'&&status==='首帧回放通过':status==='播放中')return
      await Promise.race([deadline,delay(16)])
    }
  }finally{clearTimeout(timer)}
}

const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const [html,out]=process.argv.slice(2)
  if(!html||!out)throw Error('Supply <stage.html> <new screenshot directory>')
  const url=pathToFileURL(html),results=[]
  mkdirSync(out)
  for(const name of ['preview','replay']){
    url.hash=name==='replay'?'replay':''
    await withBrowser((_,load)=>load(url.href,null,async(call,evaluate)=>{
      await call('Emulation.setDeviceMetricsOverride',{width:1280,height:820,mobile:false,deviceScaleFactor:1})
      await waitForStage(name,()=>evaluate('('+stageState+')()'))
      const {data}=await call('Page.captureScreenshot',{format:'png'})
      const png=Buffer.from(data,'base64')
      assert(png.length>0)
      writeFileSync(join(out,name+'.png'),png,{flag:'wx'})
      results.push({name,bytes:png.length,ok:true})
    }))
  }
  console.log(JSON.stringify(results))
}
