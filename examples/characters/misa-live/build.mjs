import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {geometry} from './model.mjs'
const n=26
execFileSync(process.execPath,['node_modules/assemblyscript/bin/asc.js','live.ts','--runtime','stub','--initialMemory',String(n),'--maximumMemory',String(n),'--noAssert','-O3','--outFile','core.wasm'],{stdio:'inherit'})
function leb(n){let x=[];do{x.push((n&127)|(n>127?128:0));n>>>=7}while(n);return Buffer.from(x)}
function segment(at,b){const val=leb(at);if(val.at(-1)&64)val[val.length-1]|=128;return Buffer.concat([Buffer.from([0,65]),val,val.at(-1)&128?Buffer.from([0]):Buffer.alloc(0),Buffer.from([11]),leb(b.length),b])}
const baked=fs.readFileSync('core.wasm')
fs.unlinkSync('core.wasm')
const parts=[segment(8192,geometry)]
const chunk=Buffer.concat([Buffer.from([parts.length]),...parts])
const result=Buffer.concat([baked,Buffer.from([11]),leb(chunk.length),chunk])
const f=new WebAssembly.Instance(new WebAssembly.Module(result),{}).exports
f.init()
if(process.argv.includes('--check')){
 if(!fs.readFileSync('misa.wasm').equals(result))throw Error('Stale WASM')
}else fs.writeFileSync('misa.wasm',result)
console.log('Misa live mesh',geometry.readUInt32LE(),geometry.readUInt32LE(4),result.length)
