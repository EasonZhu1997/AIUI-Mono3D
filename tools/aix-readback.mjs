// Independent readback from the official Reader shipped with aix-cli 1.0.0.
// Use the very same installation as the packer. Do not parse AIX as ZIP.
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import {realpathSync,readFileSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs'
import {dirname,resolve,join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const require=createRequire(import.meta.url)
export function verifyAix(pkg,app,dest,engine='>=0.20.0'){
  const cli=process.env.AIX_CLI||'aix'
  const bin=cli.includes('/')?cli:execFileSync('which',[cli],{encoding:'utf8'}).trim()
  const {AixReaderWasm,calculate_package_id}=require(join(dirname(realpathSync(bin)),'pkg/reader/aix_web.js'))
  const reader=new AixReaderWasm(readFileSync(pkg))
  try{
    const names=reader.list().map(x=>x.name).sort()
    const envelope='META-INF/aix/manifest.json'
    const src=readdirSync(app,{recursive:true,withFileTypes:true}).filter(f=>f.isFile())
      .map(f=>join(f.parentPath,f.name).slice(app.length+1)).filter(f=>!f.startsWith('.aix/'))
    assert.deepEqual(names,[...src,'VERSION',envelope].sort())
    const data=Object.fromEntries(names.map(name=>[name,Buffer.from(reader.read_file(name))]))
    const manifest=JSON.parse(data[envelope]),config=JSON.parse(data['app.json'])
    const agent=JSON.parse(data['agent.json'])
    assert.equal(manifest.format,'aix')
    assert.equal(manifest.package_id,calculate_package_id(manifest.entries))
    assert.deepEqual(manifest.entries.map(e=>e.path).sort(),[...src,'VERSION'].sort())
    for(const e of manifest.entries){
      const bytes=data[e.path]
      assert.equal(e.size,bytes.length)
      assert.equal(e.sha256,createHash('sha256').update(bytes).digest('hex'))
      if(e.path!=='VERSION')assert.deepEqual(bytes,readFileSync(join(app,e.path)))
      if(e.path.endsWith('.wasm'))assert(WebAssembly.validate(bytes))
    }
    assert.equal(config.nativeVersion,agent.version)
    assert.equal(config.agentName,agent.name)
    assert.equal(agent.id,'develop.rokid.agent.'+reader.get_agent_id())
    assert.equal(manifest.agent_id,reader.get_agent_id())
    assert.equal(manifest.version,reader.get_version())
    assert.equal(data.VERSION.toString(),reader.get_version())
    assert.deepEqual(config.pages,['pages/index/index'])
    const pages=reader.get_pages()
    assert.equal(pages.length,1)
    assert.equal(pages[0].name,config.pages[0])
    assert.deepEqual(pages[0].size,{width:480,height:352})
    assert.equal(reader.get_engine(),config.engine)
    assert.equal(config.engine,engine)
    const native=engine==='>=0.22.0-rc.20261226144220'
    assert(native||engine==='>=0.20.0')
    const supports={}
    for(const version of ['0.19.0','0.20.0','0.21.1','0.22.0',...native?
      ['0.22.0-rc.20261226144219','0.22.0-rc.20261226144220','0.22.1']:[]]){
      supports[version]=reader.supports_engine(version)
      assert.equal(supports[version],native?
        ['0.22.0','0.22.0-rc.20261226144220','0.22.1'].includes(version):version!=='0.19.0')
    }
    mkdirSync(dest)
    for(const name of names){
      const path=resolve(dest,name)
      mkdirSync(dirname(path),{recursive:true})
      writeFileSync(path,data[name],{flag:'wx'})
      assert.deepEqual(readFileSync(path),data[name])
    }
    return {engine:config.engine,supports,files:names}
  }finally{reader.free()}
}
