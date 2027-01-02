import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {lstatSync,readFileSync,realpathSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {verifyAix} from './aix-readback.mjs'

// Use the official CLI and its matching Reader, preserving the exact tree
// under test. No network previews, installs, credentials or device access.
export function packInkProject(path,engine){
  const project=resolve(path),file=project+'.aix',copy=project+'.readback'
  if([file,copy].some(p=>lstatSync(p,{throwIfNoEntry:false})))throw Error('Use fresh Ink outputs')
  const cli=process.env.AIX_CLI||'aix'
  const bin=cli.includes('/')?cli:execFileSync('which',[cli],{encoding:'utf8'}).trim()
  const manifest=join(dirname(realpathSync(bin)),'../package.json')
  if(JSON.parse(readFileSync(manifest)).version!=='1.0.0')throw Error('Set AIX_CLI to aix-cli 1.0.0')
  const check=JSON.parse(execFileSync(bin,['check',project,'--format','json']))
  if(check.diagnostics?.length!==0)throw Error(JSON.stringify(check.diagnostics))
  execFileSync(bin,['pack',project,'-o',file])
  const proof=verifyAix(file,project,copy,engine)
  const data=readFileSync(file)
  return {...proof,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}
}
