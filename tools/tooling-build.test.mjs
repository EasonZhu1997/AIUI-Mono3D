import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {copyFileSync,cpSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {SourceMap} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {bundleModules} from './bundle.mjs'

const build=(files,optional)=>bundleModules(Object.keys(files),optional,{load:name=>files[name]})

test('named imports resolve relative paths, aliases stay live, shorthand keys survive',()=>{
  const code=build({
    'app/main.js':"import {\n  read as get, /* keep */ count as n, next,\n  other,\n} from '../api.js';\n"+
      "export const value = () => {next(); return {n, result:get(n), other, literal: {n:10}.n}}\n",
    'api.js':"import {advance as next, total as count, other} from './data.js'\n"+
      "const read = x => x*2; export {read, count, next, other};",
    'data.js':"export let total=1, other=42; export var delta=2; export function advance(){ total+=delta }"
  })
  assert.deepEqual(JSON.parse(runInNewContext(code+'\nJSON.stringify(value())')),
    {n:3,result:6,other:42,literal:10})
})

test('strings, regexes and templates are opaque, even with an ASI-sensitive next file',()=>{
  const literal="\nimport {unknown} from 'ghost'\nexport const keep=1\n"
  const code=build({'a.js':'const text='+String.fromCharCode(96)+literal+String.fromCharCode(96)+'\n'+
    '/*\nimport z from "ghost"\n*/\nexport const re=/import\\s+z/\nexport const n=1',
    'b.js':"import {n as num} from './a.js'\n// IIFE\n(()=>{globalThis.x=num})()"})
  assert.equal(runInNewContext(code+"\nre.test('import z') && x===1 && text"),literal)
})

test('unsupported, ambiguous and unresolved syntax fails closed with source context',()=>{
  const bad=[
    ["import {absent} from './a.js'",/unresolved import: absent/],
    ["import {n} from './missing.js'",/unresolved import: n/],
    ["import x from './a.js'",/named import/],
    ["import * as ns from './a.js'",/named import/],
    ["import {x} from 'package'",/named import/],
    ["import './a.js'",/named import/],
    ["import {n} from '../a.js'",/outside source tree/],
    ["export * from './a.js'",/unsupported/],
    ["export default 1",/unsupported/],
    ["const load=()=>import('./a.js')",/dynamic import/],
    ["console.log(import.meta.url)",/import.meta/],
    ["export {unknown}",/not defined/],
    ["import {n as val} from './a.js'; function use(n){return val+n}",/shadows/],
    ["import {n as val} from './a.js'; val++",/assignment/],
    ["export function duplicate(){}",/already been declared/],
    ['const = ;',/Unexpected token/]
  ]
  for(const [source,pattern] of bad){
    assert.throws(()=>build({'a.js':'export let n=1; function duplicate(){}','b.js':source}),err=>{
      assert.match(err.message,/b\.js/)
      assert.match(err.message,pattern)
      return true
    },source)
  }
  assert.throws(()=>build({'a.js':"import {b} from './b.js'\nexport const a=b",
    'b.js':"import {a} from './a.js'\nexport const b=a"}),/cyclic dependency/)
  assert.throws(()=>bundleModules(['a.js','a.js'],[],{load:()=>''}),/Duplicate/)
  assert.throws(()=>build({'a.js':'export var n=1','b.js':'var n=2'}),/also declared/)
  assert.throws(()=>bundleModules(['../a.js']),/repository-relative/)
})

test('optional fixed-view dependency cannot mask a misspelled export of an included module',()=>{
  const files={'app.js':"import {createSpatialLayer} from './spatial.js'\nexport const view=()=>createSpatialLayer()"}
  const optional=['spatial.js#createSpatialLayer']
  assert.doesNotThrow(()=>build(files,optional))
  assert.throws(()=>build({...files,'spatial.js':'export function createLayer(){}'},optional),/unresolved/)
})

function demo(t){
  const cwd=mkdtempSync(join(tmpdir(),'mono3d gates-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  const path=file=>join(cwd,file)
  const src=file=>new URL('../'+file,import.meta.url)
  mkdirSync(path('examples'))
  for(const dir of ['assets','examples/characters'])symlinkSync(src(dir),path(dir),'junction')
  // Resolve the tools relative to the fixture root, without traversing
  // a symlink to the caller's demo entry point or writing into its checkout.
  mkdirSync(path('tools'))
  symlinkSync(src('tools/vendor'),path('tools/vendor'),'junction')
  cpSync(src('lib'),path('lib'),{recursive:true})
  for(const file of ['demo.html','package.json','tools/demo.mjs','tools/bundle.mjs','tools/gym-bundle.mjs',
    'tools/horse-kernel.mjs','examples/replay.js','examples/replay.ink.in','examples/lab.html.in',
    'examples/orbit.js','examples/tubes.js'])copyFileSync(src(file),path(file))
  const run=(...args)=>spawnSync(process.execPath,['tools/demo.mjs',...args],{cwd,encoding:'utf8'})
  const good=(...args)=>{
    const r=run('--manifest',...args)
    assert.equal(r.status,0,r.stderr)
    return JSON.parse(r.stdout)
  }
  return {path,run,good}
}

test('rebuilds are byte-identical, drift is read-only, split sources map back to the module',t=>{
  const {path,run,good}=demo(t)
  const initial=good()
  assert.equal(initial.files.length,4)
  for(const {file,bytes,sha256} of initial.files){
    const data=readFileSync(path(file))
    assert.equal(bytes,data.length)
    assert.equal(sha256,createHash('sha256').update(data).digest('hex'))
  }
  const file=path('index.html'),drift=readFileSync(file,'utf8').replace('\n','\r\n')
  writeFileSync(file,drift)
  const stale=run('--check')
  assert.notEqual(stale.status,0)
  assert.match(stale.stderr,/Stale index\.html.*expected [0-9a-f]{64}/)
  assert.equal(readFileSync(file,'utf8'),drift)
  assert.deepEqual(good(),initial)
  assert.deepEqual(good('--check'),initial)
  const split=good('--split','dev')
  assert.ok(split.files.find(f=>f.file==='index.html').bytes<initial.files[0].bytes/10)
  const map=JSON.parse(readFileSync(path('dev/engine.js.map')))
  const lines=readFileSync(path('dev/engine.js'),'utf8').split('\n')
  const row=lines.findIndex(s=>s.includes('function createGym('))
  const entry=new SourceMap(map).findEntry(row,0)
  assert.match(entry.originalSource,/misa-gym\/gym\.js$/)
  assert.match(map.sourcesContent[map.sources.indexOf(entry.originalSource)].split('\n')[entry.originalLine],/function createGym\(/)
  assert.notEqual(run('--split','dev').status,0)
})

test('invalid templates, offline loaders, gym imports and non-file destinations preserve previous output',t=>{
  const {path,run}=demo(t)
  const outputs=['index.html','recording.html','recording.ink']
  for(const f of outputs)writeFileSync(path(f),'previous')
  for(const [file,key,replacement,pattern] of [
    ['examples/lab.html.in','// BUNDLE','const broken = ;',/expected exactly one/],
    ['examples/lab.html.in','// BUNDLE','// BUNDLE\nconst broken = ;',/recording.html/],
    ['examples/replay.ink.in','// BUNDLE','// BUNDLE\nimport("net");',/dynamic import/],
    ['lib/playback.js','{samePose}','{missing}',/unresolved import: missing/],
    ['lib/asset-io.js','// Optional HTTP transports','// moved',/transport boundary/]
  ]){
    const previous=readFileSync(path(file),'utf8')
    writeFileSync(path(file),previous.replace(key,replacement))
    const r=run()
    assert.notEqual(r.status,0)
    assert.match(r.stderr,pattern)
    for(const out of outputs)assert.equal(readFileSync(path(out),'utf8'),'previous')
    writeFileSync(path(file),previous)
  }
  rmSync(path('recording.ink'))
  mkdirSync(path('recording.ink'))
  assert.match(run().stderr,/non-file output/)
  assert.equal(readFileSync(path('index.html'),'utf8'),'previous')
})
