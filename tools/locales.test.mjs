import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {basename, dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Script} from 'node:vm'

const root=fileURLToPath(new URL('../', import.meta.url))
const read=path=>readFileSync(resolve(root,path),'utf8')
const languages=['zh','en','ja','fr']
const docs=['README','CONTRIBUTING','CHANGELOG','examples/characters/README',
  'examples/characters/misa-live/README',...['dynamic','horse-benchmark','hybrid',
    'motion','recording','rg-comparison','rg-live-mesh','rg-realtime','rg-style-guide']
    .map(name=>'reports/'+name)]
const chinese={'reports/horse-benchmark':'reports/单绿3D引擎实测','reports/recording':'reports/录屏与帧率'}

test('all language indexes link to the corresponding French page and back',()=>{
  for(const name of docs){
    const fr=name+'.fr.md'
    const body=read(fr)
    for(const other of [(chinese[name]??name)+'.md',name+'.en.md',name+'.ja.md']){
      assert.ok(read(other).includes('('+basename(fr)+')'),other)
      assert.ok(body.includes('('+basename(other)+')'),fr+' → '+other)
    }
  }
})

test('npm quick starts use the published CLI and give a separate French source command',()=>{
  for(const dir of ['','examples/characters/misa-live/']){
    for(const lang of languages){
      const file=dir+'README'+(lang==='zh'?'':'.'+lang)+'.md'
      const body=read(file)
      assert.ok(body.includes('npm install aiui-mono3d'),file)
      assert.ok(body.includes('npx aiui-mono3d ./misa-live'+(lang==='fr'?'':' '+lang)+'\n'),file)
      assert.ok(body.includes('npm run demo:live-mesh -- ../misa-fr fr'),file)
      assert.doesNotMatch(body,/npx aiui-mono3d [^\n]* fr\b/)
    }
  }
})

test('French docs have working local links and balanced code fences',()=>{
  const files=[...docs.map(n=>n+'.fr.md'),'reports/sequence.fr.md','examples/dynamic/SPATIAL.md',
    'examples/dynamic/README.md','examples/characters/misa-4062/README.md',
    'skills/aiui-mono3d/SKILL.fr.md','skills/aiui-mono3d/references/engine.fr.md']
  for(const file of files){
    const md=read(file)
    assert.equal((md.match(/^```/gm)||[]).length%2,0,file)
    for(const [,href] of md.matchAll(/\]\(([^)]+)\)/g)){
      if(/^[a-z]+:/i.test(href))continue
      const [path,anchor]=href.split('#')
      const target=path?resolve(root,dirname(file),decodeURIComponent(path)):resolve(root,file)
      assert.ok(existsSync(target),file+' → '+href)
      if(!anchor)continue
      const page=read(target)
      const headings=Array.from(page.matchAll(/^#+ (.+)$/gm),m=>
        m[1].trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N} _-]/gu,'').replaceAll(' ','-'))
      assert.ok(headings.includes(decodeURIComponent(anchor))||page.includes('id="'+anchor+'"'),file+' → '+href)
    }
  }
})

test('French offline pages preserve assets and scripts and never overwrite an existing folder',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'mono3d-fr-'))
  t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const dir=join(tmp,'fr')
  const build=()=>execFileSync(process.execPath,['tools/demo-fr.mjs',dir],{cwd:root,stdio:'pipe'})
  build()
  assert.throws(build,/EEXIST/)
  for(const file of ['demo.html','recording.html','examples/characters/misa-v4/index.html','examples/characters/monkey-v3/index.html']){
    const html=read(join(dir,file))
    assert.match(html,/<html lang="fr"/)
    assert.doesNotMatch(html,/\p{Script=Han}/u)
    const binary=s=>s.match(/[A-Za-z0-9+/=]{180,}/g)
    assert.deepEqual(binary(html),binary(read(file)))
    for(const [,code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new Script(code)
  }
  const bundle=read(join(dir,'examples/characters/preview.js'))
  new Script(bundle)
  assert.ok(bundle.includes('Reprendre'))
  assert.match(read(join(dir,'recording.ink')),/Terminé/)
  for(const file of ['LICENSE','examples/characters/THREE-LICENSE.txt'])assert.equal(read(join(dir,file)),read(file))
})
