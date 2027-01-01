import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,statSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {run,diagnostic} from './cli.mjs'
import {sample} from './sample.mjs'
import {maxGLB} from './common.mjs'

const key='fake-key-only-for-mocks',sub='private-subscription-test',signature='example-file-signature'
const uuid='11111111-aaaa-bbbb-cccc-000000000001',id=uuid.slice(0,-1)+'2',id2=uuid.slice(0,-1)+'3'
const receipt={uuid,jobs:{subscription_key:sub,uuids:[id]}}
const done={jobs:[{uuid:id,status:'Done'}]}
const file={name:'model.glb',url:'https://files.hyper3d.ai/model.glb?signature='+signature}
const json=(obj,status=201,headers)=>Response.json(obj,{status,headers})
const unsafe=new RegExp([key,sub,signature,'private-prompt','private-image','https://'].join('|'))
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'mono3d-api-'))
  const job=join(dir,'reserved.rodin-job.json'),out=join(dir,'out')
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const submits=['generate','--prompt','private-prompt','--online','--confirm-charge','--job',job]
  const query=['status','--job',job,'--online']
  const download=['download','--job',job,'--online','--out',out]
  return {dir,job,out,submits,query,download}
}

function mock(...responses){
  let time=0
  const requests=[],waits=[]
  const io={readKey:()=>key,now:()=>time,sleep:async ms=>{time+=ms;waits.push(ms)},fetch:async(url,opts)=>{
    requests.push({url:String(url),...opts})
    const response=responses.shift()
    if(response instanceof Error)throw response
    if(!response)throw Error('Unexpected request')
    return response
  }}
  return {io,requests,waits,call:args=>run(args,io)}
}
async function denied(promise,match){
  await assert.rejects(promise,e=>{
    assert.match(diagnostic(e),match)
    assert.doesNotMatch(diagnostic(e),unsafe)
    return true
  })
}

test('offline defaults never fetch, open uploads or require a key. Plans are redacted',async t=>{
  const {submits}=fixture(t),m=mock()
  let reads=0
  m.io.readKey=()=>{reads++}
  for(const args of [['generate','--prompt','private-prompt'],['generate','--image','private-image.png'],
    ['polygen','--model','missing.glb'],['rig','--asset',uuid],['status'],['download']]){
    const preview=await m.call(args)
    assert.equal(preview.offline,true)
    assert.doesNotMatch(JSON.stringify(preview),unsafe)
  }
  assert.equal(reads,0)
  await denied(m.call(submits.filter(a=>a!=='--confirm-charge')),/confirm-charge/)
  await denied(m.call(submits.filter(a=>a!=='--online')),/online/)
  await denied(m.call(['generate','--key',key]),/Invalid flag/)
  assert.equal(reads,0)
  await denied(m.call(submits),/RODIN_API_KEY/)
  assert.equal(reads,1)
  assert.equal(m.requests.length,0)
})

test('Rodin has explicit tier and floor. PolyGen takes a separate face budget and Full access',async()=>{
  const m=mock()
  for(const [preset,n] of [['prop',300],['character',750],['coach',1200]]){
    const r=await m.call(['generate','--prompt','test','--preset',preset])
    assert.deepEqual(r.fields,{tier:'Gen-2.5-Extreme-Low',quality_override:Math.max(n,500),
      geometry_file_format:'glb',mesh_mode:'Raw',material:'None',prompt:'[redacted]'})
    const p=await m.call(['polygen','--preset',preset,'--asset',uuid])
    assert.equal(p.fields.face_count,n)
    assert.equal(p.fields.asset_id,'[redacted]')
    assert.equal(p.access,'Full')
    assert.equal(p.fields.quality_override,undefined)
  }
  for(const faces of ['200','10000'])assert.equal((await m.call(['polygen','--prompt','test','--faces',faces])).fields.face_count,+faces)
  for(const args of [
    ['polygen','--prompt','test','--faces','199'],['polygen','--model','x.glb','--faces','10001'],
    ['generate','--prompt','test','--faces','300'],['generate','--prompt','x','--tier','Regular'],
    ['generate','--prompt',' '],['generate','--prompt','test','--preset','constructor'],
    ['generate',...Array(6).fill(['--image','test.png']).flat()],['generate','--image','test.txt'],
    ['polygen','--asset',uuid,'--model','bad.glb'],['rig'],['rig','--model','a.glb','--animation','canine_000002']
  ])await assert.rejects(m.call(args))
  assert.equal(m.requests.length,0)
})

