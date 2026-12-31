import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdirSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {desktopFiles} from './files.mjs'

test('the desktop host snapshots declared roots and replaces the previous project',t=>{
  const root=mkdtempSync(join(tmpdir(),'ink-files-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const dir=name=>{const d=join(root,name);mkdirSync(d);return d}
  const sdk=dir('sdk'),one=dir('one'),two=dir('two')
  writeFileSync(join(sdk,'index.js'),'runtime')
  mkdirSync(join(one,'pages'))
  writeFileSync(join(one,'pages','测试.ink'),'page')
  writeFileSync(join(one,'.hidden'),'hidden')
  if(process.platform!=='win32')symlinkSync(sdk,join(one,'linked'),'dir')
  const files=desktopFiles(sdk)
  function get(path){
    const result={statusCode:200,setHeader(_,mime){this.mime=mime},end(b){this.body=b?.toString()}}
    files.serve(path,result)
    return result
  }
  files.setBundle(one)
  assert.deepEqual(JSON.parse(get('/bundle/list.json').body),['pages/测试.ink'])
  const page='/bundle/pages/'+encodeURIComponent('测试.ink')
  writeFileSync(join(one,'pages','测试.ink'),'updated')
  assert.equal(get(page).body,'page')
  assert.equal(get('/sdk/index.js').mime,'text/javascript')
  assert.equal(get('/bundle/index.js').statusCode,404)
  assert.equal(get('/bundle/%').statusCode,404)
  files.setBundle(two)
  assert.equal(get(page).statusCode,404)
  assert.equal(get('/sdk/index.js').body,'runtime')
})
