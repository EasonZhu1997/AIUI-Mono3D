// Optional desktop check: run every Ink project this repository can generate in
// the public Ink Web SDK (@yodaos-pkg/ink, npm, Apache-2.0, no login) inside an
// isolated headless Chrome. Not part of npm test. See tools/ink-sdk/README.md.
// node tools/ink-sdk/run.mjs [--work DIR] [--sdk-version 0.22.1] [--sdk DIR] [--only TEXT] [--limit N] [--skip-build]
import {execFileSync,spawnSync} from 'node:child_process'
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {verdict} from './verdict.mjs'

const args=process.argv.slice(2)
const opt=(name,fallback)=>args.includes(name)?args[args.indexOf(name)+1]:fallback
const known=['--work','--sdk-version','--sdk','--only','--limit','--skip-build']
for(const a of args)if(a.startsWith('--')&&!known.includes(a))throw Error('Unknown option '+a)
const work=resolve(opt('--work',join(tmpdir(),'mono3d-ink-sdk')))
const version=opt('--sdk-version','0.22.1')
const here=new URL('./',import.meta.url).pathname
mkdirSync(work,{recursive:true})
const node=(file,...rest)=>{
  const r=spawnSync(process.execPath,[join(here,file),...rest],{stdio:['ignore','inherit','inherit']})
  if(r.status!==0)throw Error(file+' failed with '+r.status)
}
let sdk=opt('--sdk')
if(!sdk){
  const prefix=join(work,'sdk-'+version)
  sdk=join(prefix,'node_modules/@yodaos-pkg/ink')
  if(!existsSync(join(sdk,'package.json'))){
    mkdirSync(prefix,{recursive:true})
    writeFileSync(join(prefix,'package.json'),'{"private":true}\n')
    // The runtime comes from the npm registry, once. Needs network for this step only.
    execFileSync('npm',['install','--ignore-scripts','--no-audit','--no-fund','@yodaos-pkg/ink@'+version],{cwd:prefix,stdio:'inherit'})
  }
}
const sdkVersion=JSON.parse(readFileSync(join(sdk,'package.json'))).version
if(!args.includes('--skip-build')||!existsSync(join(work,'catalog.json'))){
  node('catalog.mjs',work)
  node('node-ref-all.mjs',work)
}
const label=sdkVersion
const {catalog,failures}=JSON.parse(readFileSync(join(work,'catalog.json')))
if(failures.length||!catalog.length||new Set(catalog.map(c=>c.id)).size!==catalog.length)
  throw Error('Incomplete or duplicate project catalog. Rebuild in a fresh --work directory.')
node('func.mjs',work,sdk,label,...(opt('--only')?['--only',opt('--only')]:[]),...(opt('--limit')?['--limit',opt('--limit')]:[]))
const records=JSON.parse(readFileSync(join(work,'func-'+label,'summary.json')))
const results=records.map(r=>({id:r.id,...verdict(r)}))
const failed=results.filter(r=>!r.pass)
writeFileSync(join(work,'verdict-'+label+'.json'),JSON.stringify(results,null,1))
console.log('\nInk Web SDK '+sdkVersion+': '+(results.length-failed.length)+' / '+results.length+' pages pass')
for(const r of failed)console.log('FAIL',r.id,r.why.join('; '))
for(const r of results.filter(r=>r.pass&&r.notes.length))console.log('note',r.id,r.notes.join('; '))
console.log('records: '+join(work,'func-'+label))
process.exit(failed.length?1:0)
