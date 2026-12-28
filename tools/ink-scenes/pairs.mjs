// Only the baseline and the local integration commit supply runtime code.
// Copy four build adapters into a disposable archive of the older tree.
// No transport, device discovery, hotkey synthesis or host exit calls.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {copyFileSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {change,hash,inspectPage,limit} from './codec.mjs'
import {replay,interrupted} from './rg1-replay.mjs'
import {source} from './sources.mjs'

const {positionals:[dir,...extra],values:{check}}=parseArgs({
  allowPositionals:true,options:{check:{type:'boolean',default:false}}})
if(!dir?.trim()||extra.length)throw Error('node tools/ink-scenes/pairs.mjs [--check] NEW_DIRECTORY')
const dest=resolve(dir)
const root=fileURLToPath(new URL('../../',import.meta.url))
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim()
const baseline='6d6919168ed7eb78b1426135b55c9d828fea77f6'
const tree=rev=>git('rev-parse',rev+'^{tree}')
const candidate=git('rev-parse','HEAD')
function clean(){
  assert.equal(git('status','--porcelain'),'','Commit the inputs before generating measurement pages')
  assert.equal(git('rev-parse','HEAD'),candidate)
}
clean()
assert.equal(tree(baseline),'47b3d2c66498233db2b7c8f8ee7eadf80ef2352b')
assert.equal(git('merge-base',baseline,candidate),baseline)
assert.notEqual(tree(candidate),tree(baseline))
if(!check&&lstatSync(dest,{throwIfNoEntry:false}))throw Error('Use a new directory')
const adapters=['codec.mjs','probe.mjs','rg1-probe.mjs','sources.mjs']
const folder='tools/ink-scenes'
const scenes={R2:'eye-r2',STOCK:'eye-stock',ROPE:'gym-rope',CUBE2X:'cube-2x',CUBE1X:'cube-1x',
  REC:'recording',BOX:'gym-boxing',JOG:'gym-jog',BMASK:'eye-b',
  R248:'eye-r2',STOCK48:'eye-stock',LR2:'eye-r2',LR248:'eye-r2'}
const profiles={R2:'r2-84',R248:'r2-84',STOCK:'stock-84',STOCK48:'stock-84',ROPE:'rope-84',
  CUBE1X:'cube',CUBE2X:'cube',REC:'recording',BOX:'boxing-orig'}
const manifest={version:'2.1',debugOnly:true,limit,
  B:{commit:baseline,tree:tree(baseline)},C:{commit:candidate,tree:tree(candidate)},
  adapters:Object.fromEntries(adapters.map(k=>[k,hash(readFileSync(join(root,folder,k)))])),
  syntheticEpochMs:1800000000000,tagPrefix:'M3RG1_',columns:['frameUs','beforeDrawUs','afterDrawUs',
    'submitUs','elapsedUs','pose','yawE4','hit'],scenes:{},pages:{}}
const files=new Map()
function insert(name,data){
  assert(!files.has(name))
  files.set(name,data)
}

async function generate(base){
  for(const [id,name] of Object.entries(scenes)){
    const cube=name.startsWith('cube-'),record=id==='REC',long=id.startsWith('L'),reference48=id.endsWith('48'),eye=name.startsWith('eye-')
    const scene=manifest.scenes[id]={name,profile:profiles[id]??null,long,reference48,actor:eye||name.startsWith('gym-'),
      prepareSeconds:record?3:0,seconds:record?40:long?14400:cube?60:84,
      windowsSeconds:record?[[1,7],[11,17],[21,27],[31,37]]:long?[]:cube?[[10,30],[35,55]]:[[10,40],[52,82]],
      ...(eye&&{yaw:90,turnAt:long?null:42,degPerSec:long?0:24,zoom:reference48?.95:1.025})}
    for(const [v,build] of [['B',base],['C',source]]){
      const tags=['', 'T'].map(end=>id+v+(v==='B'?1:2)+end)
      const options={long,reference48,tag:tags[0]}
      const specs=[]
      for(const patch of [{control:true},{},{trace:true,tag:tags[1]}])
        specs.push(await build(name,{measurement:{...options,...patch}}))
      assert(!specs[0].page.includes('M3RG1_'))
      const {proof,samples}=await replay(specs,tags,long)
      if(id==='R2')insert('samples/'+tags[0]+'-hidden.log',await interrupted(specs[1],tags[0]))
      const info=specs[0].info
      if(v==='B')scene.input=info
      else{
        // Renderer instructions may differ; the motion and input clocks may not.
        for(const field of ['action','actor','profile','frames','sourceHz','motion','hz','scale'])
          assert.equal(info[field],scene.input[field],id+' '+field)
        assert.equal(proof.clockPoseYaw,scene.B.clockPoseYaw,id+' simulated input')
      }
      scene[v]={...proof,input:info,control:hash(specs[0].page)}
      for(const [j,tag] of tags.entries()){
        const page=specs[j+1].page
        const label='M3RG1_'+tag+' ',normalized=change(page,label,'M3RG1_TAG ')
        insert('samples/'+tag+'.log',samples[j])
        for(const seq of v==='B'?[1,4]:[2,3]){
          const key=id+v+seq+(j?'T':''),file=v+'/'+key+'.ink'
          const output=change(page,label,'M3RG1_'+key+' ')
          const meta=inspectPage(output,key)
          assert.equal(change(output,'M3RG1_'+key+' ','M3RG1_TAG '),normalized)
          manifest.pages[key]={id,tag:key,profile:scene.profile,variant:v,seq,trace:!!j,file,...meta,
            ...(id==='BOX'&&{equivalentDelivered:true}),normalized:hash(normalized),
            sample:tag===key?'samples/'+tag+'.log':null}
          insert(file,output)
        }
      }
      console.log(id,v,info.hz,proof.submits,manifest.pages[tags[1]].size)
    }
  }
}

const tmp=mkdtempSync(join(tmpdir(),'mono3d-ref-'))
try{
  const archive=join(tmp,'base.tar'),ref=join(tmp,'base'),tools=join(ref,folder)
  mkdirSync(ref)
  git('archive','--format=tar','--output='+archive,baseline)
  execFileSync('tar',['-xf',archive,'-C',ref])
  execFileSync(process.execPath,['tools/demo.mjs','--check'],{cwd:ref})
  execFileSync(process.execPath,['tools/demo.mjs','--check'],{cwd:root})
  mkdirSync(tools)
  for(const file of adapters)copyFileSync(join(root,folder,file),join(tools,file))
  symlinkSync(join(root,folder,'node_modules'),join(tools,'node_modules'),'dir')
  await generate((await import(pathToFileURL(join(tools,'sources.mjs')))).source)
  clean()
  insert('manifest.json',JSON.stringify(manifest,null,2)+'\n')
  if(!check){
    mkdirSync(dest)
    for(const sub of ['B','C','samples'])mkdirSync(join(dest,sub))
  }
  assert(lstatSync(dest).isDirectory())
  for(const sub of ['B','C','samples'])assert(lstatSync(join(dest,sub)).isDirectory())
  for(const [name,data] of files){
    const path=join(dest,name)
    if(!check)writeFileSync(path,data,{flag:'wx'})
    assert(lstatSync(path).isFile()&&hash(readFileSync(path))===hash(data),'Stale file '+name)
  }
  assert.equal(readdirSync(dest,{recursive:true}).length,files.size+3)
}finally{rmSync(tmp,{recursive:true,force:true})}
