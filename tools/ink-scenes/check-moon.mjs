// Run explicitly with the project's pinned Moon SDK. Build only in a
// fresh directory and keep both outputs for inspection, even on failure.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {copyFileSync,mkdirSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const [ref,out,...other]=process.argv.slice(2)
if(!ref||!out||other.length)throw Error('node tools/ink-scenes/check-moon.mjs STOCK_SNAPSHOT NEW_DIR')
const root=fileURLToPath(new URL('../../',import.meta.url))
const version=execFileSync('moon',['version','--all'],{encoding:'utf8'})
assert.match(version,/^moon 0\.1\.20261207\s/m)
assert.match(version,/^moonc v1\.0\.0-rc2\+ca74ebe6d\s/m)
const cwd=resolve(out),exec=(bin,...args)=>execFileSync(bin,args,{cwd,stdio:'inherit'})
mkdirSync(cwd)
for(const name of ['moon','tools','assets'])mkdirSync(join(cwd,name))
for(const file of ['moon/moon.mod','moon/moon.pkg','moon/raster.mbt','moon/scene.mbt','tools/kernel.mjs'])
  copyFileSync(join(root,file),join(cwd,file))
exec('moon','-C','moon','build','--target','wasm','--release')
exec(process.execPath,'tools/kernel.mjs')
const file='assets/mono3d.wasm',built=readFileSync(join(cwd,file))
assert(built.equals(readFileSync(join(root,file))),'Full Moon build differs from the shipped module')
exec(process.execPath,join(root,'tools/ink-scenes/rebuild.mjs'),resolve(ref),'--check')
console.log(JSON.stringify({bytes:built.length,sha256:createHash('sha256').update(built).digest('hex')}))
