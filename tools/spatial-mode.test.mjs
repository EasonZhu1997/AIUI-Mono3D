import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {locales,projectFiles,spacePage} from '../examples/spatial-mode/build.mjs'

test('spatial example builds offline for every locale within the Ink page limit',()=>{
  for(const lang of Object.keys(locales)){
    const files=projectFiles(lang,'develop.rokid.agent.test')
    assert.deepEqual(Object.keys(files).sort(),['LICENSE','agent.json','app.json','assets/mono3d.wasm','pages/index/index.ink'])
    assert(Buffer.byteLength(files['pages/index/index.ink'])<128*1024)
    assert(Buffer.from(files['assets/mono3d.wasm']).equals(readFileSync(new URL('../assets/mono3d.wasm',import.meta.url))))
    // Reproducible apart from the generated agent id.
    assert.equal(spacePage(lang),spacePage(lang))
  }
})

test('the page keeps the 0.20 floor and only touches 0.22 APIs behind probes',()=>{
  const files=projectFiles('en','develop.rokid.agent.test')
  assert.equal(JSON.parse(files['app.json']).engine,'>=0.20.0')
  const page=files['pages/index/index.ink']
  assert.match(page,/onRingEvent\(event\)/)
  // navigator.xr is read only inside guard() in spaceSupport and createSpaceSession.
  assert.match(page,/await spaceSupport\(\)/)
  assert(!/requestSession\('/.test(page.replace(/\/\/.*$/gm,'')),'literal session requests are expected inside xr-space only')
  assert(!/import\(/.test(page))
  assert.deepEqual([...page.matchAll(/^import .* from '([^']+)'/gm)].map(m=>m[1]).sort(),['../../assets/mono3d.wasm','wx'])
})

test('nothing starts a spatial session by itself',()=>{
  const page=projectFiles('zh','x')['pages/index/index.ink']
  // The only caller of enter() is the enterSpace handler.
  assert.equal([...page.matchAll(/\.enter\(\)/g)].length,2) // space.enter + holdCamera.enter
  assert.match(page,/async enterSpace\(\)\{[\s\S]*?await this\.space\.enter\(\)/)
})

test('query options are read in the Page hook onLoad, not the Widget hook onCreate',()=>{
  const page=projectFiles('zh','x')['pages/index/index.ink']
  assert.match(page,/onLoad\(options\)\{/)
  assert(!/\bonCreate\(/.test(page.replace(/\/\/.*$/gm,'')))
})

test('build-time defaults for device tests are validated and empty by default',()=>{
  assert.match(spacePage('zh'),/const defaults=\{\}/)
  const page=spacePage('zh',{probe:1,view:'head',anim:0,hold:0,fps:15})
  assert.match(page,/const defaults=\{"probe":"1","view":"head","anim":"0","hold":"0","fps":"15"\}/)
  for(const bad of [{fps:'abc'},{fps:'150'},{view:'space'},{unknown:1},{hold:2}])
    assert.throws(()=>spacePage('zh',bad),RangeError,JSON.stringify(bad))
  assert.equal(projectFiles('en','x',{probe:1},'H1')['agent.json'].includes('Mono3D Space EN H1'),true)
})

test('a still head view holds the frame by matrix identity and anything else redraws',()=>{
  const page=spacePage('en').replace(/\/\/.*$/gm,'')
  // The hold needs the same matrix array, the same sensor state and the same animation time.
  assert.match(page,/shown\.matrix===camera&&shown\.state===state&&shown\.t===this\.t/)
  assert.match(page,/this\.hold&&!this\.anim&&shown/)
  // Every change of view, spin, session or visibility drops the remembered frame.
  assert.equal([...page.matchAll(/this\.shown=null/g)].length>=5,true)
})
