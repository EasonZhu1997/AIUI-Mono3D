// Prove that no checked-in Gym output was consumed during a rebuild.
// The historical horse demo is a source template, so demo.html is copied.
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {copyFileSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {readGymPage} from '../gym-entry.mjs'
import {gymOffline} from '../../examples/characters/misa-gym/generate.mjs'

const root=fileURLToPath(new URL('../../',import.meta.url))
const scratch=mkdtempSync(join(tmpdir(),'mono3d-offline-'))
const digest=data=>createHash('sha256').update(data).digest('hex')
const demo=['tools/demo.mjs','--manifest']
const run=(cwd,...args)=>JSON.parse(execFileSync(process.execPath,[...demo,...args],{cwd,encoding:'utf8'}))
try{
  const shipped=run(root,'--check')
  const list=execFileSync('git',['ls-files','-z','--','assets','examples','lib','tools','vendor',
    'package.json','LICENSE','demo.html'],{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024})
  for(const file of list.split('\0').filter(Boolean)){
    assert(!file.includes('node_modules/'))
    const src=join(root,file),out=join(scratch,file)
    assert(lstatSync(src).isFile(),file)
    mkdirSync(dirname(out),{recursive:true})
    copyFileSync(src,out)
  }
  for(const {file} of shipped.files)if(file!=='demo.html')assert(!lstatSync(join(scratch,file),{throwIfNoEntry:false}))
  assert.deepEqual(run(scratch),shipped)
  const rebuilt=run(scratch,'--check')
  assert.deepEqual(rebuilt,shipped)
  const inline=readGymPage(pathToFileURL(scratch+'/'))
  assert(inline===gymOffline()&&inline===readGymPage(),'offline page differs')
  const corrupt=['gym-legacy.js','gym-assets.js']
  for(const file of corrupt){
    const target=join(scratch,file),data=readFileSync(target)
    data[Math.floor(data.length/2)]^=1
    writeFileSync(target,data)
  }
  const rejection=spawnSync(process.execPath,[...demo,'--check'],{cwd:scratch,encoding:'utf8'})
  assert.equal(rejection.status,1)
  for(const file of corrupt)assert(rejection.stderr.includes('Stale '+file+' (got '))
  assert.deepEqual(run(scratch),shipped)
  for(const {file,bytes,sha256} of shipped.files){
    const data=readFileSync(join(scratch,file))
    assert.equal(data.length,bytes)
    assert.equal(digest(data),sha256)
  }
  console.log(JSON.stringify({...shipped,rejectedCorrupt:corrupt,restored:true,standalone:digest(inline)},null,2))
}finally{rmSync(scratch,{recursive:true,force:true})}
