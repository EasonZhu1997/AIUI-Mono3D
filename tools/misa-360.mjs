// Create an isolated single-character project. No developer credentials or network required.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {bundleModules,fitInkPage} from './bundle.mjs'
import {parse} from './vendor/acorn/acorn.mjs'
import {instrumentEye} from './rg-trace/eye-probe.mjs'
import {misaLight} from '../lib/misa-light.js'
const eye=process.argv[2]==='--eye-v3'
const demoArgs=process.argv.slice(eye?3:2)
if(await (await import('./demo-route.mjs')).routeDemo(eye?'eye':'360',demoArgs))process.exit(0)
const title=eye?'Misa eye-v3':'Misa 360'
const [target,lang='zh',profile='stock',...extra]=demoArgs
const buffered=profile==='buffered'
const timed=eye&&['timed','adaptive','performance'].includes(profile)
const direct=timed||eye&&['r2','r2-zoom','b'].includes(profile)
const trace=direct&&extra.includes('--trace')
const smooth=extra.includes('--smooth-turn')
const fullRows=extra.includes('--no-half-rows')
const half=smooth&&!fullRows
const spanLight=extra.includes('--span-light')
if(spanLight&&!half)throw RangeError('--span-light requires --smooth-turn with automatic half rows')
if(fullRows&&!smooth)throw RangeError('--no-half-rows requires --smooth-turn')
if(smooth){
  if(!eye||profile!=='r2')throw RangeError('--smooth-turn requires eye-v3 r2')
  if(extra.some(a=>a.startsWith('--duty-limit=')))throw RangeError('--smooth-turn excludes duty limiting')
  if(extra.filter(a=>a.startsWith('--turn-hz=')).length>1)throw RangeError('Specify one turn cap')
}
const thresholds=extra.filter(a=>a.startsWith('--turn-threshold-ms='))
const threshold=thresholds.length?Number(thresholds[0].split('=')[1]):26
if(thresholds.length&&(!half||thresholds.length>1||
    !/^--turn-threshold-ms=[0-9]+(\.[0-9]+)?$/.test(thresholds[0])||!Number.isFinite(threshold)||threshold<=0))
  throw RangeError('--turn-threshold-ms requires a positive value and automatic half rows')
const turnKernel=smooth||eye&&['timed','r2'].includes(profile)&&extra.includes('--turn-kernel')
const stockKernel=extra.includes('--stock-kernel')
const lights=extra.filter(a=>a.startsWith('--light='))
if(lights.length&&(lights.length!==1||!eye||profile!=='r2'))throw RangeError('--light requires eye-v3 r2')
const light=lights.length?misaLight(lights[0].slice(8)):0
if(stockKernel&&light)throw RangeError('--stock-kernel excludes enhanced lighting')
if(stockKernel&&(!eye||profile!=='r2'||turnKernel))
  throw RangeError('--stock-kernel requires eye-v3 r2 without --smooth-turn or --turn-kernel')
// Optional timed-page readout step in whole degrees. 1 is the unchanged default.
const stepFlag=extra.find(a=>a.startsWith('--angle-step='))
const angleStep=stepFlag===undefined?1:Number(stepFlag.slice(13))
if(timed&&!(Number.isInteger(angleStep)&&angleStep>=1&&angleStep<=90&&360%angleStep===0))
  throw RangeError('--angle-step must divide 360 and be at most 90')
// Optional paint-duty ceiling for direct and timed pages. Absent means unchanged.
const dutyFlag=extra.find(a=>a.startsWith('--duty-limit='))
const dutyLimit=dutyFlag===undefined?null:Number(dutyFlag.slice(13))
if(dutyFlag!==undefined&&!(direct&&dutyLimit>=.2&&dutyLimit<=1))
  throw RangeError('--duty-limit needs a direct or timed eye-v3 profile and a value from 0.2 to 1')
