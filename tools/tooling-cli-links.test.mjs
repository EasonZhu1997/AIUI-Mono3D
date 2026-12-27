import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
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

const entryChecks=[
  ['tools/assets.mjs','node tools/assets.mjs <spec.json>'],
  ['tools/rg-trace/analyze.mjs','RangeError: npm run trace:analyze -- [--report <new JSON file> <capture label>] [--work] <local capture.json[.gz]> [fromSec toSec] ...'],
  ['examples/cube-lab/build.mjs','Expected an HTML output file','invalid.txt'],
  ['examples/interaction-lab/build.mjs','Supply a new .html path'],
  ['examples/scene-editor/build.mjs','Usage: node examples/scene-editor/build.mjs NEW.html'],
  ['tools/aix-layers/build.mjs','node tools/aix-layers/build.mjs <new directory>'],
  ['tools/aix-layers/server.mjs','node tools/aix-layers/server.mjs <build/actions>'],
  ['tools/authoring/wave.mjs','Usage: node tools/authoring/wave.mjs NEW_DIRECTORY'],
  ['tools/browser-report.mjs','Use --check browser.json'],
  ['tools/character-lod-preview.mjs','Usage: node tools/character-lod-preview.mjs NEW_DIRECTORY'],
  ['tools/gym-stats-bench.mjs','node tools/gym-stats-bench.mjs <gym.html>'],
  ['tools/gym-stats-control.mjs','node tools/gym-stats-control.mjs <gym.html>'],
  ['tools/gym-stats-trace.mjs','node tools/gym-stats-trace.mjs <gym.html>'],
  ['tools/inspect/aix-layers.mjs','node tools/inspect/aix-layers.mjs <layered build>'],
  ['tools/inspect/assets.mjs','node tools/inspect/assets.mjs <pack directory>'],
  ['tools/quality-compare.mjs','matrix | native | reuse | playback | wall','invalid'],
  ['tools/rg-trace/short-report.mjs','node tools/rg-trace/short-report.mjs <local.zip> <new.html>'],
  ['tools/rg-trace/timeline.mjs','node tools/rg-trace/timeline.mjs <continuous.json[.gz]>'],
  ['tools/stage-browser.mjs','Supply <stage.html> <new screenshot directory>']
]

function commands(t,cwd,file,parent){
  const list=[[file],[parent]]
  const alias=join(cwd,'alias # '+file.split(/[\\/]/).slice(-2).join('-'))
  try{symlinkSync(file,alias,'file')}
  catch(error){
    if(process.platform!=='win32'||error.code!=='EPERM')throw error
    t.diagnostic('File link unavailable. Directory junction covered.')
    return list
  }
  list.push([alias])
  // Preserving a lone file link changes the base of relative dependencies.
  // Only this checker needs no sibling modules.
  if(file.endsWith('browser-report.mjs'))list.push(['--preserve-symlinks-main',alias])
  return list
}

test('linked entry points report their own usage errors and emit the full quality matrix',t=>{
  const {cwd,link,run}=workspace(t)
  for(const [name,message,...args] of entryChecks){
    const variants=commands(t,cwd,join(root,name),join(link,name))
    if(name==='tools/quality-compare.mjs')variants.push(['--preserve-symlinks-main',join(link,name)])
    for(const cmd of variants){
      const rejected=run(...cmd,...args)
      assert.equal(rejected.status,1,name+' '+rejected.stderr)
      assert.equal(rejected.stdout,'')
      assert.ok(rejected.stderr.split(/\r?\n/).some(line=>
        line.startsWith('Error: '+message)||line==='AssertionError [ERR_ASSERTION]: '+message||line===message),
        name+' '+rejected.stderr)
      if(name!=='tools/quality-compare.mjs')continue
      const result=run(...cmd,'matrix')
      assert.equal(result.status,0,result.stderr)
      const report=JSON.parse(result.stdout)
      assert.equal(report.benchmark,'quality-matrix')
      assert.deepEqual(report.tiers.map(r=>r.id),['gym1','gym2','stock360','stockEye','r2','r2Cache','b','bCache'])
    }
  }
})

test('shading writes only on launch and CLI imports stay silent with and without argv',t=>{
  const {cwd,link,run}=workspace(t)
  // Shading has a fixed output relative to its own module. Never generate it
  // in the real checkout, even if a broken guard runs during an import.
  const dir=join(cwd,'lab'),name='examples/shading-lab/build.mjs'
  mkdirSync(join(dir,'examples/shading-lab'),{recursive:true})
  for(const file of [name,'examples/shading-lab/index.html.in','demo.html','LICENSE'])
    copyFileSync(join(root,file),join(dir,file))
  for(const sub of ['tools','assets'])symlinkSync(join(root,sub),join(dir,sub),'junction')
  const alias=join(cwd,'linked lab'),output=join(dir,'.gym-local/shading/index.html')
  symlinkSync(dir,alias,'junction')
  const files=[join(alias,name),...entryChecks.map(([f])=>join(link,f))]
  const urls=files.map(f=>pathToFileURL(f).href)
  const imports='for(const url of '+JSON.stringify(urls)+'){await import(url);await import(url+"?probe=1")}\nconsole.log("loaded")'
  const wrapper=join(cwd,'import.mjs')
  writeFileSync(wrapper,imports)
  for(const args of [[wrapper],['--input-type=module','-e',imports]]){
    const result=run(...args)
    assert.equal(result.status,0,result.stderr)
    assert.equal(result.stderr,'')
    assert.equal(result.stdout.trim(),'loaded')
    assert(!existsSync(output))
  }
  for(const cmd of commands(t,cwd,join(dir,name),join(alias,name))){
    const result=run(...cmd)
    assert.equal(result.status,0,result.stderr)
    assert.equal(result.stdout.trim(),'Built .gym-local/shading/index.html')
    assert.match(readFileSync(output,'utf8'),/shadingLab\('[A-Za-z0-9+/=]+'/)
    rmSync(output)
  }
})
