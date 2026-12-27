// Offline, aggregate-only HTML and optional machine-readable sidecar.
import {createHash} from 'node:crypto'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {decode,readData} from './analyze.mjs'
import {timeline} from './timeline-data.mjs'

export {timeline}

export function readTimeline(input){
  const bytes=readFileSync(input)
  const sha256=createHash('sha256').update(bytes).digest('hex')
  const data=readData(input,bytes)
  if(Array.isArray(data)){
    if(!data.length)throw Error('Missing windows')
    // Seek windows have independent clocks and first poses. Do not join them.
    return {schema:'mono3d-windows/1',sha256,windows:data.map(d=>timeline(decode(d)))}
  }
  return {...timeline(data.schema==='mono3d-gym/1'?data:decode(data)),sha256}
}

export function timelineHTML(data){
  const template=readFileSync(new URL('timeline.html.in',import.meta.url),'utf8')
  return template.replace('__TIMELINE__',()=>JSON.stringify(data).replaceAll('<','\\u003c'))
}

function compact({bins,segments,totals,worstWindow,...summary}){
  return {...summary,segments:segments.length}
}
const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const [input,output,json,...extra]=process.argv.slice(2)
  if(!input||!output||extra.length||json==='')throw Error(
    'node tools/rg-trace/timeline.mjs <continuous.json[.gz]> <new.html> [new.json] (also accepts Gym and seek captures)')
  if(existsSync(output)||json&&(existsSync(json)||resolve(json)===resolve(output)))
    throw Error('Choose separate new files')
  const data=readTimeline(input),options={flag:'wx',mode:0o600}
  writeFileSync(output,timelineHTML(data),options)
  if(json)writeFileSync(json,JSON.stringify(data)+'\n',options)
  console.log(JSON.stringify(data.windows?{sha256:data.sha256,windows:data.windows.map(compact)}:compact(data)))
}
