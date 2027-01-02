// Verification only reads the supplied distribution. References and Reader
// extractions live in a separate private directory, never alongside it.
import assert from 'node:assert/strict'
import {lstatSync,readdirSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {checkOfflineScript} from './bundle.mjs'

export function inventory(root){
  if(!lstatSync(root).isDirectory())throw Error('Expected directory: '+root)
  const files=[]
  function visit(dir){
    for(const item of readdirSync(join(root,dir),{withFileTypes:true})){
      const file=dir?dir+'/'+item.name:item.name
      if(item.isDirectory())visit(file)
      else if(item.isFile())files.push(file)
      else throw Error('Expected a regular file or directory: '+file)
    }
  }
  visit('')
  return files.sort()
}

export function compareFiles(expected,actual,project=false){
  const names=inventory(expected)
  assert.deepEqual(inventory(actual),names,'Unexpected files: '+actual)
  for(const name of names){
    // A new build has a different agent ID. Its original value must still
    // match the retained project, package manifest and Reader identity.
    if(project&&name==='.aix/agent-id')continue
    const ref=readFileSync(join(expected,name)),got=readFileSync(join(actual,name))
    if(project&&name==='agent.json')
      assert.deepEqual({...JSON.parse(got),id:null},{...JSON.parse(ref),id:null})
    else assert(got.equals(ref),'Stale '+join(actual,name))
  }
}

// Validate generated Ink before packing, also in the CLI-free profile suite.
// The three R2 players share identical Wasm. Check their actual entry points.
export function checkPlayer(page,profile,lang,modules){
  assert(Buffer.byteLength(page)<=131072,'Ink page exceeds 128 KiB')
  const group=profile==='gym'?'misa-gym':profile==='taichi'?'misa-taichi':'misa-360'
  const ui=JSON.parse(readFileSync(new URL('../examples/characters/'+group+'/ui.json',import.meta.url)))
  const setup=page.match(/<script setup>(.*?)<\/script>/s),def=page.match(/<script def>(.*?)<\/script>/s)
  assert(setup&&def&&page.match(/<\/?script\b/gi)?.length===4,'Expected one Ink setup and def')
  JSON.parse(def[1])
  const imports=['wx',...modules.map(id=>'../../assets/'+id+'.wasm')]
  const {body}=checkOfflineScript(setup[1],profile+'-'+lang+'.ink','module',imports)
  assert.deepEqual(body.filter(n=>n.type==='ImportDeclaration').map(n=>n.source.value).sort(),imports.sort())
  assert.equal(body.filter(n=>n.type==='ExportDefaultDeclaration').length,1)
  assert(setup[1].includes('const ui='+JSON.stringify(ui[lang])),'Wrong locale: '+lang)
  if(profile==='r2'||profile==='r2-zoom'||profile==='b'){
    const compare=profile!=='r2'
    assert(setup[1].includes('this.turn='+!compare+'\n')&&
      setup[1].includes('this.yaw*Math.PI/180,0,'+(compare?'1.025':'.95')+')'),'Wrong view: '+profile)
  }else if(profile==='timed'){
    assert(setup[1].includes('this.loop=createEyePlayback(')&&setup[1].includes('zoom:1.025,hz:44,'),
      'Wrong timed player')
  }else if(profile==='stock'||profile==='buffered')
    assert(setup[1].includes('},{buffered:'+(profile==='buffered')+',host:inkTiming(this,probeTiming())})'),'Wrong buffer mode: '+profile)
}
