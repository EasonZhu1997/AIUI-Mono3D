import {lstatSync,mkdirSync,readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {parseArgs} from 'node:util'
import {inspectPage,hash,limit,text} from './codec.mjs'
import {source,targets} from './sources.mjs'
import {verify} from './verify.mjs'

const {positionals:[dest,...names],values}=parseArgs({
  options:Object.fromEntries(['check','trace','uncached','double','full'].map(k=>[k,{type:'boolean',default:false}])),
  allowPositionals:true})
const {check,trace,uncached,double,full}=values
const options={trace,uncached,double,full}
if(!dest?.trim()||!names.length||new Set(names).size!==names.length)
  throw Error('node tools/ink-scenes/build.mjs [--check] DIR '+targets.join('|')+' ...')
if(!check&&lstatSync(dest,{throwIfNoEntry:false}))throw Error('Use a new debug directory')
const pages={},files=new Map()
for(const name of names){
  const spec=await source(name,options)
  const size=inspectPage(spec.page,name)
  const proof=await verify(spec,options)
  pages[name]={...spec.info,...size,...proof,layerFps:null,deviceCpu:null}
  files.set(name+'.ink',spec.page)
  console.log(name,JSON.stringify(pages[name]))
}
const manifest={debugOnly:true,options,version:JSON.parse(text('package.json')).version,limit,pages}
files.set('manifest.json',JSON.stringify(manifest,null,2)+'\n')
if(!check)mkdirSync(resolve(dest))
else if(!lstatSync(dest).isDirectory()||readdirSync(dest).length!==files.size)
  throw Error('Stale debug directory')
for(const [name,contents] of files){
  const file=join(dest,name)
  if(!check)writeFileSync(file,contents,{flag:'wx'})
  if(!lstatSync(file).isFile()||hash(readFileSync(file))!==hash(contents))throw Error('Stale debug file '+name)
}
