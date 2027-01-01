// Local-only, self-contained Ink project. Never installed by the builder.
import {randomUUID} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {buildTurnProbe} from '../examples/characters/misa-eye-v3/turn-build.mjs'
import {fitInkPage} from './bundle.mjs'

const [out,...extra]=process.argv.slice(2)
if(!out?.trim()||extra.length)throw Error('node tools/turn-probe.mjs NEW_DIRECTORY')
const read=f=>readFileSync(new URL(f,import.meta.url))
const {version}=JSON.parse(read('../package.json')),name='R2 诊断',uuid=randomUUID()
const page=fitInkPage(read('turn-probe.ink.in').toString(),name)
const {bytes}=await buildTurnProbe()
mkdirSync(out)
for(const dir of ['assets','pages/index','.aix'])mkdirSync(join(out,dir),{recursive:true})
const save=(file,data)=>writeFileSync(join(out,file),data,{flag:'wx'})
save('LICENSE',read('../LICENSE'))
save('assets/icon.png',read('../assets/brand/mark-128.png'))
save('assets/probe.wasm',bytes)
save('pages/index/index.ink',page)
save('.aix/agent-id',uuid+'\n')
save('agent.json',JSON.stringify({id:'develop.rokid.agent.'+uuid,name,version}))
save('app.json',JSON.stringify({pages:['pages/index/index'],agentName:name,nativeVersion:version,engine:'>=0.20.0'}))
console.log(JSON.stringify({pageBytes:Buffer.byteLength(page),wasmBytes:bytes.length}))
