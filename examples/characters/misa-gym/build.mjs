import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const cwd=fileURLToPath(new URL('.',import.meta.url))
for(const hd of [false,true]){
  const file=hd?'gym-hd.wasm':'gym.wasm',pages=hd?'88':'25'
  const wasm=execFileSync(process.execPath,['../misa-live/node_modules/assemblyscript/bin/asc.js',
    'kernel.ts',...hd?['--use','MISA_RETINA=1']:[],'--use','MISA_DOUBLE_SIDED=1','--runtime','stub','--initialMemory',pages,
    '--maximumMemory',pages,'--noAssert','-O3','--outFile'],{cwd})
  assert(WebAssembly.validate(wasm))
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(wasm)),[])
  if(process.argv[2]==='--check')assert.deepEqual(wasm,readFileSync(cwd+file))
  else writeFileSync(cwd+file,wasm)
  console.log(file,wasm.length)
}
