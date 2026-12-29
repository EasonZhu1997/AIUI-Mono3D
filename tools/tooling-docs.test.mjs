import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {indexReports,metadata} from './report-index.mjs'
import {languages,readProfiles} from './profiles.mjs'
import {identitySha256} from './dist-identity.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const read=file=>readFileSync(resolve(root,file),'utf8')
const pkg=JSON.parse(read('package.json'))
const releases=text=>[...text.matchAll(/^## (\d+\.\d+\.\d+.*)$/gm)].map(m=>m[1])
const headings=releases(read('CHANGELOG.md'))

test('a fresh source archive has the setup step before the full suite in every language',()=>{
  const firstRun=file=>{
    const text=read(file),setup=text.indexOf('npm run setup:tests')
    assert.ok(setup>=0&&setup<text.indexOf('npm test'),file)
  }
  firstRun('先看这里.txt')
  for(const suffix of ['','.en','.ja','.fr']){
    firstRun('CONTRIBUTING'+suffix+'.md')
    for(const file of ['README'+suffix+'.md','docs/RELEASE'+suffix+'.md']){
      const blocks=[...read(file).matchAll(/^```(?:sh|powershell)\n([\s\S]*?)^```/gm)]
        .map(match=>match[1].trim().split('\n')).filter(lines=>lines.includes('npm test'))
      assert.ok(blocks.length>0,file)
      for(const lines of blocks){
        const setup=lines.indexOf('npm run setup:tests')
        assert.ok(setup>=0&&setup<lines.indexOf('npm test'),file+' → '+lines.join(', '))
      }
    }
  }
})

test('every report has a header, local links and an up-to-date index including raw attachments',()=>{
  const {text,expected,reports}=indexReports()
  assert.equal(text,expected,'Run node tools/report-index.mjs --write')
  for(const file of reports)links('reports/'+file)
})

test('reject missing metadata and detect untracked, stale or deleted report inputs',t=>{
  const dir=mkdtempSync(resolve(tmpdir(),'mono3d-reports-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const write=(file,text)=>writeFileSync(resolve(dir,file),text)
  const index=read('reports/README.md')
  const header=metadata(index,'README.md')
  const describe=values=>'<!-- mono3d-report '+JSON.stringify({...header,...values})+' -->\n'
  assert.throws(()=>metadata('# test','new.md'),/header/)
  for(const bad of [{date:'2025-02-29'},{date:'2026-01-02\/2026-01-01'},{host:''},
    {version:null},{reproduced:'probably'},{files:'data.json'}])
    assert.throws(()=>metadata(describe(bad),'new.md'),/invalid/)
  write('README.md',index)
  write('new.md',describe({files:['data.json']}))
  assert.throws(()=>indexReports(dir),/missing/)
  write('data.json','{}')
  const {expected}=indexReports(dir)
  write('README.md',expected)
  assert.equal(indexReports(dir).expected,expected)
  write('data.json','{"v":2}')
  assert.notEqual(indexReports(dir).expected,expected)
  write('orphan.json','{}')
  assert.throws(()=>indexReports(dir),/Unindexed/)
})

function links(file){
  const text=read(file)
  assert.equal((text.match(/^```/gm)??[]).length%2,0,file)
  for(const [,href] of text.matchAll(/\]\(([^)]+)\)/g)){
    if(/^[a-z]+:/i.test(href))continue
    const [path,fragment]=href.split('#')
    const target=path?resolve(root,dirname(file),decodeURIComponent(path)):resolve(root,file)
    assert.ok(existsSync(target),file+' → '+href)
    if(!fragment||!target.endsWith('.md'))continue
    const body=read(target),anchor=decodeURIComponent(fragment)
    const ids=[...body.matchAll(/^#+ (.+)$/gm)].map(m=>m[1].replace(/\[([^\]]+)\]\([^)]+\)/g,'$1')
      .trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N} _-]/gu,'').replaceAll(' ','-'))
    assert.ok(ids.includes(anchor)||body.includes('id="'+anchor+'"'),file+' → #'+anchor)
  }
  for(const [,command] of text.matchAll(/npm run ([\w:-]+)/g))
    assert.ok(Object.hasOwn(pkg.scripts,command),file+' → npm run '+command)
  return text
}

for(const suffix of ['','.en','.ja','.fr'])test('documented version, entry points and local links '+(suffix||'zh'),()=>{
  const guide=links('README'+suffix+'.md')
  assert.equal(guide.match(/\*\*v([\d.]+)\*\*/)?.[1],pkg.version)
  assert.match(guide,/^## \[.+\]\(index\.html\)/m)
  assert.match(guide,/^## \[.+\]\(examples\/characters\/misa-360\/README\.md\)/m)
  for(const key of ['FramePacer','createTubes','loadMono3D','createEyePlayback','3DoF',
    '#mono3d-performance','docs/PERFORMANCE.md','createResourceBudget'])
    assert.ok(guide.includes(key),key)
  const history=releases(links('CHANGELOG'+suffix+'.md'))
  assert.equal(history[0].split(' ')[0],pkg.version)
  assert.deepEqual(history,headings)
  links('CONTRIBUTING'+suffix+'.md')
})

test('release metadata and the performance entry points agree',()=>{
  const lock=JSON.parse(read('package-lock.json'))
  assert.equal(lock.version,pkg.version)
  assert.equal(lock.packages[''].version,pkg.version)
  assert.equal(read('moon/moon.mod').match(/^version = "([^"]+)"$/m)?.[1],pkg.version)
  assert(links('docs/COMPATIBILITY.md').includes('**'+pkg.version+'**'))
  links('docs/PERFORMANCE.md')
  links('docs/resource-budget.md')
})

test('release links cover every artifact and keep the separate npm CLI pinned',()=>{
  const version='v'+pkg.version
  const base='https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/'+version+'/'
  const archives=['source','showcase'].map(kind=>'Mono3D-'+version+'-'+kind+'.zip')
  const pages=['Misa-Gym.html','Misa-TaiChi.html','Misa-360.html','Misa-eye-v3.html']
  const packages=Object.keys(readProfiles()).flatMap(stem=>languages.map(lang=>stem+'-'+lang+'.aix'))
  const expected=[...archives,...pages,...packages,'AIX.json','SHA256SUMS']
  const downloads=links('DOWNLOADS.md').split('\n---\n')[0]
  const urls=[...downloads.matchAll(/\]\((https:[^)]+)\)/g)].map(match=>match[1])
  assert.deepEqual(urls.sort(),expected.map(name=>base+name).sort())
  for(const suffix of ['','.en','.ja','.fr']){
    const guide=read('README'+suffix+'.md')
    for(const name of [...archives,...pages,'SHA256SUMS'])
      assert.ok(guide.includes(']('+base+name+')'),suffix+' '+name)
    assert.ok(guide.includes('/tree/'+version+'/skills/aiui-mono3d)'),suffix+' skill')
    assert.ok(read('docs/RELEASE'+suffix+'.md').includes('npm run check:ink-budget -- --all --layers'))
    for(const key of ['`index.html`','`web/Misa-Gym.html`','npm install aiui-mono3d@0.14.0'])
      assert.ok(guide.includes(key),suffix+' '+key)
  }
})

test('the four gym stats guides link to working tools and the same replay checks',()=>{
  const entry=links('tools/BUILD-CHECKS.md')
  links('reports/gym-stats.md')
  const report='gym-stats-1121170.md'
  assert.ok(links('reports/README.md').includes(']('+report+')'))
  links('reports/'+report)
  let commands
  for(const suffix of ['','.en','.ja','.fr']){
    const file='GYM-STATS'+suffix+'.md'
    assert.ok(entry.includes(']('+file+')'))
    const guide=links('tools/'+file)
    for(const key of ['#mono3d-stats','#mono3d-performance','`dynamic`','--development','CHROME_BIN','--mode replay','--mode live','--verify','npm run check:offline',
      'tools/check-gym-offline.mjs','tools/check-gym-panel.mjs','--split','--single',
      '`p95`','60','`cache`','`hit`','`errors`','gym-stats-trace.mjs','gym-stats-control.mjs',
      'mainThreadMsPerSubmit','observations.jsonl','--confirm','P05/P95',report])
      assert.ok(guide.includes(key),file+' → '+key)
    const shell=[...guide.matchAll(/```sh\n([\s\S]*?)\n```/g)].map(m=>m[1])
    assert.equal(shell.length,2,file)
    commands??=shell
    assert.deepEqual(shell,commands,file+' → inconsistent retest commands')
    for(const [,tool] of guide.matchAll(/node (tools\/[\w-]+\.mjs)/g))assert.ok(existsSync(resolve(root,tool)))
  }
})

test('all four build guides share executable starter, validation and local packaging instructions',()=>{
  const entry=links('tools/BUILD-CHECKS.md')
  let commands
  for(const [suffix,compat,migrate,revert] of [
    ['','兼容性','迁移','回退'],['.en','Compatibility','Migration','Rollback'],
    ['.ja','互換性','移行','切り戻し'],['.fr','Compatibilité','Migration','Retour arrière']]){
    const file='docs/RELEASE'+suffix+'.md'
    assert.ok(entry.includes('](../'+file+')'))
    const doc=links(file)
    for(const key of ['COMPATIBILITY.md','CHANGELOG',compat,migrate,revert,'3DoF','stock','static.html','cube.html','gym.html',
      '#mono3d-stats','CHROME_BIN','AIX_CLI','@yodaos-pkg/aix-cli@1.0.0','32 ','AIX.json','aix check',
      'SHA256SUMS','Reader','CI','npm run dist:local','npm run check:offline','npm run test:browser',
      'npm run inspect:all','npm run trace:analyze','npm run bench:all','--help','--report','--sample','--misa',
      'node tools/create-starters.mjs','node tools/check-starters.mjs','node tools/perf-trend.mjs',
      '--projects','projects/cube','agent.json','app.json','node tools/check-starter-projects.mjs','--pack',
      '--identity-from "$out/v0.16.1-AIX.json"',identitySha256,'agent.id','/releases/download/v0.16.1/AIX.json',
      'node tools/report-index.mjs --check','GYM-STATS'+suffix+'.md'])
      assert.ok(doc.includes(key),file+' → '+key)
    const shell=[...doc.matchAll(/```sh\n([\s\S]*?)\n```/g)].map(m=>m[1])
    assert.equal(shell.length,4)
    commands??=shell
    assert.deepEqual(shell,commands,file+' → inconsistent commands')
    for(const [,tool] of doc.matchAll(/node (tools\/[\w/-]+\.mjs)/g))
      assert.ok(existsSync(resolve(root,tool)),tool)
  }
})

test('the compatibility guide follows the actual public API, character ABI and asset reader',async()=>{
  const guide=links('docs/COMPATIBILITY.md')
  const api=await import('aiui-mono3d')
  const {buildAssets}=await import('./assets.mjs')
  const {manifest}=buildAssets({version:'doc-test',assets:{a:new Uint8Array([1])}})
  for(const key of ['**'+pkg.version+'**','characterABI = '+api.characterABI,'format = '+manifest.format,
    'M3S1','M3S2','misa28','0.x 版本和弃用约定','最早移除版','至少一个完整后续功能版','--development','--standalone','check-gym-entry.mjs','--split'])
    assert.ok(guide.includes(key),key)
  for(const key of ['defineScene','createMono3DPlayer','loadMono3D','AssetLoader']){
    assert.ok(guide.includes(key),key)
    assert.equal(typeof api[key],'function')
  }
  assert.throws(()=>new api.AssetLoader(manifest,{version:'doc-test-next'}),/version mismatch/)
  assert.throws(()=>new api.AssetLoader({...manifest,format:manifest.format+1},
    {version:manifest.version}),/version mismatch/)
})

test('skill quick starts keep the localized engine links, commands and shipped APIs',async()=>{
  const dir='skills/aiui-mono3d/'
  for(const suffix of ['','.en','.ja','.fr']){
    const skill=links(dir+'SKILL'+suffix+'.md')
    assert.ok(skill.includes('references/engine'+suffix+'.md'))
    assert.ok(skill.includes('createRunner'))
    const guide=links(dir+'references/engine'+suffix+'.md')
    for(const [name,file] of Object.entries({FramePacer:'lib/pacing.js',createTubes:'lib/tubes.js',
      tubeOrbit:'examples/tubes.js',Headset:'lib/orientation.js',bindCube:'examples/cube.js'})){
      assert.ok(guide.includes(name),name)
      assert.equal(typeof (await import('../'+file))[name],'function')
    }
  }
})
