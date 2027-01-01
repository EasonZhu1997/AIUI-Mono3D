// Paired RG1 debug pages that differ only in shell switches. Same 84 s
// jog (side for 42 s, then 24 deg/s turn), same kernel and same M3RG1 meter as
// tools/turn-page.mjs. Order A,B,B,A so slow drift cancels. Never install
// these on a worn device; they are measurement pages (debugOnly).
// node tools/shell-pages.mjs NEW_DIR eye-r2|eye-stock|cube-2x SWITCH [FIRST=61] [HZ=44]
//   SWITCH: angle-step=5 | duty-limit=0.8 | turn-hz=30 | direct | box (cube-2x only)
//   Combine distinct eye switches with commas, e.g. direct,turn-hz=30.
//   HZ: 44 (default) or 48, the B21 reference rate (eye pages only)
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {hash,inspectPage,limit} from './ink-scenes/codec.mjs'
import {source} from './ink-scenes/sources.mjs'

function shellSwitch(spec){
  const [key,value,extra]=spec.split('=')
  if(extra!==undefined)throw RangeError('Unsupported shell switch '+spec)
  if(key==='angle-step'&&[1,5,15,30].includes(+value))return {angleStep:+value}
  if(key==='duty-limit'&&+value>=.2&&+value<=1)return {dutyLimit:+value}
  if(key==='box'&&value===undefined)return {box:true}
  if(key==='direct'&&value===undefined)return {direct:true}
  if(key==='turn-hz'&&[20,24,30].includes(+value))return {turnHz:+value}
  throw RangeError('Unsupported shell switch '+spec)
}

export function shellOptions(spec){
  const shell={}
  for(const part of spec.split(',')){
    const option=shellSwitch(part)
    const [key]=Object.keys(option)
    if(Object.hasOwn(shell,key))throw RangeError('Duplicate shell switch '+part)
    Object.assign(shell,option)
  }
  if(shell.box&&Object.keys(shell).length>1)throw RangeError('box must be used alone')
  return shell
}

export async function shellPair(name,spec,first=61,trace=false,hz=44){
  const shell=shellOptions(spec)
  if(shell.box&&name!=='cube-2x'||!shell.box&&name.startsWith('cube-')||!['eye-r2','eye-stock','cube-2x'].includes(name))
    throw RangeError('Switch does not apply to '+name)
  if(!Number.isInteger(first)||first<1||first>9996)throw RangeError('Invalid first sequence')
  if(hz!==44&&!(hz===48&&name.startsWith('eye-')))throw RangeError('Unsupported rate')
  const id=name.replace('-','').toUpperCase().slice(0,6)+(hz===48?'48':'')
  const arms=['A','B','B','A'],files=new Map(),pages={}
  for(const [i,arm] of arms.entries()){
    const tag=id+arm+(first+i)
    const measurement={tag,trace,...hz===48&&{reference48:true},...arm==='B'&&{shell}}
    const {page}=await source(name,{measurement})
    const key=arm+'/'+tag+'.ink'
    files.set(key,page)
    pages[tag]={id,tag,variant:arm,seq:first+i,file:key,switch:arm==='B'?spec:null,trace,
      normalized:hash(page.replace('M3RG1_'+tag+' ','M3RG1_TAG ')),...inspectPage(page,tag)}
  }
  const tags=Object.keys(pages)
  assert.equal(pages[tags[0]].normalized,pages[tags[3]].normalized)
  assert.equal(pages[tags[1]].normalized,pages[tags[2]].normalized)
  assert.notEqual(pages[tags[0]].normalized,pages[tags[1]].normalized)
  return {files,pages}
}

async function main(){
  const [out,name,spec,first='61',hz='44',...extra]=process.argv.slice(2)
  if(!out||!name||!spec||extra.length)throw Error('node tools/shell-pages.mjs NEW_DIR eye-r2|eye-stock|cube-2x SWITCH [FIRST] [44|48]')
  const {files,pages}=await shellPair(name,spec,Number(first),false,Number(hz))
  const manifest={debugOnly:true,limit,name,switch:spec,hz:Number(hz),columns:'see tools/ink-scenes/rg1-probe.mjs',pages}
  mkdirSync(out)
  for(const arm of ['A','B'])mkdirSync(join(out,arm))
  for(const [file,body] of files)writeFileSync(join(out,file),body,{flag:'wx'})
  writeFileSync(join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'})
  console.log(JSON.stringify({name,switch:spec,pages:Object.fromEntries(Object.entries(pages).map(([k,v])=>[k,{file:v.file,bytes:v.bytes??v.size}]))}))
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main()