test('real FormData for image, text, local model and human rig. Receipts exclude credentials, links and echoed prompt',async t=>{
  const {dir}=fixture(t)
  const image=join(dir,'private-image.png'),model=join(dir,'private-model.glb')
  writeFileSync(image,Buffer.from('89504e470d0a1a0a','hex'))
  writeFileSync(model,sample())
  for(const [endpoint,args,fields] of [
    ['rodin',['generate','--image',image,'--image',image,'--tier','Gen-2.5-Low'],{tier:'Gen-2.5-Low',quality_override:'500'}],
    ['rodin',['generate','--prompt','private-prompt'],{prompt:'private-prompt',quality_override:'500'}],
    ['polygen',['polygen','--model',model],{transfer_texture:'false',face_count:'300',mesh_mode:'Raw'}],
    ['rigging',['rig','--asset',uuid,'--animation','human_000017'],{asset_id:uuid,animation_preset:'human_000017',bone_template:'human',skinning_method:'core'}]
  ]){
    const job=join(dir,args[1]+'.rodin-job.json')
    const m=mock(json({...receipt,prompt:'private-prompt',url:file.url,echo:key}))
    const cmd=[...args,'--online','--confirm-charge','--job',job]
    const result=await m.call(cmd)
    assert.doesNotMatch(JSON.stringify(result),unsafe)
    assert.equal(result.uuid,uuid)
    const data=readFileSync(job,'utf8')
    assert.deepEqual(JSON.parse(data),{...receipt,preset:'prop',...(endpoint==='rigging'?{expectSkin:true,expectAnimation:true}:{})})
    if(process.platform!=='win32')assert.equal(statSync(job).mode&0o777,0o600)
    const [q]=m.requests
    assert.equal(q.url,'https://api.hyper3d.com/api/v2/'+endpoint)
    assert.equal(q.headers.Authorization,'Bearer '+key)
    assert.equal(q.method,'POST')
    assert.equal(q.redirect,'error')
    assert.equal(q.body.get('geometry_file_format'),'glb')
    for(const [k,v] of Object.entries(fields))assert.equal(q.body.get(k),v)
    if(args[1]==='--image')assert.deepEqual(q.body.getAll('images').map(f=>f.name),['image0.png','image1.png'])
    if(args[1]==='--model')assert.deepEqual(Buffer.from(await q.body.get('model').arrayBuffer()),sample())
    await denied(m.call(cmd),/already exists/)
    assert.equal(m.requests.length,1)
  }
})

test('all submit failures are single-shot, including HTTP 201 errors, invalid task bodies and ambiguous network failures',async t=>{
  const {submits,job}=fixture(t)
  for(const [i,[response,reason]] of [
    [json({error:'API_INSUFFICIENT_FUNDS',message:key}),/credits/],
    [json({error:'API_NO_ACTIVE_SUBSCRIPTION'}),/permission/],
    [json({error:'API_SUBSCRIPTION_PLAN_TOO_LOW'}),/plan/],
    [json({...receipt,error:signature}),/rejected/],
    [json({uuid,jobs:{subscription_key:''}}),/subscription key/],
    [json({uuid,jobs:{subscription_key:key}}),/subscription key/],
    [json({uuid,jobs:{subscription_key:sub,uuids:[]}}),/job list/],
    [json({jobs:receipt.jobs}),/UUID/],
    [json({},401),/denied/],[json({},403),/denied/],
    [json({},429,{'retry-after':'11'}),/wait 11s/],
    [json({},503),/HTTP 503/],[new Response(null,{status:302}),/Redirect/],
    [new Response(file.url),/Invalid JSON/],[Error(file.url+key),/Transport/]
  ].entries()){
    const m=mock(response)
    const path=job.replace('reserved',String(i))
    await denied(m.call([...submits.slice(0,-1),path]),reason)
    await denied(m.call([...submits.slice(0,-1),path]),/already exists/)
    assert.equal(m.requests.length,1)
    assert.equal(statSync(path).size,0)
  }
})

