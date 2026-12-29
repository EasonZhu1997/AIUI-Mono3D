// Optional release continuity. Import only the identities in a reviewed,
// digest-pinned AIX.json. Never reuse old code, VERSION or package_id.
import {createHash} from 'node:crypto'
import {lstatSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {languages} from './profiles.mjs'

const prefix='develop.rokid.agent.'
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/

// https://github.com/EasonZhu1997/AIUI-Mono3D/releases/download/v0.16.1/AIX.json
// Pin the first complete identity set here, not via an untrusted command-line
// digest. Repacking subsequent releases can use the same reviewed registry.
export const identitySha256='3aea10c1ca14cd7e4a4c05260118538851011d0f99bd6ec488596a85cdacb8ac'
export function releaseIds(file,profiles){
  if(!lstatSync(file).isFile())throw Error('Expected regular AIX.json')
  const bytes=readFileSync(file)
  if(createHash('sha256').update(bytes).digest('hex')!==identitySha256)
    throw Error('v0.16.1 AIX.json SHA-256 mismatch')
  return indexIdentities(JSON.parse(bytes),profiles)
}

export function indexIdentities(records,profiles){
  const expected=new Map()
  for(const [stem,[profile,kernel]] of Object.entries(profiles))
    for(const lang of languages)expected.set(stem+'-'+lang+'.aix',{profile,kernel,lang})
  if(!Array.isArray(records)||records.length!==expected.size)
    throw Error('Expected a complete release manifest')
  const ids=new Map(),seen=new Set()
  for(const {name,profile,kernel,lang,agent,version} of records){
    const match=expected.get(name)
    if(!match||version!=='0.16.1'||profile!==match.profile||kernel!==match.kernel||lang!==match.lang||ids.has(name))
      throw Error('Duplicate or mismatched release target')
    if(typeof agent!=='string'||!agent.startsWith(prefix)||!uuid.test(agent.slice(prefix.length))||seen.has(agent))
      throw Error('Duplicate or invalid agent identity')
    ids.set(name,agent)
    seen.add(agent)
  }
  return ids
}

// Called only on a just-generated project in a new output directory.
// In --check mode the caller only compares the retained package identity.
export function bindReleaseId(dir,agent){
  const json=join(dir,'agent.json'),id=join(dir,'.aix/agent-id')
  if(!lstatSync(json).isFile()||!lstatSync(id).isFile())throw Error('Expected regular identity files')
  const data=JSON.parse(readFileSync(json))
  if(data.id!==prefix+readFileSync(id,'utf8').trim()||
    !agent?.startsWith(prefix)||!uuid.test(agent.slice(prefix.length)))
    throw Error('Invalid project identity')
  writeFileSync(json,JSON.stringify({...data,id:agent}))
  writeFileSync(id,agent.slice(prefix.length)+'\n')
}
