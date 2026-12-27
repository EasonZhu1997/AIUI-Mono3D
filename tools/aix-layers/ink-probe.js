// Browser side of ink-web.py. Time an actual SDK open, never a mock canvas
// or an HTML preview. The WebGL buffer must be copied during view.render().
import {connectActionCache} from './browser.js'

// Keep the CLI's local reader and Wasm unchanged. Its Node binding needs
// one synchronous file read at module initialization. Supply those same
// bytes here, before timing. No app code runs with these globals present.
async function loadReader(){
  const wasm=new Uint8Array(await (await fetch('/reader/aix_web_bg.wasm')).arrayBuffer())
  globalThis.exports={}
  globalThis.__dirname='/reader'
  globalThis.require=name=>{
    if(name!=='fs')throw Error('Unknown Reader import')
    return {readFileSync(path){
      if(path!=='/reader/aix_web_bg.wasm')throw Error('Unexpected reader path')
      return wasm
    }}
  }
  try{
    await import('/reader/bindings.js')
    return globalThis.exports.AixReaderWasm
  }finally{
    delete globalThis.exports
    delete globalThis.__dirname
    delete globalThis.require
  }
}

export async function prepare({appId,hashes,archive,packageId}){
  const sdk=await import('/index.js')
  await sdk.initInk()
  const Reader=await loadReader()
  const aix=Uint8Array.fromBase64(archive)
  const canvas=document.querySelector('canvas'),copy=document.createElement('canvas')
  copy.width=480
  copy.height=352
  const ctx=copy.getContext('2d',{willReadFrequently:true})
  const json=path=>JSON.parse(new TextDecoder().decode(files[path]))
  let view,host,files
  async function frame(){
    for(let i=1;i<=120;i++){
      await new Promise(requestAnimationFrame)
      if(!view.render())continue
      ctx.drawImage(canvas,0,0)
      // Exclude icons, menu text, captions and status bars. Require a
      // bright green subject, not just a non-black UI or blank white frame.
      const pixels=ctx.getImageData(128,55,224,243).data
      let green=0
      for(let k=0;k<pixels.length;k+=4)
        if(pixels[k+1]>=70&&pixels[k+1]>pixels[k]*1.3)green++
      if(green>=3000)return {green,frames:i}
    }
    throw Error('No visible subject')
  }
  return {
    async open(){
      const start=performance.now()
      const manifest=sdk.parseAixManifest(aix)
      if(manifest.package_id!==packageId||!sdk.satisfiesInkEngine(manifest.engine))
        throw Error('AIX or engine mismatch')
      const parsed=performance.now()
      const reader=new Reader(aix)
      try{
        files=Object.fromEntries(reader.list().map(({name})=>[name,reader.read_file(name)]))
      }finally{reader.free()}
      const extracted=performance.now()
      view=await sdk.createInkView({width:480,height:352,canvas,permissionChecks:true,autoRender:false})
      const launch=performance.now()
      view.openBundle({appId,files})
      const opened=performance.now(),visible=await frame(),end=performance.now()
      if(Object.keys(files).length!==Object.keys(hashes).length)throw Error('Readback file count')
      for(const [name,body] of Object.entries(files)){
        const digest=await crypto.subtle.digest('SHA-256',body)
        if(new Uint8Array(digest).toHex()!==hashes[name])throw Error('Readback mismatch: '+name)
      }
      return {ink:sdk.getInkVersion(),packageId,...visible,manifestMs:parsed-start,readerMs:extracted-parsed,viewMs:launch-extracted,
        openMs:opened-launch,appMs:end-launch,totalMs:end-start}
    },
    async bind(){
      host=await connectActionCache(view,json('assets/manifest.json'))
      if(!host)throw Error('Browser OPFS unavailable')
    },
    select(key){view.dispatchInput('keyup',key)},
    async tick(n){
      while(n--){await new Promise(requestAnimationFrame);view.render()}
    },
    frame,
    png:()=>copy.toDataURL().split(',')[1],
    async damage(truncate){
      if(host||view)throw Error('Close the test instance before fault injection')
      const root=await navigator.storage.getDirectory()
      const dir=await root.getDirectoryHandle('mono3d-actions')
      const {sha256,bytes}=json('assets/manifest.json').assets[0].chunks[0]
      const file=await dir.getFileHandle(sha256)
      const body=new Uint8Array(await (await file.getFile()).arrayBuffer())
      if(body.length!==bytes)throw Error('Expected a complete cached test object')
      if(!truncate)body[0]^=1
      const out=await file.createWritable()
      await out.write(truncate?body.subarray(1):body)
      await out.close()
    },
    async destroy(){
      if(host)await host.dispose()
      view.destroy()
      host=view=null
    }
  }
}
