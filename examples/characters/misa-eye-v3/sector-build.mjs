// Build-time only. The RG only receives occlusion bits, positions and tracks.
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {clips,model} from './model.mjs'
const dir=mkdtempSync(join(tmpdir(),'eye-v3-sweep-'))
try{
 const path=join(dir,'sector'),input=join(dir,'in.bin'),output=join(dir,'out.bin')
 const mesh=model(),animation=clips(),hash=x=>createHash('sha256').update(x).digest('hex')
 assert.equal(hash(mesh),'63efe1face829ba8483569f109062f494bfc7c684a4b4a44563995e074ae2037')
 assert.equal(hash(animation),'46187d43ffdbf02ee7dac7df5899ac453da499c40eb63db083e2fa4694ff3852')
 writeFileSync(input,Buffer.concat([mesh.subarray(16,16+869*28+6000),animation]))
 execFileSync(process.env.CXX||'clang++',['-O3','-fno-fast-math','-ffp-contract=off','-std=c++17','-pthread',fileURLToPath(new URL('sectors.cpp',import.meta.url)),'-o',path])
 execFileSync(path,[input,output,'12','0','8','4'],{stdio:'inherit'})
 const result=readFileSync(output),asset=new URL('sectors.bin',import.meta.url)
 assert.equal(result.length,131072)
 if(process.argv.includes('--check'))assert(result.equals(readFileSync(asset)))
 else writeFileSync(asset,result)
 console.log('sectors.bin',hash(result))
}finally{rmSync(dir,{recursive:true,force:true})}