// Optional turn cap (Hz) for direct and timed pages. Absent means unchanged.
const turnFlag=extra.find(a=>a.startsWith('--turn-hz='))
const turnHz=turnFlag===undefined?null:Number(turnFlag.slice(10))
if(turnFlag!==undefined&&!(direct&&Number.isInteger(turnHz)&&turnHz>=10&&turnHz<=40))
  throw RangeError('--turn-hz needs a direct or timed eye-v3 profile and an integer from 10 to 40')
const compare=profile==='r2-zoom'||profile==='b'
const translations=JSON.parse(readFileSync(new URL('../examples/characters/misa-360/ui.json',import.meta.url)))
const accepted=a=>direct&&(a==='--trace'||a.startsWith('--duty-limit=')||a.startsWith('--turn-hz='))||
  timed&&a.startsWith('--angle-step=')||turnKernel&&a==='--turn-kernel'||a==='--stock-kernel'||
  a===lights[0]||smooth&&(a==='--smooth-turn'||a==='--no-half-rows'||a==='--span-light'||a===thresholds[0])
if(!target?.trim()||!Object.hasOwn(translations,lang)||!extra.every(accepted)||new Set(extra).size!==extra.length||
    (!direct&&!buffered&&!['stock','reuse'].includes(profile)))
  throw Error('node tools/misa-360.mjs [--eye-v3] <new directory> [zh|en|ja|fr] [stock|reuse|buffered|eye-v3 only: r2|r2-zoom|b|timed|adaptive|performance] [--trace] [--light=enhanced|original|LIST r2 only] [--stock-kernel r2 only] [--smooth-turn [--span-light] [--no-half-rows | --turn-threshold-ms=N] r2 only] [--turn-kernel timed or r2 only] [--angle-step=N timed only] [--duty-limit=0.2..1] [--turn-hz=10..40]')
const read=f=>readFileSync(new URL('../'+f,import.meta.url))
const text=f=>read(f).toString('utf8').replaceAll('\r\n','\n')
const base='examples/characters/misa-360/'
const license=text('LICENSE')+'\nAIUI Canvas Boost\n'+text('vendor/canvas-boost/LICENSE')
const modules=timed?['lib/host-capabilities.js','lib/pacing.js','lib/raster-cache.js','lib/playback-metrics.js','lib/playback-power.js','lib/playback-jobs.js','lib/playback-deadlines.js','lib/playback.js','lib/rigid-blend.js',
  base+'misa.js',base+'direct.js','examples/characters/misa-eye-v3/playback.js']:direct?['lib/host-capabilities.js','lib/playback-jobs.js','lib/rg-direct.js',base+'misa.js',base+'direct.js']:
  ['lib/host-capabilities.js','lib/canvas-boost-host.js','vendor/canvas-boost/canvas-boost.js','lib/showcase.js',base+'misa.js']
