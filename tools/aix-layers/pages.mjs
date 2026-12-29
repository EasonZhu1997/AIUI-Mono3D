import {bundleModules,parseJS} from '../bundle.mjs'
import assert from 'node:assert/strict'
import {parse} from '../vendor/acorn/acorn.mjs'
import {gymInkEngine} from '../gym-bundle.mjs'
import {clientPins} from './catalog.mjs'
import {cacheOnly} from './offline.mjs'

const text={
  zh:['↑/↓ 动作 · ←/→ 转向','加载动作中','动作不可用 · R 返回内置动作'],
  en:['↑/↓ Action · ←/→ Turn','Loading action','Unavailable · R for built-in action'],
  ja:['↑/↓ 動作 · ←/→ 回転','読み込み中','利用できません · R で初期動作へ'],
  fr:['↑/↓ Action · ←/→ Tourner','Chargement','Indisponible · R pour revenir']
}

export function usesNetwork(base){
  if(base===undefined)return false
  if(typeof base!=='string'||!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/actions$/.test(base)||!new URL(base).port)
    throw Error('Expected an explicit local http://127.0.0.1:<port>/actions URL')
  return true
}

export function bankSource(network=true){
  return bundleModules(['lib/asset-io.js','lib/assets.js','tools/aix-layers/source.js',
    'tools/aix-layers/poses.js','tools/aix-layers/runtime.js'],[],network?{}:{load:cacheOnly})
}

export function gymSources(network){
  const modules=[]
  const offline=gymInkEngine(file=>modules.push(file))
  const source='tools/aix-layers/source.js'
  const layered=network?bundleModules([...modules,source]):
    gymInkEngine(undefined,{storage:true})+'\n'+
      bundleModules([source],['lib/asset-io.js#openAssetStore'],{load:cacheOnly})
  return {offline,layered}
}

export function bankLoader(defer,network){
  return defer?deferredBank:
    'const loadBank=(()=>{\n'+bankSource(network)+'\nreturn ()=>({actionBank})\n})()'
}
export const bankPath='lib/actions.js'
export const deferredBank="const loadBank=()=>import('../../"+bankPath+"')"

