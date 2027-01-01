// Developer machine only. No automatic submit retries and no shared HTTP
// client defaults between the authenticated API and the signed file GET.
import {openSync,writeFileSync,closeSync,lstatSync,mkdirSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {budgets,check,integer,localPath,maxGLB,Problem,readLocal} from './common.mjs'
import {container} from './validate.mjs'

const base='https://api.hyper3d.com/api/v2/'
const uuid=s=>typeof s==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(s)
const tiers=['Extreme-Low','Low','Medium','High','Extreme-High','Max'].map(t=>'Gen-2.5-'+t)
const failures=new Map([
  ['API_INSUFFICIENT_FUNDS','Insufficient API credits'],
  ['API_NO_ACTIVE_SUBSCRIPTION','Missing API access or tier permission'],
  ['API_SUBSCRIPTION_PLAN_TOO_LOW','API plan too low'],
  ['PERMISSION_DENIED','Permission denied'],
  ['API_PARALLELISM_LIMIT_REACHED','Too many running tasks'],
  ['INVALID_REQUEST','Invalid request or task has no downloadable files'],
  ['NO_SUCH_TASK','Unknown or expired task'],
  ['ASSET_NOT_AVAILABLE','Source asset is unavailable'],
  ['IMAGE_CONTENT_VIOLATION','Image rejected by service'],
  ['API_OBJECT_NOT_FOUND_ON_IMAGE','No object detected']
])

export function plan(command,o){
  const {prompt,image=[],model,asset,animation}=o
  const rig=command==='rig',poly=command==='polygen'
  const target=budgets[o.preset??'prop']
  const fields={geometry_file_format:'glb'}
  const files=[]
  if(asset!==undefined){
    check(uuid(asset),'Expected a completed Rodin asset UUID')
    fields.asset_id=asset
  }
  if(model!==undefined){
    check(!asset&&model.toLowerCase().endsWith('.glb'),'Use a local GLB or --asset, never both')
    files.push({key:'model',path:model})
  }
  if(rig){
    check(model||asset,'Rigging needs --model or --asset')
    fields.bone_template='human'
    fields.skinning_method='core'
    if(animation!==undefined){
      check(/^human_\d{6}$/.test(animation),'Use a compatible human animation ID from the official catalog')
      fields.animation_preset=animation
    }
  }else{
    check(!((asset||model)&&(prompt!==undefined||image.length)),'Choose one source: asset, model, or prompt/images')
    check(asset||model||prompt?.trim()||image.length,'Expected a prompt, image, or PolyGen source')
    if(prompt!==undefined){
      check(prompt.trim()&&[...prompt].length<=1024,'Expected 1–1024 prompt characters')
      fields.prompt=prompt
    }
    check(image.length<=5,'At most five images')
    for(const path of image){
      check(/\.(png|jpe?g|webp)$/i.test(path),'Use PNG, JPEG or WebP images')
      files.push({key:'images',path})
    }
    fields.mesh_mode='Raw'
    if(model)fields.transfer_texture='false'
    else fields.material='None'
    if(poly)fields.face_count=integer(o.faces??target,200,10000,'--faces')
    else{
      fields.tier=o.tier??tiers[0]
      check(tiers.includes(fields.tier),'Expected an explicit Gen-2.5 tier')
      fields.quality_override=Math.max(500,target)
    }
  }
  const endpoint=rig?'rigging':poly?'polygen':'rodin'
  const access=poly||fields.tier&&tiers.indexOf(fields.tier)>1?'Full':'Basic or Full'
  const redacted={...fields}
  if(prompt!==undefined)redacted.prompt='[redacted]'
  if(asset)redacted.asset_id='[redacted]'
  return {endpoint,fields,files,preview:{method:'POST',endpoint:'/api/v2/'+endpoint,access,fields:redacted,
    uploads:files.map(f=>f.key),...(rig?{}:{localBudget:target})}}
}

function upload({fields,files}){
  const form=new FormData()
  for(const [key,value] of Object.entries(fields))form.set(key,String(value))
  let total=0
  for(const [i,{key,path}] of files.entries()){
    const bytes=readLocal(path,maxGLB-total)
    total+=bytes.length
    if(key==='model'){
      container(bytes)
      form.append(key,new Blob([bytes],{type:'model/gltf-binary'}),'model.glb')
    }else{
      const type=bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))?'png':
        bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'jpeg':
        bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'?'webp':null
      check(type,'Invalid image signature')
      form.append(key,new Blob([bytes],{type:'image/'+type}),'image'+i+'.'+type)
    }
  }
  return form
}

