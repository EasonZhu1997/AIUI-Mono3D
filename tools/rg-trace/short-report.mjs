// Explicitly local. Persist neither input names, absolute timestamps, device
// identifiers, paths nor raw rows in the shareable document or CLI summary.
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {shortArchive} from './short-archive.mjs'
import {analyzeShort} from './short.mjs'

export function shortHTML(report){
  const template=readFileSync(new URL('short.html.in',import.meta.url),'utf8')
  return template.replace('__REPORT__',()=>JSON.stringify(report).replaceAll('<','\\u003c'))
}

export function runShort(input,output){
  if(!input||!output?.endsWith('.html'))throw Error('Expected local ZIP and new .html path')
  const data=analyzeShort(shortArchive(input))
  writeFileSync(output,shortHTML(data),{flag:'wx',mode:0o600})
  return shortSummary(data)
}

export function shortSummary(data){
  const summary=data.windows.map(({tag,phase,app,sf,cpu})=>({
    tag,phase,callbacks:app?.callbacks?.count??null,submitted:app?.submit.count??null,
    effectiveHz:app?.effective.hz??null,worst1s:app?.effective.worst1??null,
    gap95Ms:app?.effective.gap.p95??null,work95Ms:app?.work.p95??null,
    raster95Ms:app?.raster?.p95??null,upload95Ms:app?.upload?.p95??null,
    layerHz:sf.hz,intervalHz:sf.intervalHz,layerFps:sf.fps,
    cpuPct:cpu.mean,cpuSeconds:cpu.duration
  }))
  return {windows:summary,pause:data.pause}
}

const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const [input,output,...extra]=process.argv.slice(2)
  try{
    if(extra.length||!input||!output)throw Error('node tools/rg-trace/short-report.mjs <local.zip> <new.html>')
    console.log(JSON.stringify(runShort(input,output),null,2))
  }catch(error){
    // Never echo a raw JSON value, source filename or child process error.
    const safe=/^(Invalid RG short [\w. ]+|Expected a local RG short ZIP \(up to 32 MiB\)|Missing, ambiguous or invalid RG short entry|Install Info-ZIP unzip to read the local capture|Malformed RG short JSON|Invalid, oversized or unreadable ZIP entry|Expected local ZIP and new \.html path|node tools\/rg-trace\/short-report\.mjs <local\.zip> <new\.html>)$/
    console.error(error.code==='EEXIST'?'Choose a new output file':
      safe.test(error.message)?error.message:'RG short report failed. Check the input layout, public assets and output directory.')
    process.exitCode=1
  }
}
