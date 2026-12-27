// The browser needs a local path. Only a stable page label belongs in an artifact.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const stats='#mono3d-stats'
const known=new Set(['index.html','recording.html','demo.html','Misa-Gym.html',
  'Misa-360.html','Misa-eye-v3.html','Misa-TaiChi.html','stage.html','cube.html'])
export function pageLabel(input,split,index){
  const suffix=input.endsWith(stats)?stats:''
  const name=input.slice(0,input.length-suffix.length).split(/[\\/]/).at(-1)
  // The scripts in the document identify the developer build, regardless
  // of where it was unpacked or whether the filename has been changed.
  if(split)return 'split/index.html'+suffix
  return (known.has(name)?name:'page-'+(index+1)+'.html')+suffix
}

// Also sent to the isolated browser as a standalone function. Check the
// counter as one field: a substring can match 10 errors or stale readings.
export function healthyMonitor(text){
  if(typeof text!=='string')return false
  const fields=text.split(' · ')
  return fields[0]==='running'&&/^\d+(?:\.\d+)? Hz$/.test(fields[1])&&
    /^[1-9]\d* submits$/.test(fields[2])&&fields[3]?.endsWith(' ms')&&
    fields.at(-1)==='0 errors'&&!fields.slice(0,-1).some(s=>/\berrors?\b/i.test(s))
}

export function checkBrowserReport(report){
  assert.equal(report.offline,true)
  assert.deepEqual(report.pages.map(row=>row.path),[
    'index.html','index.html#mono3d-stats','recording.html','demo.html','split/index.html'])
  for(const row of report.pages){
    assert.ok(row.uploads>0&&row.paused&&row.resumed&&row.clockRecovered,row.path)
  }
  const {monitor}=report.pages[1]
  assert.ok(healthyMonitor(monitor),'Invalid Gym monitor: '+monitor)
}

const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  if(process.argv.length!==4||process.argv[2]!=='--check')throw Error('Use --check browser.json')
  checkBrowserReport(JSON.parse(readFileSync(process.argv[3],'utf8')))
}
