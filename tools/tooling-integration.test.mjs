import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync,readdirSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {fileURLToPath} from 'node:url'
import {checkPage,inspectPage} from '../skills/aiui-mono3d/scripts/check-page.mjs'
import {parseJS} from './bundle.mjs'
import {Clock,plane} from './playback-fixtures.mjs'

const root=new URL('../',import.meta.url)
const skill='skills/aiui-mono3d/'
const read=file=>readFileSync(new URL(file,root),'utf8')
const pkg=JSON.parse(read('package.json'))
const samples=skill+'references/pages.md'

test('page: canvas markup in help text and quoted attributes is not a drawing surface',()=>{
  const fake='<canvas id="example" width="480" height="352"></canvas>'
  const real='<canvas id="active" width="960" height="704"></canvas>'
  for(const text of ["<div title='"+fake+"'></div>",'<title>'+fake+'</title>',
    '<TEXTAREA aria-label="x > 0">'+fake+'</TEXTAREA>','<style>/*'+fake+'*/</style>',
    '<script type="text/plain">'+fake+'</script>']){
    assert.throws(()=>inspectPage(text,'html'),/No matching/)
    assert.equal(inspectPage(text+real,'html').id,'active')
  }
  assert.equal(inspectPage('<textarea/>'+real,'ink').scale,2)
  assert.throws(()=>inspectPage('<!-- '+fake,'html'),/No matching/)
  assert.throws(()=>inspectPage('<script>'+fake,'html'),/No matching/)
})

test('page: read literal canvas dimensions without evaluating the application',()=>{
  const page='<!-- <canvas> --><script>throw Error("<canvas>")</script>'+
    '<canvas width="480" id="stage" height="352" data-label="x > y"/>'+
    '<canvas id="aux" width="960" height="704"/>'
  assert.throws(()=>inspectPage(page,'html'),/Ambiguous/)
  assert.equal(inspectPage(page,'ink','stage').scale,1)
  assert.equal(inspectPage(page,'html','aux').scale,2)
  assert.equal(inspectPage('<canvas width="{{w}}"></canvas>','html').scale,null)
  assert.throws(()=>inspectPage(page,'ink','missing'),/No matching/)
  assert.throws(()=>inspectPage('<canvas id="x" id="y"/>','ink'),/Duplicate/)
  assert.throws(()=>inspectPage('<canvas width="480"/>','ink'),/literal canvas id/)
  assert.throws(()=>inspectPage('<canvas width="0">','html'),/Invalid/)
  for(const file of ['tools/starters/static.ink.in','tools/starters/cube.ink.in',
    'examples/characters/misa-gym/index.ink.in',skill+'assets/index.ink.in',skill+'assets/preview.html.in'])
    assert.equal(checkPage(fileURLToPath(new URL(file,root)),'stage').scale,1,file)
  assert.equal(checkPage(fileURLToPath(new URL('examples/characters/misa-gym/viewer.html.in',root)),'stage').scale,2)
})

// Only the checked-in code fences run here. Resolve real imports for each
// example, including the two documented locations of the copied runner.
async function example(name,wx){
  const code=read(samples).split('## '+name+'\n\n')[1]?.split('```js\n')[1]?.split('\n```')[0]
  assert.ok(code&&code.split('\n').length<=50,name)
  const {body}=parseJS(code,samples+'#'+name)
  const {declaration}=body.pop(),scope={}
  for(const node of body){
    assert.equal(node.type,'ImportDeclaration')
    const source=node.source.value
    const path=['./mono3d-runner.js','../../lib/mono3d-runner.js'].includes(source)?
      skill+'assets/mono3d-runner.js':source
    const api=path==='wx'?{default:wx}:await import(path.startsWith('aiui-mono3d/')?path:new URL(path,root))
    for(const spec of node.specifiers){
      const key=spec.imported?.name??'default'
      assert.ok(api[key],source+' → '+key)
      scope[spec.local.name]=api[key]
    }
  }
  return runInNewContext('('+code.slice(declaration.start,declaration.end)+')',scope)
}

test('page: shared Canvas contributes one pose and Ink owns one submission',async()=>{
  let clears=0,submits=0,paths=0
  const ctx={clearRect(){clears++},flush(){submits++},beginPath(){paths++}}
  for(const op of ['moveTo','lineTo','arc','stroke','fill','save','restore'])
    ctx[op]=(...args)=>assert.ok(args.every(Number.isFinite))
  const draw=(await example('Static'))(ctx)
  draw()
  assert.ok(paths>0)
  assert.deepEqual([clears,submits],[0,0])
  const app=await example('Ink',{createCanvasContext(id){assert.equal(id,'stage');return ctx}})
  app.onShow();app.onHide();app.onReady()
  assert.equal(submits,0)
  app.onShow();app.onUnload();app.onShow();app.onReady()
  assert.deepEqual([clears,submits],[1,1])
})

