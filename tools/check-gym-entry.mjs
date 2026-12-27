// Compare copies, not just filenames. The release page must still operate
// without siblings. Cross-check the complete dev directory with the same input.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {copyFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {withBrowser} from './gym-stats-bench.mjs'

const [single,split,mode,...extra]=process.argv.slice(2)
if(!single||!split||extra.length||mode!==undefined&&mode!=='--development')
  throw Error('node tools/check-gym-entry.mjs <single.html> <split directory> [--development]')
const check=fileURLToPath(new URL('./check-gym-offline.mjs',import.meta.url))
const manifest=JSON.parse(execFileSync(process.execPath,[check,'--single',single,mode??'--split',split]))
const files=manifest.development??manifest.split
const copy=mkdtempSync(join(tmpdir(),'mono3d-one-'))
try{
  const alone=join(copy,'index.html')
  copyFileSync(single,alone)
  const report=await withBrowser(async(product,load)=>{
    const run=file=>load(pathToFileURL(file).href,'replay',async(_,evaluate)=>{
      await evaluate('window.gymProbe.ready')
      const info=await evaluate('window.gymProbe.checks()')
      assert.equal(info.errors,0)
      assert.equal(info.finalState,'running')
      assert.equal(info.rollUploads,30)
      assert.equal(info.visible,false)
      assert.equal(info.pixels.fixed,info.pixels.paused)
      assert.notEqual(info.pixels.paused,info.pixels.roll)
      assert.equal(info.pixels.fixed,info.pixels.restored)
      const {sport,model,view,size,pixels,controlEvents}=info
      return {sport,model,view,size,pixels,controlEvents}
    })
    const release=await run(alone),dev=await run(join(split,'index.html'))
    assert.deepEqual(dev,release)
    return {product,offline:true,version:manifest.version,clock:'replay',matched:release,
      singleBytes:manifest.single[0].bytes,shellBytes:files.find(f=>f.file==='index.html').bytes,
      devBytes:files.reduce((n,f)=>n+f.bytes,0)}
  })
  console.log(JSON.stringify(report,null,2))
}finally{rmSync(copy,{recursive:true,force:true})}