const {version}=JSON.parse(read('package.json'))
if(half)modules.push('examples/characters/misa-eye-v3/half-turn.js')
if(trace){
  if(!timed)modules.push('lib/playback-metrics.js')
  modules.push('lib/playback-trace.js','lib/debug-probe.js')
}
// Only timed builds of our own JS need extra room for the 128 KiB page
// transport. Keep line breaks, template text, directives and license notices.
// Process the bundle before inserting either the license or the Ink template.
function trimNotes(source){
  let start=0,result=''
  parse(source,{sourceType:'module',ecmaVersion:'latest',onComment(block,text,from,to){
    if(block||/^\s*[!#@]|license|copyright|SPDX/i.test(text))return
    // Drop indentation only on a standalone, discarded comment line.
    const line=source.lastIndexOf('\n',from-1)+1
    if(line>=start&&/^[ \t]*$/.test(source.slice(line,from)))from=line
    result+=source.slice(start,from)
    start=to
  }})
  return result+source.slice(start)
}
const bundle=bundleModules([...modules,'lib/playback-checkpoint.js','lib/ink-gate.js'])
const src=timed?trimNotes(bundle):bundle
const duty=(dutyLimit===null?'':',dutyLimit:'+dutyLimit)+(turnHz===null?'':',turnHz:'+turnHz+(timed?'':',turning:()=>!!this.turn'))
const cadence0=profile==='performance'?'hz:40,performance:true,sustainedLoad:true,reuse:{limit:8388608,adaptive:true}':
  profile==='adaptive'?'hz:40,adaptive:true,reuse:true':'hz:44'
const cadence=cadence0+(timed?duty:'')
let page=text(timed?'examples/characters/misa-eye-v3/timed.ink.in':base+'index.ink.in').replaceAll('__TITLE__',title).replace('// ENGINE',()=> '/*\n'+license+'*/\n'+src)
  .replace('/* CADENCE */hz:44',cadence)
  .replace('/* STEP */1',String(angleStep))
  .replace('/* LOCALE */null',JSON.stringify(translations[lang]))
  .replace('/* RESUME */null',JSON.stringify((eye?'eye':'360')+'-'+(compare?'zoom':profile)+'-'+version))
  .replace('__ACTOR__',half?'HalfTurnMisa':direct?'DirectMisa':'Misa360')
  .replace('/* OPTIONS */{}',JSON.stringify({reuse:profile==='reuse',sharedUpload:buffered}))
  .replace('__LOOP__',direct?'createDirectShowcase':'createShowcase')
  .replace('__TURN__',String(!compare)).replace('__ZOOM__',compare?'1.025':'.95')
  .replace('__BUFFERED__',String(buffered)+(timed?'':duty))
if(half){
  const paint='this.actor.paint(screen,m,elapsed-this.start,this.yaw*Math.PI/180,0,.95)'
  const actor='new HalfTurnMisa((result.instance||result).exports)'
  if(!page.includes(paint)||!page.includes(actor))throw Error('Missing half-row page hook')
  page=page.replace(actor,'new HalfTurnMisa((result.instance||result).exports,'+threshold+')')
    .replace(paint,'this.actor.paintTurn(screen,m,elapsed-this.start,this.yaw*Math.PI/180,.95,this.turn&&!this.paused)')
}
const variant=profile==='r2'&&!stockKernel?'r2-turn':direct?(profile==='b'?'b':'r2'):'misa-eye-v3'
// Keep the optional build tool out of ordinary builds. The playlist needs
// the full model and every motion, including transitions outside Jog.
async function fullTurnKernel(){
  const {buildTurn}=await import('../examples/characters/misa-eye-v3/turn-build.mjs')
  return (await buildTurn('r2',{half,shortSpans:smooth||!turnKernel,spanLight,light:light||undefined})).bytes
}
const wasm=turnKernel||light
  ?await fullTurnKernel()
  :read(eye?'examples/characters/misa-eye-v3/'+variant+'.wasm':base+(buffered?'speed.wasm':'misa360.wasm'))
if(!WebAssembly.validate(wasm))throw Error('Invalid Misa 360 kernel')
const output=fitInkPage(trace?instrumentEye(page,timed):page,title+' '+lang+' '+profile)
// The copy-site audit operates before the final whitespace pass.
export {page as probeInput}
mkdirSync(target)
for(const dir of ['assets','pages/index'])mkdirSync(join(target,dir),{recursive:true})
const save=(file,data)=>writeFileSync(join(target,file),data,{flag:'wx'})
const name=title+' '+lang.toUpperCase()+(profile==='stock'?'':' '+profile)
save('AGENTS.md',title+' '+version+' · '+profile+'\n\nKeep the generated page, license and Wasm together. Run aix check before packing.\n')
save('LICENSE',license)
save('assets/icon.png',read('assets/brand/mark-128.png'))
save('assets/misa360.wasm',wasm)
save('pages/index/index.ink',output)
const uuid=randomUUID()
mkdirSync(join(target,'.aix'))
save('.aix/agent-id',uuid+'\n')
save('agent.json',JSON.stringify({id:'develop.rokid.agent.'+uuid,name,version}))
save('app.json',JSON.stringify({pages:['pages/index/index'],agentName:name,nativeVersion:version,engine:'>=0.20.0'}))
