import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {build,projectFiles} from '../examples/native-3d/build.mjs'
import {languages,readProfiles} from './profiles.mjs'

const prefix='develop.rokid.agent.'
for(const lang of ['zh','en'])test('native '+lang+' binds its identity before the packer runs',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'native-identity-'))
  t.after(()=>rmSync(tmp,{recursive:true,force:true}))
  const dir=join(tmp,lang)
  build(dir,lang)
  const read=file=>readFileSync(join(dir,file),'utf8')
  const id=read('.aix/agent-id').trim()
  assert.match(id,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/)
  assert.equal(JSON.parse(read('agent.json')).id,prefix+id)
  assert.equal(JSON.parse(read('app.json')).engine,'>=0.22.0')
  const explicit=randomUUID(),files=projectFiles(lang,prefix+explicit)
  assert.equal(files['.aix/agent-id'],explicit+'\n')
  assert.equal(JSON.parse(files['agent.json']).id,prefix+explicit)
})

test('native examples stay separate from the ordinary profile matrix',()=>{
  const profiles=readProfiles()
  assert.equal(Object.keys(profiles).length*languages.length,32)
  assert(!Object.keys(profiles).some(name=>/native/i.test(name)))
})
