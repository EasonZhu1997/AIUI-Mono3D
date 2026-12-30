// A one-page Ink project that logs what this package's 0.22 probes see on
// the runtime that opens it. Debug only. node tools/ink-caps-project.mjs NEW_DIR
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {bundleModules} from './bundle.mjs'

export function capsPage(){
  const engine=bundleModules(['lib/host-capabilities.js'])
  return `<script def>{"navigationBarTitleText":"Mono3D probe","description":"Reports AIUI runtime capabilities."}</script>
<script setup>
import wx from 'wx'
${engine}
export default {
  data:{text:'probe'},
  onReady(){
    const out={caps:probeRuntime022(),imageDataView:!!imageViewConstructor(globalThis)}
    try{
      const memory=new WebAssembly.Memory({initial:1})
      const view=new Uint8ClampedArray(memory.buffer,64,4)
      out.wasmView=new ImageData(view,1,1).data.buffer===memory.buffer
    }catch(e){out.wasmView='error '+e?.name}
    const tryView=(name,make)=>{
      try{const src=make(),img=new ImageData(src,1,1);out[name]=img.data===src?'alias':img.data.buffer===src.buffer?'same buffer':'copy'}
      catch(e){out[name]='error '+e?.name+': '+String(e?.message).slice(0,80)}
    }
    tryView('plainArray',()=>new Uint8ClampedArray(4))
    tryView('plainOffset',()=>new Uint8ClampedArray(8).subarray(4))
    tryView('wasmOffset0',()=>new Uint8ClampedArray(new WebAssembly.Memory({initial:1}).buffer,0,4))
    out.performance=['now','mark','measure','getEntriesByName','clearMeasures'].filter(k=>typeof performance?.[k]==='function')
    try{
      const a=performance.now()
      performance.measure('m3d.probe',{start:a,end:a+1})
      out.measureOptions=true
    }catch(e){out.measureOptions='error '+e?.name}
    console.log('M3D caps '+JSON.stringify(out))
    const ctx=wx.createCanvasContext('stage')
    ctx.fillStyle='#00ff00';ctx.fillRect(40,40,400,272);ctx.flush?.()
    this.setData({text:out.caps.ink??'unknown'})
  }
}
</script>
<page><view class="body"><canvas id="stage" class="plane" width="480" height="352"/><text class="t">{{text}}</text></view></page>
<style>
.body{width:480px;height:352px;background-color:#000;}
.plane{position:absolute;left:0;top:0;width:480px;height:352px;}
.t{position:absolute;left:8px;top:8px;font-size:16px;color:#6fff9e;}
</style>
`
}
if(import.meta.url==='file://'+process.argv[1]){
  const dir=process.argv[2]
  if(!dir)throw Error('node tools/ink-caps-project.mjs NEW_DIR')
  mkdirSync(join(dir,'pages/index'),{recursive:true})
  writeFileSync(join(dir,'app.json'),JSON.stringify({pages:['pages/index/index'],agentName:'Mono3D probe',nativeVersion:'0.21.0',engine:'>=0.20.0'}))
  writeFileSync(join(dir,'pages/index/index.ink'),capsPage())
}
