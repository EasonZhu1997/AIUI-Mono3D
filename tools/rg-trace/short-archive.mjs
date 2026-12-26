// Read only named JSON entries. No extraction, script loading, logging of
// paths or reliance on a ZIP-supplied analyzer, Wasm or HTML template.
import {spawnSync} from 'node:child_process'
import {lstatSync} from 'node:fs'
import {basename,resolve} from 'node:path'

export function shortArchive(path){
  const file=resolve(path)
  const stat=lstatSync(file,{throwIfNoEntry:false})
  if(!stat?.isFile()||stat.size>32*1024*1024)throw Error('Expected a local RG short ZIP (up to 32 MiB)')
  function unzip(...args){
    const result=spawnSync('unzip',args,{encoding:'utf8',env:{PATH:process.env.PATH,LC_ALL:'C'},
      stdio:['ignore','pipe','pipe'],maxBuffer:1024*1024,timeout:10_000})
    if(result.error?.code==='ENOENT')throw Error('Install Info-ZIP unzip to read the local capture')
    if(result.error||result.status!==0)throw Error('Invalid, oversized or unreadable ZIP entry')
    return result.stdout
  }
  const names=unzip('-Z1',file).split(/\r?\n/)
  return name=>{
    const found=names.filter(n=>basename(n)===name)
    if(found.length!==1||!/^[-\w./]+$/.test(found[0])||found[0].startsWith('/')||
        found[0].split('/').includes('..'))throw Error('Missing, ambiguous or invalid RG short entry')
    const text=unzip('-p',file,found[0])
    try{
      return name.endsWith('.jsonl')?text.trim().split(/\r?\n/).map(line=>JSON.parse(line)):JSON.parse(text)
    }catch{throw Error('Malformed RG short JSON')}
  }
}
