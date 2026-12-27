// Read-only verification for files copied out of the repository. In
// particular, a split preview can silently combine two engine revisions.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {lstatSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename,dirname,join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {gymOffline} from '../examples/characters/misa-gym/generate.mjs'
import {checkInlinePage} from './bundle.mjs'

const sha256=data=>createHash('sha256').update(data).digest('hex')
const {version}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url)))

function splitReference(development=false){
  // Use the canonical generator and its map in a fresh private directory.
  // A manifest shipped beside the files is not an independent reference.
  const dir=mkdtempSync(join(tmpdir(),'mono3d-split-reference-'))
  try{
    const build=fileURLToPath(new URL('./demo.mjs',import.meta.url))
    const args=[build,'--split',join(dir,'dev'),'--manifest']
    if(development)args.push('--development')
    return JSON.parse(execFileSync(process.execPath,args)).files
  }finally{rmSync(dir,{recursive:true,force:true})}
}

export function verifyFiles(root,files){
  // lstat("link/") follows the final symlink on POSIX. Normalize the
  // directory once and use that same path for both metadata and content.
  if(root)root=resolve(root)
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

// Pin the actual page and its dependencies before opening a browser. Match
// split pages to an independent build, never a neighboring manifest. Keep
// the historical entry digest and allow trusted standalone files of any age.
export function pinGymInput(path){
  const entry=resolve(path),root=dirname(entry)
  if(!lstatSync(entry).isFile())throw Error('Expected a regular Gym page')
  const data=readFileSync(entry)
  const tags=data.toString('utf8').match(/<script\b[^>]*\bsrc\s*=/gi)
  const files=tags?splitReference(tags.length===5):verifySingle(entry,data)
  const sha=sha256(data)
  if(files[0].file!==basename(entry)||files[0].sha256!==sha)
    throw Error('Unrecognized Gym entry or mismatched source build')
  const inputSha256=tags?sha256(JSON.stringify(files)):sha
  const identity=()=>files.map(({file})=>{
    const s=lstatSync(join(root,file),{bigint:true,throwIfNoEntry:false})
    if(!s?.isFile())throw Error('Expected regular file: '+file)
    return [s.dev,s.ino,s.size,s.ctimeNs,s.mtimeNs].join('/')
  })
  const pinned=identity()
  function check(){
    identity().forEach((id,i)=>{
      if(id!==pinned[i])throw Error('Gym input changed during measurement: '+files[i].file)
    })
  }
  function verify(){
    verifyFiles(root,files)
    check()
  }
  verify()
  return {report:{sha256:sha,inputSha256,files},check,verify}
}

// Early Node 22 lacks import.meta.main. argv keeps links that ESM resolves.
const entryURL=process.argv[1]&&pathToFileURL(process.argv[1]).href
if(import.meta.main??(entryURL&&(entryURL===import.meta.url||import.meta.resolve(entryURL)===import.meta.url))){
  const {values:{single,split,lang,development}}=parseArgs({options:{
    single:{type:'string'},split:{type:'string'},lang:{type:'string'},development:{type:'string'}
  }})
  if(!single&&!split&&!development||lang!==undefined&&!single||single===''||split===''||development==='')
    throw Error('node tools/check-gym-offline.mjs [--single gym.html [--lang zh|en|ja|fr]] [--split directory] [--development directory]')
  const report={version}
  if(single){
    const page=gymOffline(lang)
    checkInlinePage(single,page)
    const data=Buffer.from(page)
    report.single=verifySingle(single,data)
  }
  if(split)report.split=verifyFiles(split,splitReference())
  if(development)report.development=verifyFiles(development,splitReference(true))
  console.log(JSON.stringify(report,null,2))
}