test('page: a shared clock and the documented API boundaries stay available',async()=>{
  const core=await import('aiui-mono3d'),scene=await import('aiui-mono3d/scene')
  const stage=await import('aiui-mono3d/stage')
  for(const key of ['defineScene','createMono3DPlayer']){
    assert.equal(typeof scene[key],'function')
    assert.equal(core[key],scene[key])
  }
  for(const key of ['SceneCamera','GazeController','AssetLoader'])assert.equal(typeof core[key],'function')
  const {trainingStage}=await import('../examples/stage-lab/training.js')
  assert.throws(()=>scene.defineScene(trainingStage),/Invalid scene/)
  assert.equal(stage.defineStage(trainingStage).layers.length,2)
  const ctx=plane(),host=new Clock()
  const mountGym=await example('Gym'),mountStage=await example('Stage')
  const invalid={meta:{cast:[],tracks:[]},read:assert.fail,host}
  assert.throws(()=>mountGym(ctx,invalid),/Gym catalog/)
  assert.throws(()=>mountStage(ctx,invalid),/Stage catalog/)
  assert.equal(host.timer,null)
  assert.equal(ctx.flushes,0)
})

test('templates: the copied Cube shares the host draw loop and releases late setup',async()=>{
  const cube=await example('Cube'),ctx=plane()
  const bytes=readFileSync(new URL('assets/mono3d.wasm',root))
  const pending=cube(ctx,bytes)
  pending.show();pending.dispose()
  await pending.ready
  pending.draw(0)
  assert.ok(ctx.bytes.every(x=>x===255))
  const layer=cube(ctx,bytes,'simulate')
  await layer.ready
  layer.show()
  layer.draw(0)
  const first=ctx.bytes.slice()
  assert.ok(first.some(x=>x!==255))
  assert.ok(layer.simulate([0,0.05,0,1]))
  layer.draw(0)
  assert.notDeepEqual(ctx.bytes,first)
  const turned=ctx.bytes.slice()
  layer.setPaused(true);layer.draw(100)
  layer.hide();layer.draw(200);layer.dispose()
  assert.deepEqual(ctx.bytes,turned)
  assert.equal(ctx.flushes,0)
})

test('templates: Gym hotspot, training and menu use matching public assets and release clocks',async()=>{
  const {gymAssets}=await import('aiui-mono3d/misa-gym/build')
  const {meta,files}=gymAssets()
  const coach=await example('Gym'),stage=await example('Stage')
  for(const menu of [null,false,true]){
    const host=new Clock(),ctx=plane(),mount=menu===null?coach:stage
    const player=mount(ctx,{meta,read:id=>files[id],host,menu,mode:'simulate'})
    try{
      await player.show()
      host.advance(0)
      assert.ok(ctx.flushes>0)
      if(menu===null){
        assert.ok(player.dispatch('tap',{x:240,y:176}))
        assert.ok(player.stats().paused)
        player.setPaused(false)
      }else{
        assert.equal(player.stats().layers.length,menu?1:2)
        if(menu)assert.ok(player.dispatch('tap',{x:280,y:176}))
      }
      await player.hide()
      assert.equal(host.timer,null)
      assert.equal(host.raf,null)
    }finally{await player.dispose()}
  }
})

