// Markdown reports own the metadata for their raw JSON, charts and images.
// Never rewrite measurement data when regenerating the index.
import {createHash} from 'node:crypto'
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join,resolve,sep} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const root=fileURLToPath(new URL('../reports/',import.meta.resolve(import.meta.url)))
const begin='<!-- mono3d-report-index -->',end='<!-- /mono3d-report-index -->'
const fields=['date','version','revision','device','host','clock','conditions','summary','reproduced']
const link=file=>'['+file+']('+file.split('/').map(encodeURIComponent).join('/')+')'

export function metadata(text,file){
  const header=text.match(/^<!-- mono3d-report (\{[^\r\n]*\}) -->\r?\n/)
  if(!header)throw Error(file+': missing report header')
  const report=JSON.parse(header[1])
  for(const key of fields){
    const value=report[key]
    if(typeof value!=='string'||!value.trim()||/[\r\n|<>]/.test(value))throw Error(file+': invalid '+key)
  }
  if(!['未复测','仅复算','本机复测','真机复测','不适用'].includes(report.reproduced))
    throw Error(file+': invalid reproduction status')
  if(report.date!=='未记录'){
    const dates=report.date.split('/')
    if(dates.length>2||dates[0]>dates.at(-1)||dates.some(d=>!/^\d{4}-\d{2}-\d{2}$/.test(d)||
      !Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d))
      throw Error(file+': invalid date')
  }
  if(!Array.isArray(report.files)||report.files.some(f=>typeof f!=='string'||!f))
    throw Error(file+': invalid files')
  return report
}

export function indexReports(dir=root){
  dir=resolve(dir)
  const read=file=>readFileSync(join(dir,file))
  const reports=[],raw=new Set(),owners=new Map()
  const listing=readdirSync(dir,{recursive:true,withFileTypes:true})
  for(const item of listing){
    if(item.isDirectory())continue
    if(!item.isFile())throw Error('Unexpected entry '+item.name)
    const file=join(item.parentPath,item.name).slice(resolve(dir).length+1).split(sep).join('/')
    if(/[\r\n|[\]()<>]/.test(file))throw Error('Invalid report filename '+file)
    if(file.endsWith('.md'))reports.push(file)
    else raw.add(file)
  }
  const lines=[begin,'','| 报告 | 设备 | 版本 | 日期 | 复测 | 结论 |','| --- | --- | --- | --- | --- | --- |']
  for(const file of reports.sort()){
    const r=metadata(read(file).toString(),file)
    if(file==='README.md')continue
    for(const path of r.files){
      if(!raw.has(path)||owners.has(path))throw Error(file+': missing or duplicate attachment '+path)
      owners.set(path,file)
    }
    lines.push('| '+[link(file),r.device,r.version,r.date,r.reproduced,r.summary].join(' | ')+' |')
  }
  lines.push('','| 原始文件 | 元数据来源 | SHA-256 |','| --- | --- | --- |')
  for(const file of [...raw].sort()){
    if(!owners.has(file))throw Error('Unindexed attachment '+file)
    const bytes=read(file)
    if(file.endsWith('.json'))JSON.parse(bytes)
    lines.push('| '+link(file)+' | '+link(owners.get(file))+' | '+createHash('sha256').update(bytes).digest('hex')+' |')
  }
  const text=read('README.md').toString()
  if(text.split(begin).length!==2||text.split(end).length!==2||text.indexOf(end)<text.indexOf(begin))
    throw Error('Invalid README.md report index markers')
  const expected=text.slice(0,text.indexOf(begin))+lines.join('\n')+'\n'+text.slice(text.indexOf(end))
  return {text,expected,reports,raw}
}

// Early Node 22 lacks import.meta.main. argv keeps links that ESM resolves.
const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const [action='--check',...extra]=process.argv.slice(2)
  if(extra.length||!['--write','--check'].includes(action))throw Error('node tools/report-index.mjs [--write|--check]')
  const {text,expected,reports,raw}=indexReports()
  if(action==='--write')writeFileSync(join(root,'README.md'),expected)
  else if(text!==expected)throw Error('Stale reports/README.md. Run node tools/report-index.mjs --write')
  console.log(reports.length-1+' reports, '+raw.size+' attachments')
}