// CLI 1.0.0 rewrites .js files even without -O. Emit a stable spelling
// of this one module up front so its manifest pin and verifyAix compare
// exact bytes. Never apply this to page templates or to third-party code.
const moduleBytes=new Map()
export function bankModule(network=true){
  if(moduleBytes.has(network))return Buffer.from(moduleBytes.get(network))
  const source=bankSource(network)+'\nexport {actionBank}'
  const tokens=[],products=new Map()
  const options={ecmaVersion:'latest',sourceType:'module'}
  function normalize(node,record=false){
    if(!node||typeof node!=='object'||node instanceof RegExp)return node
    const {start,end}=node
    delete node.start
    delete node.end
    for(const key in node)node[key]=normalize(node[key],record)
    if(node.type==='BinaryExpression'&&node.operator==='*'&&
        [node.left,node.right].every(n=>n.type==='Literal'&&Number.isSafeInteger(n.value))){
      const value=node.left.value*node.right.value
      assert(Number.isSafeInteger(value))
      if(record)products.set(start,{end,text:String(value)})
      return {type:'Literal',value,raw:String(value)}
    }
    return Array.isArray(node)?node:{...node}
  }
  const expected=normalize(parse(source,{...options,onToken:tokens}),true)
  let code='',end=0
  for(const token of tokens){
    if(token.start<end||token.type.label==='eof')continue
    const fold=products.get(token.start),gap=source.slice(end,token.start)
    const body=fold?.text??source.slice(token.start,token.end)
    if(code&&gap)code+=gap.includes('\n')?'\n':/^[{[(]/.test(body)||/[\]}]$/.test(code)?'':' '
    code+=body
    end=fold?.end??token.end
  }
  assert.deepEqual(normalize(parse(code,options)),expected,'Bank normalization changed the AST')
  moduleBytes.set(network,Buffer.from(code))
  return Buffer.from(code)
}

// Adapt *only* fresh outputs of the official project builders. Fail at
// build time if a page contract changes, including duplicate matches.
export function layeredPage(source,manifest,lang,options){
  function edit(needle,replacement){
    const at=source.indexOf(needle)
    if(at<0||at!==source.lastIndexOf(needle))throw Error('Expected one Ink anchor: '+needle.slice(0,72))
    source=source.slice(0,at)+replacement+source.slice(at+needle.length)
  }
  const before=(needle,addition)=>edit(needle,addition+needle)
  const after=(needle,addition)=>edit(needle,needle+addition)
  const {browserCache,...settings}=options
  const network=usesNetwork(settings.base)
  let setup='const motionOptions={wx,...'+JSON.stringify(settings)+'}\n'
  if(browserCache){
    setup+='motionOptions.hostCache=(()=>{\n'+bundleModules(['tools/aix-layers/ink-cache.js'])+'\nreturn inkCache()\n})()\n'
    after('export default {\n','  onMessage(e){motionOptions.hostCache.receive(this,e)},\n')
    after('  onUnload(){','motionOptions.hostCache.dispose();')
  }
  if(manifest.kind==='gym'){
    const {offline,layered}=gymSources(network)
    edit(offline,layered)
    edit("import motion from '../../assets/motion.wasm'\n",'')
    edit('const assets={songfeng,original,boxing,taichi,motion}',setup+'const assets={songfeng,original,boxing,taichi}')
    before('this.gym=createGym(ctx,','this.actions=actionSource(motionOptions)\n      ')
    after('this.gym=createGym(ctx,{meta:catalog,','assets:this.actions.assets,')
    after('this.gym?.hide()',';this.actions?.pressure()?.catch(()=>{})')
    after('this.gym?.dispose()',';this.actions?.dispose()?.catch(()=>{});this.actions=null')
    before('  onHide(){','  onMemoryWarning(){this.gym?.pressure();this.actions?.pressure()?.catch(()=>{})},\n')
    if(options.trace)before("    const mode=s.view==='unavailable'",
      "    if(!s.loading&&(s.sport>0||s.error))traceAction(s.error?'failed':'ready',{...this.gym.report().assets,...this.actions.stats(),current:s.sport},this.actions.usage)\n")
  }else{
    const [hint,loading,error]=text[lang]
    const engine=bankLoader(!!manifest.runtime,network)
    before('export default {',setup+'const motionPins='+JSON.stringify(clientPins(manifest))+'\n'+
      'const motionUi='+JSON.stringify({hint,loading,error})+'\n'+
      engine+'\n'+bundleModules(['tools/aix-layers/controls.js'])+'\n')
    const attach=apply=>'this.actions=actionControls(this,(result.instance||result).exports,motionPins,motionOptions,i=>{'+apply+'},motionUi,loadBank)\n      '
    edit('hint:ui.hint','hint:motionUi.hint')
    // A layered page starts on a local action, not the eight-motion
    // playlist. It must neither consume nor publish that playlist's cursor.
    if(manifest.kind!=='taichi')edit('createPlaybackCheckpoint(wx,','createPlaybackCheckpoint(null,')
    if(manifest.profile==='timed'){
      edit('this.loop.play(motions360.map((_,id)=>({id,durationMs:6000})),{startMs:saved?.elapsedMs})',
        attach('this.loop.play(i)')+'this.loop.play(0)')
      // Only the timed page has a checkpoint and a visible-interval token.
      // Read and invoke the host cancellation before handing off a plain key.
      edit('const e={code:event.code,preventDefault:()=>event.preventDefault?.()}',
        'const e={code:event.code}')
      before("    if(e.code==='KeyP')",`    if(this.actions&&(e.code==='ArrowUp'||e.code==='ArrowDown'||e.code==='KeyR')){
      const owner=this.actions,cancel=event.preventDefault
      if(!current()||owner!==this.actions)return
      if(cancel!=null)current.call.call(cancel,event)
      if(!current()||owner!==this.actions)return
      this.intent={}
      owner.key(e)
      return
    }
`)
    }else if(manifest.kind==='taichi'){
      edit('if(!this.paused)this.time=(this.time+Math.max(0,elapsed-this.previous))%taichiSeconds',
        'const clip=motionPins.clips[this.form]\n        if(!this.paused)this.phase+=Math.max(0,elapsed-this.previous)\n'+
        '        this.time=(clip.start+Math.floor(this.phase*taichiFPS+1e-7)%clip.frames)/taichiFPS')
      edit('hint:this.paused?ui.paused:ui.hint','hint:this.paused?ui.paused:motionUi.hint')
      before('if(!this.hidden)this.loop.show()','this.phase=this.form=0\n      '+
        attach('this.form=i;this.phase=0;this.loop.invalidate()'))
      edit("}else if(code==='ArrowUp'||code==='ArrowDown'){\n      const delta=code==='ArrowUp'?-1:1\n"+
        "      this.time=formStarts[(formAt(this.time)+delta+formStarts.length)%formStarts.length]\n    }else if(code==='KeyR'){",
        "}else if(code==='ArrowUp'||code==='ArrowDown')return this.actions.key(event)\n    else if(code==='KeyR'){\n      this.actions.key(event)")
    }else{
      edit('if(elapsed-this.start>=6){this.start=elapsed;this.mode=(this.mode+1)%8}','')
      before('if(!this.hidden)this.resume()',attach(
        'this.start=this.previous;this.mode=i;this.actor.invalidate();this.loop.invalidate()'))
      before("    if(code==='KeyP')",'    if(this.actions?.key(event))return\n')
    }
    if(manifest.kind==='taichi')before('  onHide(){','  onMemoryWarning(){this.actions?.pressure();this.loop?.pressure?.();this.actor?.pressure?.()},\n')
    else after('  onMemoryWarning(){','this.actions?.pressure();')
    after('  onHide(){','this.actions?.pressure();')
    after('  onUnload(){','this.actions?.dispose();this.actions=null;')
  }
  const script=source.match(/<script setup>([\s\S]*?)<\/script>/)
  if(!script)throw Error('Missing Ink setup')
  parseJS(script[1],manifest.profile+'.ink')
  return source
}