function receipt(data,key){
  const sub=data?.jobs?.subscription_key,ids=data?.jobs?.uuids
  check(uuid(data?.uuid)&&typeof sub==='string'&&sub.length>0&&sub.length<=4096&&
    !/[\s\x00-\x1f]/.test(sub)&&!sub.includes('://')&&!sub.includes(key)&&
    !data.uuid.includes(key)&&data.uuid!==sub&&
    (ids===undefined||Array.isArray(ids)&&ids.length&&ids.every(id=>uuid(id)&&!id.includes(key))&&new Set(ids).size===ids.length),
    'Missing or invalid task UUID, job list or subscription key')
  return {uuid:data.uuid,jobs:{subscription_key:sub,uuids:ids}}
}

function privatePath(file){
  const path=localPath(file)
  let parent=dirname(path)
  for(;;){
    check(!lstatSync(join(parent,'.git'),{throwIfNoEntry:false}),'Store the private --job file outside version control')
    if(dirname(parent)===parent)break
    parent=dirname(parent)
  }
  return path
}

async function bounded(response,limit){
  const size=response.headers.get('content-length')
  check(response.body&&(!size||/^\d+$/.test(size)&&Number(size)<=limit),'Empty or oversized response')
  let total=0
  const chunks=[]
  for await(const chunk of response.body){
    total+=chunk.length
    check(total<=limit,'Response exceeded byte limit')
    chunks.push(chunk)
  }
  check(total&&(!size||response.headers.has('content-encoding')||Number(size)===total),'Truncated response')
  return Buffer.concat(chunks,total)
}

function httpError(status){
  if([401,403].includes(status))return 'Authentication or API access denied'
  if(status===402)return 'Insufficient API credits'
  if(status===429)return 'Rate limited'
  if(status>=300&&status<400)return 'Redirect refused'
  return 'Service request failed (HTTP '+status+')'
}

function client(key,io,timeout){
  const deadline=io.now()+timeout*1000
  const remaining=()=>deadline-io.now()
  const expired='Deadline reached. Check the existing task before any new submission.'
  async function pause(ms){
    check(ms<remaining(),expired)
    await io.sleep(ms)
  }
  async function request(url,init,limit,download=false){
    check(remaining()>0,expired)
    const signal=AbortSignal.timeout(Math.ceil(Math.min(30000,remaining())))
    let response
    try{
      response=await io.fetch(url,{...init,signal,redirect:'error',credentials:'omit'})
      check(!response.redirected,'Redirect refused')
      if(download){
        check(response.status===200,'File download refused or link expired. Resume the existing task.')
        return await bounded(response,limit)
      }
      const status=response.status
      if(status===429||status>=500){
        const after=response.headers.get('retry-after')
        const wait=after&&/^\d+$/.test(after)?Number(after)*1000:0
        const error=new Problem(httpError(status)+(wait?' (wait '+wait/1000+'s)':''))
        error.retryAfter=wait
        throw error
      }
      check(response.ok,httpError(status))
      const bytes=await bounded(response,limit)
      let data
      try{data=JSON.parse(bytes)}catch{throw new Problem('Invalid JSON from service')}
      check(data&&typeof data==='object'&&!Array.isArray(data),'Unexpected response body')
      if(Object.hasOwn(data,'error'))throw new Problem(failures.get(data.error)??'Service rejected the request')
      return data
    }catch(e){
      if(e instanceof Problem)throw e
      throw new Problem(signal.aborted?'Request timed out':'Transport failed or redirect refused')
    }finally{
      if(response?.body&&!response.body.locked)await response.body.cancel().catch(()=>{})
    }
  }
  async function post(endpoint,body){
    const headers={Authorization:'Bearer '+key}
    if(!(body instanceof FormData)){
      headers['Content-Type']='application/json'
      body=JSON.stringify(body)
    }
    return request(base+endpoint,{method:'POST',headers,body},1024*1024)
  }
  return {post,pause,get:url=>request(url,{method:'GET'},maxGLB,true)}
}

function completed(data,expected){
  const {jobs}=data
  check(Array.isArray(jobs)&&jobs.length,'Empty job list')
  check(!jobs.some(j=>j?.status==='Failed'),'A job failed. Inspect the existing task.')
  check(jobs.every(j=>uuid(j?.uuid)&&['Waiting','Generating','Done'].includes(j.status)),'Invalid job status')
  const ids=new Set(jobs.map(j=>j.uuid))
  check(ids.size===jobs.length&&(!expected||expected.length===ids.size&&expected.every(id=>ids.has(id))),
    'Incomplete or inconsistent job list')
  return jobs.every(j=>j.status==='Done')
}

