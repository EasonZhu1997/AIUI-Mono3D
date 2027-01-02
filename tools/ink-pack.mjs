import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {lstatSync,readFileSync,realpathSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {inkModel} from './ink-project.mjs'
import {inventory} from './dist-check.mjs'
import {verifyAix} from './aix-readback.mjs'

// Use the official CLI and its matching Reader, preserving the exact tree
// under test. No network previews, installs, credentials or device access.
export function packInkProject(path,engine){
  const project=resolve(path),file=project+'.aix',copy=project+'.readback'
  if([file,copy].some(p=>lstatSync(p,{throwIfNoEntry:false})))throw Error('Use fresh Ink outputs')
  const files=inventory(project)
  const page=readFileSync(join(project,'pages/index/index.ink'),'utf8')
  const markup=page.match(/<page>([\s\S]*?)<\/page>/)?.[1]??''
  const native=/<(?:model|box|sphere|plane|line|point)\b/.test(markup)
  if(native===/<canvas\b/.test(markup)||native&&(/WebAssembly|\.wasm\b/.test(page)||files.some(f=>/\.wasm$/i.test(f)))||
      !native&&files.some(f=>/\.glb$/i.test(f)))throw Error('Expected a single Ink renderer')
  if(native&&!engine?.startsWith('>=0.22.'))throw Error('Expected an Ink 0.22 engine for native components')
  if(native)for(const file of files)if(/\.glb$/i.test(file))inkModel(readFileSync(join(project,file)))
  const agent=JSON.parse(readFileSync(join(project,'agent.json'))).id
  if(agent!=='develop.rokid.agent.'+readFileSync(join(project,'.aix/agent-id'),'utf8').trim())
    throw Error('Ink project identity mismatch')
  const cli=process.env.AIX_CLI||'aix'
  const bin=cli.includes('/')?cli:execFileSync('which',[cli],{encoding:'utf8'}).trim()
  const manifest=join(dirname(realpathSync(bin)),'../package.json')
  if(JSON.parse(readFileSync(manifest)).version!=='1.0.0')throw Error('Set AIX_CLI to aix-cli 1.0.0')
  const check=JSON.parse(execFileSync(bin,['check',project,'--format','json']))
  if(check.diagnostics?.length!==0)throw Error(JSON.stringify(check.diagnostics))
  execFileSync(bin,['pack',project,'-o',file])
  return readInkPackage(project,copy,engine)
}

// Always reconstruct the receipt from the exact AIX, including during
// --check. The index is an assertion, never the source of an identity.
export function readInkPackage(project,copy,engine){
  const file=project+'.aix'
  const proof=verifyAix(file,project,copy,engine)
  const agent=JSON.parse(readFileSync(join(copy,'agent.json'))).id
  if(agent!=='develop.rokid.agent.'+readFileSync(join(project,'.aix/agent-id'),'utf8').trim())
    throw Error('Ink project identity mismatch')
  const data=readFileSync(file)
  const {package_id,version:uuid}=JSON.parse(readFileSync(join(copy,'META-INF/aix/manifest.json')))
  return {...proof,agent,uuid,package_id,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}
}
