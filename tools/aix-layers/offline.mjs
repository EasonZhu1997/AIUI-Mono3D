// Build-time specialization for cache-only action packages. Keep the
// production OPFS, validation, pressure and close code in one place.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseJS} from '../bundle.mjs'

export function cacheOnly(file){
  const text=readFileSync(new URL('../../'+file,import.meta.url),'utf8')
  if(file==='lib/asset-io.js'){
    const [stores,http,extra]=text.split('// Optional HTTP transports')
    assert(http&&extra===undefined,'Expected one transport boundary')
    return stores
  }
  if(file!=='tools/aix-layers/source.js')return text
  const {body}=parseJS(text,file)
  const [imports,network,factory,trace]=body
  assert.deepEqual(body.map(n=>n.declaration?.id.name),[undefined,'motionReader','actionSource','traceAction'])
  assert.equal(imports.source.value,'../../lib/asset-io.js')
  const fn=factory.declaration,options=fn.params[0].left
  const statements=fn.body.body
  const remote=statements.find(n=>n.declarations?.[0].id.name==='remote')
  const result=statements.at(-1).argument
  const field=name=>result.properties.find(p=>p.key.name===name)
  const dispose=field('dispose').value.body.body[0].consequent.body
  const release=dispose.find(n=>n.expression?.left?.name==='storage')
  assert.equal(text.slice(release.start,release.end),'storage=remote=wx=fetch=read=null')
  assert.equal(text.slice(remote.start,remote.end),'let remote=read')
  const params=options.properties.filter(p=>['storage','digest','hostCache','maxBytes'].includes(p.key.name))
  assert.equal(params.length,4)
  // A chunk reader tells gymTracks to use external pins, never motion.wasm.
  // AssetLoader checks the cache and stops on a miss before calling it.
  const edits=[
    [imports,"import {openAssetStore} from '../../lib/asset-io.js'"],
    [network,''],
    [options,'{'+params.map(p=>text.slice(p.start,p.end)).join(',')+'}'],
    [remote,''],
    [field('assets'),'assets:{store:lazy,offline:true,digest,readChunk(part){return lazy.get(part.sha256,part.bytes)}}'],
    [release,'storage=null']
  ]
  let output=text
  for(const [node,code] of edits.reverse())output=output.slice(0,node.start)+code+output.slice(node.end)
  return output
}
