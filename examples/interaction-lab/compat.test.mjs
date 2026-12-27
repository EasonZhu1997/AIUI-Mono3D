import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {interactionLab} from './page.js'
import {templateDeck,templates} from './templates.js'
import {cubeFaces} from '../cube-lab/scene.js'

// Only the DOM wiring is under test. No browser globals, renderer or clocks.
test('switching templates with appendChild and no replaceChildren keeps the original controls',async()=>{
  const elements={},actions=[]
  function element(){
    return {children:[],style:{},classList:{toggle(){},remove(){}},parentElement:{},
      set textContent(text){this.children.length=0;this.text=text},
      get textContent(){return this.text},
      appendChild(child){this.children.push(child)},
      setAttribute(key,value){this[key]=value}}
  }
  const tabs=Object.keys(templates).map(value=>({value,lastChild:{textContent:value},...element()}))
  const canvas={getContext:()=>({clearRect(){}})}
  const document={querySelector:()=>canvas,querySelectorAll:()=>tabs,addEventListener(){},
    getElementById:id=>elements[id]??=element(),createElement:element}
  const openTemplate=async name=>({show(){},dispose(){},setPointing(){},
    dispatch(type,id){actions.push([name,type,id])}})
  const mount=runInNewContext('const templateDeck='+templateDeck+'; ('+interactionLab+')',
    {document,window:{addEventListener(){}},templates,cubeFaces,openTemplate})
  await mount()
  const {choices,targets}=elements
  const labels=node=>node.children.map(b=>b.textContent)
  const coach=tabs[0].onclick
  assert.deepEqual(labels(choices),['慢跑','跳绳','拳击'])
  choices.children[1].onclick()
  assert.deepEqual(actions.pop(),['coach','key','ArrowUp'])
  await tabs[1].onclick()
  assert.deepEqual(labels(choices),['正面 +Z','背面 -Z','右面 +X','左面 -X','顶面 +Y','底面 -Y'])
  await tabs[2].onclick()
  assert.deepEqual(labels(choices),[])
  assert.deepEqual(labels(targets),['慢跑','拳击'])
  targets.children[1].onclick()
  assert.equal(actions.at(-1)[1],'tap')
  await coach()
  assert.equal(elements.choices,choices)
  assert.equal(elements.targets,targets)
  assert.equal(tabs[0].onclick,coach)
  assert.deepEqual(labels(choices),['慢跑','跳绳','拳击'])
  assert.deepEqual(labels(targets),[])
})

test('without Object.hasOwn only own template names can take the canvas',async()=>{
  // Mask the feature in a fresh realm, leaving the host and other tests alone.
  const make=runInNewContext('Object.hasOwn=undefined; ('+templateDeck+')',
    {templates,openTemplate:async()=>({show(){},dispose(){}})})
  const deck=make({clearRect(){}},{})
  assert.equal(await deck.select('coach'),true)
  const player=deck.player
  await assert.rejects(deck.select('constructor'),{name:'RangeError',message:'Unknown template'})
  assert.equal(deck.player,player)
  await deck.dispose()
})