function markdown(path){
  const text=read(path)
  assert.equal((text.match(/^```/gm)??[]).length%2,0,path)
  for(const [,href] of text.matchAll(/\]\(([^)]+)\)/g)){
    if(/^[a-z]+:/i.test(href))continue
    const target=new URL(href,new URL(path,root)),id=target.hash.slice(1)
    target.hash=''
    assert.ok(existsSync(target),path+' → '+href)
    if(id)assert.ok(read(target).split('\n').some(line=>line.toLowerCase()==='## '+id),path+' → '+href)
  }
  for(const [,cmd] of text.matchAll(/npm run ([\w:-]+)/g))assert.ok(pkg.scripts[cmd],cmd)
  for(const [,tool] of text.matchAll(/node "?((?:tools|skills|<skill>)\/[\w/-]+\.mjs)/g))
    assert.ok(existsSync(new URL(tool.replace('<skill>/',skill),root)),path+' → '+tool)
  return text
}

test('guides: localized entry points distinguish a pinned install from a source checkout',()=>{
  // A source ZIP has no Git tags, installed package, shell helpers or AIX CLI.
  let release
  for(const lang of ['zh','en','ja','fr']){
    const suffix=lang==='zh'?'':'.'+lang
    const readme=read('README'+suffix+'.md'),guide=read('docs/INTEGRATION'+suffix+'.md')
    const pinned=readme.match(/github\.com\/EasonZhu1997\/AIUI-Mono3D\/tree\/(v\d+\.\d+\.\d+)\/skills\/aiui-mono3d\)/)
    assert.ok(pinned,lang+' → tagged skill')
    release??=pinned[1]
    assert.equal(pinned[1],release,lang)
    assert.ok(readme.includes('npx skills add EasonZhu1997/AIUI-Mono3D --skill aiui-mono3d'),lang)
    assert.ok(readme.includes('$skill-installer'),lang)
    for(const link of [skill+'SKILL'+suffix+'.md','docs/INTEGRATION'+suffix+'.md'])
      assert.ok(readme.includes(']('+link+')'),lang+' → '+link)
    assert.ok(guide.includes(release)&&guide.includes('](../examples/debug-panel/README.md)'),lang)
    assert.deepEqual(guide.split('```sh\n')[1]?.split('\n```')[0].split('\n'),[
      'node tools/create-starters.mjs ./native '+lang+' --projects --renderer=auto',
      'node tools/check-starter-projects.mjs ./native/projects'
    ],lang)
    assert.ok(guide.includes('](NATIVE-INK'+suffix+'.md)'))
    assert.deepEqual(guide.split('```sh\n')[2]?.split('\n```')[0].split('\n'),[
      'node tools/create-starters.mjs ./starters '+lang+' --projects',
      'node tools/check-starter-projects.mjs ./starters/projects',
      'node '+skill+'scripts/check-page.mjs ./starters/projects/cube/pages/index/index.ink stage'
    ],lang)
  }
})

test('guides: four entry points, engine notes and commands follow one discoverable skill',()=>{
  const names=readdirSync(new URL(skill,root)).filter(file=>/^SKILL.*\.md$/i.test(file))
  const discovery=names.filter(file=>read(skill+file).startsWith('---\n'))
  assert.deepEqual(discovery,['SKILL.md'])
  assert.match(read(skill+'SKILL.md'),/^---\nname: aiui-mono3d\ndescription: .+\n/)
  markdown(samples)
  const entries=['docs/INTEGRATION',skill+'SKILL',skill+'references/engine']
  const locales=['zh','en','ja','fr']
  for(const lang of locales){
    const suffix=lang==='zh'?'':'.'+lang
    const [doc,quick,guide]=entries.map(base=>{
      const path=base+suffix+'.md',text=markdown(path)
      for(const other of locales.filter(x=>x!==lang)){
        const peer=base.split('/').at(-1)+(other==='zh'?'':'.'+other)+'.md'
        assert.ok(text.includes(']('+peer+')'),path+' → '+peer)
      }
      return text
    })
    const release=read('docs/RELEASE'+suffix+'.md')
    assert.ok(release.includes('](INTEGRATION'+suffix+'.md)'),lang+' → Integration')
    assert.ok(release.includes('/aiui-mono3d/SKILL'+suffix+'.md)'),lang+' → Skill')
    assert.ok(doc.includes('0.x')&&doc.includes('SKILL'+suffix+'.md')&&doc.includes('RELEASE'+suffix+'.md'))
    assert.ok(quick.includes('references/engine'+suffix+'.md')&&guide.includes('INTEGRATION'+suffix+'.md'))
    for(const page of ['static','ink','cube','gym','stage']){
      for(const text of [doc,quick,guide])assert.ok(text.includes('pages.md#'+page),lang+' → '+page)
    }
    for(const key of ['defineScene','createMono3DPlayer','defineStage','createStage','createGym',
      'AssetLoader','SceneCamera','GazeController','3DoF','agent.json','app.json','COMPATIBILITY.md','HOST-COMPATIBILITY.md'])
      assert.ok(doc.includes(key),lang+' → '+key)
    for(const key of ['FramePacer','createTubes','tubeOrbit','Headset','bindCube','createGym','GazeController'])
      assert.ok(guide.includes(key),lang+' → '+key)
    for(const text of [doc,quick]){
      assert.ok(text.includes(' '+lang+' --projects'),lang)
      assert.ok(text.includes('node tools/check-starter-projects.mjs'),lang)
    }
    assert.ok(quick.includes('createRunner')&&quick.includes('scripts/check-page.mjs'))
    assert.doesNotMatch(quick,/--lang (en|ja)\b/)
  }
})
