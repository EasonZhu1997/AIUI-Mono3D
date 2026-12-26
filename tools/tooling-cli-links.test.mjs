import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const checker='skills/aiui-mono3d/scripts/check-page.mjs'
const tools=[
  ['tools/bench-all.mjs',/npm run bench:all/],
  ['tools/report-index.mjs',/node tools\/report-index\.mjs/],
  ['examples/debug-panel/build.mjs',/Unknown option/],
  ['tools/check-gym-offline.mjs',/Unknown option/],
  ['tools/perf-trend.mjs',/Unknown option/]
]

function workspace(t){
  const cwd=mkdtempSync(join(tmpdir(),'mono3d # CLI '))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  const link=join(cwd,'checkout')
  symlinkSync(root,link,'junction')
  const run=(...args)=>spawnSync(process.execPath,args,{cwd,encoding:'utf8'})
  return {cwd,link,run}
}

test('the standalone skill checks a page and rejects invalid input through symlinks',t=>{
  const {cwd,link,run}=workspace(t)
  const page=join(link,'tools/starters/static.ink.in')
  const commands=[[join(root,checker)],[join(link,checker)]]
  const alias=join(cwd,'check.mjs')
  try{
    symlinkSync(join(root,checker),alias,'file')
    commands.push([alias],['--preserve-symlinks-main',alias])
    const reporter=join(cwd,'reports.mjs')
    symlinkSync(join(root,'tools/report-index.mjs'),reporter,'file')
    const checked=run('--preserve-symlinks-main',reporter,'--check')
    assert.equal(checked.status,0,checked.stderr)
    assert.match(checked.stdout,/\d+ reports, \d+ attachments/)
  }catch(e){
    if(process.platform!=='win32'||e.code!=='EPERM')throw e
    t.diagnostic('File symlinks need Windows Developer Mode. Directory junction covered.')
  }
  for(const command of commands){
    const good=run(...command,page,'stage')
    assert.equal(good.status,0,good.stderr)
    assert.equal(JSON.parse(good.stdout).scale,1)
    const bad=run(...command,'--bad-option')
    assert.equal(bad.status,1,bad.stderr)
    assert.match(bad.stderr,/Expected a local/)
  }
})

test('linked tools validate options and importing them never runs a command',t=>{
  const {cwd,link,run}=workspace(t)
  for(const [name,error] of tools){
    const result=run(join(link,name),'--bad-option')
    assert.equal(result.status,1,name+' '+result.stderr)
    assert.match(result.stderr,error)
  }
  const help=run(join(link,'tools/bench-all.mjs'),'--help')
  assert.equal(help.status,0,help.stderr)
  assert.match(help.stdout,/npm run bench:all/)

  const urls=[checker,...tools.map(([name])=>name)].map(name=>pathToFileURL(join(link,name)).href)
  const imports='for(const url of '+JSON.stringify(urls)+')await import(url)\nconsole.log("loaded")'
  const wrapper=join(cwd,'import.mjs')
  writeFileSync(wrapper,imports)
  for(const args of [[wrapper,'--bad-option'],['--input-type=module','-e',imports]]){
    const result=run('--preserve-symlinks-main',...args)
    assert.equal(result.status,0,result.stderr)
    assert.equal(result.stderr,'')
    assert.equal(result.stdout.trim(),'loaded')
  }
})