async function poll(api,job,wait){
  let backoff=5000
  for(;;){
    await api.pause(backoff)
    try{
      const state=await api.post('status',{subscription_key:job.jobs.subscription_key})
      const done=completed(state,job.jobs.uuids)
      if(done||!wait)return {done,jobs:state.jobs.map(j=>j.status)}
      backoff=Math.min(30000,backoff*2)
    }catch(e){
      if(!wait||e.retryAfter===undefined)throw e
      backoff=Math.max(e.retryAfter,Math.min(30000,backoff*2))
    }
  }
}

function fileAddress(list,o,key,subscription){
  check(Array.isArray(list),'Missing download list')
  const items=list.filter(f=>typeof f?.name==='string'&&/\.glb$/i.test(f.name)&&(!o.file||f.name===o.file))
  check(items.length===1,'Expected exactly one GLB. If multiple, select --file NAME.glb.')
  let url,decoded
  try{
    url=new URL(items[0].url)
    decoded=decodeURIComponent(url.href)
  }catch{throw new Problem('Invalid file URL')}
  // A service response can echo credentials into the signed URL itself.
  for(const secret of [key,subscription]){
    check(!url.href.includes(secret)&&!decoded.includes(secret)&&
      ![...url.searchParams.values()].some(value=>value.includes(secret)),'Invalid file URL')
  }
  const host=url.hostname
  const provider=/^(?:[a-z0-9-]+\.)*hyper3d\.(?:ai|com)$/.test(host)
  const cdn=host===o['cdn-host']&&/^[a-z0-9.-]+\.(?:amazonaws\.com|cloudfront\.net|aliyuncs\.com)$/.test(host)
  check(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&!url.hash&&(provider||cdn),
    'Untrusted file origin. Download via the official site and use local import.')
  return url
}

export async function cloud(command,o,options,io){
  const submit=!['status','download'].includes(command)
  const task=submit?plan(command,o):null
  const timeout=integer(o.timeout??300,6,1800,'--timeout')
  if(!o.online){
    check(!o['confirm-charge'],'--confirm-charge requires --online')
    return {offline:true,...(task?.preview??{operation:command})}
  }
  check(!submit||o['confirm-charge'],'Uploads and billable tasks require both --online and --confirm-charge')
  check(o.job?.endsWith('.rodin-job.json'),'Use a private --job FILE.rodin-job.json')
  const path=privatePath(o.job)
  const key=io.readKey()
  check(key&&/^[!-~]+$/.test(key),'Missing or invalid RODIN_API_KEY')
  const api=client(key,io,timeout)
  if(submit){
    const form=upload(task)
    // Reserve before the single POST. Keep even an empty file on failure.
    const fd=openSync(path,'wx',0o600)
    try{
      const job=receipt(await api.post(task.endpoint,form),key)
      const expected=command==='rig'?{expectSkin:true,expectAnimation:!!o.animation}:{}
      const json=JSON.stringify({...job,preset:options.preset,...expected})+'\n'
      check(Buffer.byteLength(json)<=65536,'Task receipt is too large')
      writeFileSync(fd,json)
      return {submitted:true,uuid:job.uuid,resume:'Use status or download with the same --job file.'}
    }catch(e){
      const reason=e instanceof Problem?e.message:'Could not persist task receipt'
      throw new Problem(reason+'. No resubmission. Check your dashboard before creating another task.')
    }finally{closeSync(fd)}
  }
  let saved
  try{saved=JSON.parse(readLocal(path,65536))}catch{throw new Problem('Cannot read private job receipt')}
  const job=receipt(saved,key)
  const out=command==='download'&&o.out&&localPath(o.out)
  const preset=o.preset??saved.preset??'prop'
  if(command==='download'){
    check(out&&!lstatSync(out,{throwIfNoEntry:false}),'Provide a new --out directory')
    check(typeof preset==='string'&&Object.hasOwn(budgets,preset),'Invalid job preset')
  }
  const state=await poll(api,job,command==='download')
  if(command==='status')return state
  const {list}=await api.post('download',{task_uuid:job.uuid})
  const bytes=await api.get(fileAddress(list,o,key,job.jobs.subscription_key))
  const {doc}=container(bytes)
  mkdirSync(out,{mode:0o700})
  writeFileSync(join(out,'source.glb'),bytes,{flag:'wx',mode:0o600})
  try{
    if(saved.expectSkin)check(doc.skins?.length&&doc.nodes?.some(n=>n.skin!==undefined),'Rigging returned no bound skin.')
    if(saved.expectAnimation)check(doc.animations?.length,'Requested rig animation is missing.')
    const report=await io.build(bytes,join(out,'preview'),{...options,preset,budget:budgets[preset]})
    return {downloaded:true,report}
  }catch(e){
    const reason=e instanceof Problem?e.message:'Local conversion failed'
    throw new Problem(reason+' Saved source.glb. Retry local import without resubmitting.')
  }
}