test('resume observes Retry-After, nonempty all-Done, correct identifiers, anonymous file GET and real import',async t=>{
  const {job,download,out}=fixture(t)
  writeFileSync(job,JSON.stringify({...receipt,preset:'coach'}))
  const m=mock(json({},429,{'retry-after':'14'}),json({jobs:[{uuid:id,status:'Waiting'}]}),
    json({jobs:[{uuid:id,status:'Generating'}]}),json(done),json({list:[{name:'icon.png'},file]}),new Response(sample()))
  const result=await m.call(download)
  assert.equal(result.report.faces,268)
  assert.equal(result.report.budget,1200)
  assert.doesNotMatch(JSON.stringify(result),unsafe)
  assert.deepEqual(m.waits,[5000,14000,28000,30000])
  assert.deepEqual(m.requests.map(q=>new URL(q.url).pathname),[
    '/api/v2/status','/api/v2/status','/api/v2/status','/api/v2/status','/api/v2/download','/model.glb'])
  for(const r of m.requests.slice(0,5)){
    assert.equal(r.headers.Authorization,'Bearer '+key)
    assert.deepEqual(JSON.parse(r.body),r.url.endsWith('/status')?{subscription_key:sub}:{task_uuid:uuid})
    assert.equal(r.redirect,'error')
  }
  const last=m.requests.at(-1)
  assert.equal(last.headers,undefined)
  assert.equal(last.method,'GET')
  assert.equal(last.credentials,'omit')
  assert.equal(last.redirect,'error')
  assert.deepEqual(readFileSync(join(out,'source.glb')),sample())
  for(const f of readdirSync(out,{recursive:true})){
    if(statSync(join(out,f)).isFile())assert.doesNotMatch(readFileSync(join(out,f),'utf8'),unsafe)
  }
  await denied(m.call(download),/new --out/)
  assert.equal(m.requests.length,6)
})

test('failed, partial, missing, duplicate, unknown and expired jobs cannot unlock download',async t=>{
  const {job,query,download}=fixture(t)
  writeFileSync(job,JSON.stringify({...receipt,jobs:{...receipt.jobs,uuids:[id,id2]}}))
  for(const body of [{error:'NO_SUCH_TASK'}, {},{jobs:[]},done,{jobs:[...done.jobs,...done.jobs]},
    {jobs:[...done.jobs,{uuid:id2,status:'Failed'}]},{jobs:[...done.jobs,{uuid:id2,status:'working'}]}]){
    const m=mock(json(body))
    await denied(m.call(download),/task|job/)
    assert.equal(m.requests.length,1)
  }
  const partial={jobs:[...done.jobs,{uuid:id2,status:'Generating'}]}
  const m=mock(json(partial),json(partial))
  assert.deepEqual(await m.call(query),{done:false,jobs:['Done','Generating']})
  await denied(m.call([...download,'--timeout','6']),/Deadline/)
  assert.equal(m.requests.length,2)
})

test('download rejects missing or ambiguous GLBs, unsafe origins, redirects and oversized or malformed files',async t=>{
  const {job,download,out}=fixture(t)
  writeFileSync(job,JSON.stringify(receipt))
  for(const body of [{error:'INVALID_REQUEST',list:[file]},{},{list:[]},{list:[file,file]},
    ...['http://files.hyper3d.ai/file','https://127.0.0.1/a','https://hyper3d.ai.example.org/a','https://fake@hyper3d.ai/a',
      'https://files.hyper3d.com:999/a','file:///a','https://bucket.s3.amazonaws.com/a','bad url'].map(url=>({list:[{...file,url}]}))]){
    const m=mock(json(done),json(body))
    await denied(m.call(download),/GLB|origin|file|list|request/)
    assert.equal(m.requests.length,2)
    assert(!existsSync(out))
  }
  for(const response of [new Response(null,{status:302,headers:{location:file.url}}),
    new Response(sample(),{headers:{'content-length':String(maxGLB+1)}}),new Response('not a GLB'),
    new Response(sample(),{headers:{'content-length':'44'}}),Error(file.url)]){
    const m=mock(json(done),json({list:[file]}),response)
    await denied(m.call(download),/refused|oversized|glTF|Truncated|Transport/)
    assert.equal(m.requests.length,3)
    assert(!existsSync(out))
  }
})

test('incomplete rig result is kept for inspection and cannot produce a fake animation',async t=>{
  const {job,download,out}=fixture(t)
  writeFileSync(job,JSON.stringify({...receipt,expectSkin:true,expectAnimation:true}))
  const m=mock(json(done),json({list:[file]}),new Response(sample()))
  await denied(m.call(download),/no bound skin.*Saved source/)
  assert.deepEqual(readFileSync(join(out,'source.glb')),sample())
  assert(!existsSync(join(out,'preview')))
})

