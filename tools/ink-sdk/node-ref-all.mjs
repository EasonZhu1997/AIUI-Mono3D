import {execFile} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
// Usage: node tools/ink-sdk/node-ref-all.mjs <work dir>
// Node-side reference frames (frozen clock) for every project in <work>/catalog.json.
import {mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
const work=resolve(process.argv[2]||'')
const cat=JSON.parse(readFileSync(join(work,'catalog.json'))).catalog
const out=join(work,'node-ref')+'/'
mkdirSync(out,{recursive:true})
const res={}
let i=0
async function worker(){
  while(i<cat.length){
    const c=cat[i++],key=c.id.replace(/\//g,'__')
    await new Promise(r=>execFile(process.execPath,[new URL('node-ref.mjs',import.meta.url).pathname,c.dir,join(out,key+'.rgba')],{timeout:120000,maxBuffer:1<<26,env:{...process.env,M3D_INK_WORK:work}},(e,so,se)=>{
      try{res[c.id]=JSON.parse(se.trim().split('\n').at(-1))}catch{res[c.id]={crash:String(e?.message||'')+se.slice(-800)}}
      r()}))
  }
}
await Promise.all([worker(),worker(),worker(),worker()])
writeFileSync(join(out,'summary.json'),JSON.stringify(res,null,1))
for(const [k,v] of Object.entries(res))console.log(k.padEnd(34),v.crash?'CRASH':'puts='+v.puts+' flush='+v.flushes+' vec='+(v.vector||[]).join(',')+' err='+(v.errors||[]).length)
