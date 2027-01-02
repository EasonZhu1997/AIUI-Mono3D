import test from 'node:test'
import assert from 'node:assert/strict'
import {misaLight} from '../lib/misa-light.js'
import {nativeLighting} from '../lib/native-light.js'

const effects=list=>list.map(({effect})=>effect)
function props({wxss}){
  assert.match(wxss,/^:root\{(-ink-scene-light-[a-z-]+:[^;{}]+;){8}\}$/)
  const p=Object.fromEntries(wxss.slice(6,-2).split(';').map(s=>s.slice('-ink-scene-light-'.length).split(':')))
  assert.equal(Object.keys(p).length,8)
  for(const light of ['ambient','directional','hemisphere']){
    const intensity=Number(p[light+'-intensity'])
    assert(intensity>=0&&intensity<=16)
  }
  return p
}

test('original is the neutral native preset, separate from pixel-exact Misa shading',()=>{
  const result=nativeLighting(),p=props(result)
  assert.equal(result.mode,0)
  assert.equal(p.direction,'-0.47 0.52 0.7')
  assert.equal(p['ambient-intensity'],'0.44')
  assert.equal(p['directional-intensity'],'1.07')
  assert.equal(p['hemisphere-intensity'],'0')
  assert.deepEqual(result.fallback,[])
  assert.deepEqual(effects(result.approximations),['shading'])
  for(const scene of ['eye','360','gym','taichi','geometry','model','glb'])
    assert.equal(nativeLighting({scene,light:'original'}).wxss,result.wxss)
})

test('dual, key, fill, mirrored and custom directions use the single directional slot',()=>{
  const at=light=>props(nativeLighting({light}))
  assert.equal(at('dual').direction,'0.791 0.512 0.335')
  assert.equal(at('key,left').direction,'-0.791 0.512 0.335')
  assert.equal(at('dual,left').direction,at('key,left').direction)
  assert.equal(at('key')['hemisphere-intensity'],'0')
  assert.equal(at('dual')['hemisphere-intensity'],'0.32')
  assert.notEqual(at('fill').direction,at('fill,left').direction)
  assert.deepEqual(at('key,fill'),at('dual'))
  assert.equal(props(nativeLighting({direction:[3,4,0]})).direction,'0.6 0.8 0')
})

test('enhanced exposes approximation and both required Wasm effects including palette bounds',()=>{
  const result=nativeLighting({light:'enhanced'})
  assert.equal(result.mode,misaLight('key,fill,outline=160,contact'))
  assert.equal(result.wxss,nativeLighting({light:'dual'}).wxss)
  assert.deepEqual(effects(result.approximations),['shading','fill'])
  assert.deepEqual(effects(result.fallback),['outline','contact'])
  assert(result.fallback.every(x=>x.reason.includes('R2')))
  for(const level of [1,255]){
    const {fallback,mode}=nativeLighting({light:'outline='+level})
    assert.equal(mode,level)
    assert.deepEqual(effects(fallback),['outline'])
    assert(fallback[0].reason.includes('palette '+level))
  }
  assert.deepEqual(effects(nativeLighting({light:'contact'}).fallback),['contact'])
})

test('strict green covers all light colors and refuses unchecked, emissive or unlit inputs',()=>{
  const strict=materials=>nativeLighting({light:'enhanced',strictGreen:true,materials})
  const clean=strict([{}, {emissiveFactor:[0,1,0]}]),p=props(clean)
  assert.equal(clean.blocked,false)
  assert.deepEqual(effects(clean.fallback),['outline','contact'])
  for(const name of ['ambient','directional','sky','ground'])assert.match(p[name+'-color'],/^#00[0-9a-f]{2}00$/)
  assert.equal(strict().blocked,true)
  assert.equal(strict([]).blocked,false)
  const materials=[{emissiveFactor:[.1,1,0]},{emissiveFactor:[0,0,.2]},
    {emissiveTexture:{index:0}},{extensions:{KHR_materials_unlit:{}}}]
  const original=structuredClone(materials),result=strict(materials)
  assert.equal(result.blocked,true)
  assert.deepEqual(effects(result.fallback),['emissive','emissive','emissive','unlit','outline','contact'])
  const normal=nativeLighting({scene:'model',materials})
  assert.equal(normal.blocked,false)
  assert.deepEqual(effects(normal.approximations),['emissive','emissive','emissive','unlit'])
  assert.deepEqual(materials,original)
})

test('invalid settings and malformed glTF or direction data fail before WXSS emission',()=>{
  for(const light of ['','left','dual,key','outline=0','outline=256','contact,contact','original;}',true,0,null])
    assert.throws(()=>nativeLighting({light}))
  for(const options of [null,[],false,{scene:'bad'},{strictGreen:1},{materials:{}},{materials:[null]},
    {light:'key,left',direction:[0,1,0]}])assert.throws(()=>nativeLighting(options))
  for(const direction of [[0,0,0],[0,1,NaN],[1,Infinity,1],[1,,2],[1,2],'1 2 3',[1,2,'3;}']])
    assert.throws(()=>nativeLighting({direction}),RangeError)
  for(const m of [{emissiveFactor:[0,1]},{emissiveFactor:[-1,1,0]},{emissiveTexture:{index:-1}},{extensions:null}])
    assert.throws(()=>nativeLighting({materials:[m]}))
})

test('all valid V1 combinations preserve the mode and identify every omitted effect',()=>{
  for(const key of ['','key','fill','dual','key,left','fill,left','dual,left']){
    for(let level=0;level<=255;level++)for(const contact of [false,true]){
      const light=[key,level&&'outline='+level,contact&&'contact'].filter(Boolean).join(',')||'original'
      const {mode,blocked,fallback}=nativeLighting({light})
      assert.equal(mode,misaLight(light))
      assert.equal(blocked,false)
      assert.deepEqual(effects(fallback),[level&&'outline',contact&&'contact'].filter(Boolean))
    }
  }
})