test('byte limit applies during stream reads and an API error body stops polling even with a successful HTTP status',async t=>{
  const {job,download}=fixture(t)
  writeFileSync(job,JSON.stringify(receipt))
  const huge=new Response(new ReadableStream({start(controller){
    const block=new Uint8Array(1024*1024)
    for(let i=0;i<65;i++)controller.enqueue(block)
    controller.close()
  }}))
  const m=mock(json(done),json({list:[file]}),huge)
  await denied(m.call(download),/byte limit/)
  const error=mock(json({error:'NO_SUCH_TASK',...done}),json(done))
  await denied(error.call(download),/expired/)
  assert.equal(error.requests.length,1)
})

test('a Git checkout cannot be used for a new private receipt even before billing',async t=>{
  const {submits,dir,job}=fixture(t)
  writeFileSync(join(dir,'.git'),'worktree')
  const m=mock()
  await denied(m.call(submits),/version control/)
  assert(!existsSync(job))
  assert.equal(m.requests.length,0)
})

test('invalid uploads fail before reserving a job or sending a request',async t=>{
  const {dir,job}=fixture(t)
  const m=mock()
  const file=join(dir,'private-image.png')
  writeFileSync(file,'not an image')
  const cmd=['generate','--image',file,'--job',job,'--online','--confirm-charge']
  await denied(m.call(cmd),/image signature/)
  if(process.platform!=='win32'){
    const alias=join(dir,'alias.png')
    symlinkSync(file,alias)
    await denied(m.call(cmd.map(a=>a===file?alias:a)),/Cannot read local file/)
  }
  assert(!existsSync(job))
  assert.equal(m.requests.length,0)
})

test('a pinned external CDN gets only the signed GET and cannot receive reflected credentials',async t=>{
  const {job,download}=fixture(t)
  writeFileSync(job,JSON.stringify(receipt))
  const host='example.cloudfront.net',url='https://'+host+'/object?sig='+signature
  const args=[...download,'--cdn-host',host]
  for(const bad of [url.replace('example.', 'other.'),url+'&echo='+key,url+'&echo='+sub,
    url+'&echo='+key.replaceAll('-','%2D'),url+'#fragment']){
    const m=mock(json(done),json({list:[{...file,url:bad}]}))
    await denied(m.call(args),/origin|file URL/)
    assert.equal(m.requests.length,2)
  }
  const m=mock(json(done),json({list:[{...file,url}]}),new Response(sample()))
  const result=await m.call(args)
  assert.doesNotMatch(JSON.stringify(result),unsafe)
  const req=m.requests.at(-1)
  assert.equal(req.url,url)
  assert.equal(req.method,'GET')
  assert.equal(req.credentials,'omit')
  assert.equal(req.redirect,'error')
  assert.equal(req.headers,undefined)
  assert.equal(req.body,undefined)
})

test('Git receipt boundaries apply to reads and writes, including symlink parents',async t=>{
  const {dir,submits,query,job}=fixture(t)
  const repo=join(dir,'checkout'),alias=join(dir,'alias')
  mkdirSync(join(repo,'child'),{recursive:true})
  writeFileSync(join(repo,'.git'),'worktree')
  const m=mock()
  const path=join(repo,'saved.rodin-job.json')
  writeFileSync(path,JSON.stringify(receipt))
  await denied(m.call(['status','--online','--job',path]),/version control/)
  if(process.platform!=='win32'){
    symlinkSync(join(repo,'child'),alias)
    const escape=alias+'/../new.rodin-job.json'
    await denied(m.call([...submits.slice(0,-1),escape]),/version control/)
    assert(!existsSync(join(repo,'new.rodin-job.json')))
    symlinkSync(path,job)
    await denied(m.call(query),/private job receipt/)
  }
  assert.equal(m.requests.length,0)
})

test('a failed local conversion keeps source bytes and cannot resubmit',async t=>{
  const {job,download,out,submits}=fixture(t)
  const original=JSON.stringify(receipt)
  writeFileSync(job,original)
  const m=mock(json(done),json({list:[{...file,name:'../model.glb'}]}),new Response(sample()))
  await denied(m.call([...download,'--clip','0']),/Saved source.*without resubmitting/)
  assert.deepEqual(readFileSync(join(out,'source.glb')),sample())
  assert(!existsSync(join(out,'preview')))
  await denied(m.call(submits),/already exists/)
  await denied(m.call(download),/new --out/)
  assert.equal(readFileSync(job,'utf8'),original)
  assert.deepEqual(m.requests.map(q=>new URL(q.url).pathname),['/api/v2/status','/api/v2/download','/model.glb'])
})
