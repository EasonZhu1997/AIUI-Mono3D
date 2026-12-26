// Read-only verification for files copied out of the repository. In
// particular, a split preview can silently combine two engine revisions.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {lstatSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename,join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {gymOffline} from '../examples/characters/misa-gym/generate.mjs'
import {checkInlinePage} from './bundle.mjs'

const sha256=data=>createHash('sha256').update(data).digest('hex')
const {version}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url)))

function splitReference(){
  // Use the canonical generator and its map in a fresh private directory.
  // A manifest shipped beside the files is not an independent reference.
  const dir=mkdtempSync(join(tmpdir(),'mono3d-split-reference-'))
  try{
    const build=fileURLToPath(new URL('./demo.mjs',import.meta.url))
    return JSON.parse(execFileSync(process.execPath,[build,'--split',join(dir,'dev'),'--manifest'])).files
  }finally{rmSync(dir,{recursive:true,force:true})}
}

export function verifyFiles(root,files){
  if(root&&!lstatSync(root,{throwIfNoEntry:false})?.isDirectory())throw Error('Expected split directory: '+root)
  for(const entry of files){
    const path=root?join(root,entry.file):entry.file
    const stat=lstatSync(path,{throwIfNoEntry:false})
    if(!stat?.isFile())throw Error('Expected regular file: '+path)
    if(stat.size!==entry.bytes)throw Error('Wrong byte length: '+path+' (expected '+entry.bytes+')')
    if(sha256(readFileSync(path))!==entry.sha256)throw Error('Wrong SHA-256: '+path+' (expected '+entry.sha256+')')
  }
  return files
}

// Use the supplied path for verification, never as the public file label.
export function verifySingle(file,data){
  const entry={file,bytes:data.length,sha256:sha256(data)}
  verifyFiles(null,[entry])
  return [{...entry,file:basename(file)}]
}

// Early Node 22 lacks import.meta.main. argv keeps links that ESM resolves.
const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const {values:{single,split,lang}}=parseArgs({options:{
    single:{type:'string'},split:{type:'string'},lang:{type:'string'}
  }})
  if(!single&&!split||lang!==undefined&&!single||single===''||split==='')
    throw Error('node tools/check-gym-offline.mjs [--single gym.html [--lang zh|en|ja|fr]] [--split directory]')
  const report={version}
  if(single){
    const page=gymOffline(lang)
    checkInlinePage(single,page)
    const data=Buffer.from(page)
    report.single=verifySingle(single,data)
  }
  if(split)report.split=verifyFiles(split,splitReference())
  console.log(JSON.stringify(report,null,2))
}
